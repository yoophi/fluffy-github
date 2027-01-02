//! The list and the documents for the user's phone: a page and a small API on 127.0.0.1 that Cloudflare Tunnel
//! brings to a public address behind Cloudflare Access. Access does the login; every request must carry the token
//! Access signed for it, and it is verified here again, so a mistake in the tunnel's settings opens nothing.
//! Nothing here writes to GitHub. Text for the agent is taken only while the user allows the chat, and the window
//! hands it to an agent that has no login to GitHub (`phone_environment`).

use crate::{
    github::PullRequest,
    store::{Row, Store},
};
use axum::{
    extract::{Query, Request, State as Shared},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode, Uri},
    middleware::{from_fn_with_state, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as BASE64, Engine};
use jsonwebtoken::{jwk::JwkSet, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    net::{Ipv4Addr, TcpListener},
    path::Path,
    sync::{Arc, Mutex, RwLock},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::oneshot;
use web_push_native::{
    p256::{self, elliptic_curve::Generate, pkcs8::EncodePrivateKey},
    WebPushBuilder,
};

/// Fixed, because the tunnel's settings name it.
pub const PORT: u16 = 1431;
/// Each one costs the user's agent plan.
const MOST_JOBS: usize = 5;
const MOST_MESSAGES: usize = 5;
const LONGEST_MESSAGE: usize = 4_000;

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Config {
    pub on: bool,
    /// The public address, such as "pr.example.com".
    pub host: String,
    /// The Zero Trust team: "acme" of acme.cloudflareaccess.com.
    pub team: String,
    /// The AUD tag of the Access application.
    pub audience: String,
    /// The only one who may look.
    pub email: String,
    /// The phone also sees the agent's conversation and writes in it.
    pub chat: bool,
}

impl Config {
    /// As the user may have pasted it, and refused when something is missing while it is on.
    fn checked(self) -> Result<Self, String> {
        let bare = |text: &str| {
            let text = text.trim().trim_start_matches("https://");
            text.trim_end_matches('/').to_ascii_lowercase()
        };
        let config = Self {
            on: self.on,
            host: bare(&self.host),
            team: bare(&self.team).replace(".cloudflareaccess.com", ""),
            audience: self.audience.trim().into(),
            email: self.email.trim().into(),
            chat: self.chat,
        };
        let name = |text: &str, more: &str| {
            let fits = |c: char| c.is_ascii_alphanumeric() || more.contains(c);
            !text.is_empty() && text.chars().all(fits)
        };
        let wrong = if !(name(&config.host, ".-") && config.host.contains('.')) {
            "공개 주소를 pr.example.com처럼 적으세요."
        } else if !name(&config.team, "-") {
            "Zero Trust 팀 이름을 적으세요. 팀 주소에서 .cloudflareaccess.com 앞부분입니다."
        } else if !name(&config.audience, "") {
            "Access 애플리케이션의 AUD 태그를 적으세요."
        } else if !config.email.contains('@') {
            "로그인할 이메일을 적으세요."
        } else {
            return Ok(config);
        };
        if config.on {
            Err(wrong.into())
        } else {
            Ok(config)
        }
    }
}

#[derive(Default)]
pub struct Remote {
    /// Read for every request, so turning it off also ends connections that are already open.
    config: RwLock<Config>,
    /// Stops the server when dropped.
    running: Mutex<Option<oneshot::Sender<()>>>,
    keys: tokio::sync::Mutex<Keys>,
    jobs: Mutex<Jobs>,
    chat: Mutex<Chat>,
    /// Held while the devices on disk are changed.
    devices: Mutex<()>,
    log: Mutex<()>,
}

/// Cloudflare's public keys. They change every few weeks, so an unknown one is looked up.
struct Keys {
    team: String,
    set: JwkSet,
    read: Option<Instant>,
}

impl Default for Keys {
    fn default() -> Self {
        Self {
            team: String::new(),
            set: JwkSet { keys: vec![] },
            read: None,
        }
    }
}

#[derive(Deserialize)]
struct Claims {
    /// Service tokens have none, and are not let in.
    email: String,
}

impl Remote {
    /// Who asks, or why they may not.
    async fn admit(&self, method: &Method, headers: &HeaderMap) -> Result<String, &'static str> {
        let config = self.config.read().unwrap().clone();
        let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
        if !config.on {
            return Err("off");
        }
        if !header("host").is_some_and(|host| host.eq_ignore_ascii_case(&config.host)) {
            return Err("host");
        }
        // The login is a cookie, which the browser also sends for a request another site makes.
        let own = format!("https://{}", config.host);
        if !matches!(*method, Method::GET | Method::HEAD) && header("origin") != Some(&own) {
            return Err("origin");
        }
        let token = header("cf-access-jwt-assertion").ok_or("no token")?;
        self.verify(&config, token).await
    }

    async fn verify(&self, config: &Config, token: &str) -> Result<String, &'static str> {
        let head = jsonwebtoken::decode_header(token).map_err(|_| "token")?;
        let key = self.key(&config.team, &head.kid.ok_or("token")?).await?;
        let mut rules = Validation::new(Algorithm::RS256);
        rules.validate_nbf = true;
        rules.set_required_spec_claims(&["exp", "iss", "aud"]);
        rules.set_audience(&[&config.audience]);
        rules.set_issuer(&[format!("https://{}.cloudflareaccess.com", config.team)]);
        let claims = jsonwebtoken::decode::<Claims>(token, &key, &rules)
            .map_err(|_| "token")?
            .claims;
        if claims.email.eq_ignore_ascii_case(&config.email) {
            Ok(claims.email)
        } else {
            Err("email")
        }
    }

    async fn key(&self, team: &str, id: &str) -> Result<DecodingKey, &'static str> {
        let mut keys = self.keys.lock().await;
        if keys.team != team {
            *keys = Keys {
                team: team.into(),
                ..Keys::default()
            };
        }
        // Not for every made-up key.
        let lately = |at: Instant| at.elapsed() < Duration::from_secs(10);
        if keys.set.find(id).is_none() && !keys.read.is_some_and(lately) {
            keys.read = Some(Instant::now());
            match read_keys(team).await {
                Ok(set) => keys.set = set,
                Err(error) => eprintln!("Could not read Cloudflare's keys: {error}"),
            }
        }
        let key = keys.set.find(id).ok_or("unknown key")?;
        DecodingKey::from_jwk(key).map_err(|_| "unknown key")
    }

    /// Cloudflare's free plan keeps its own log for a day only.
    fn log(&self, dir: &Path, line: &str) {
        let _held = self.log.lock().unwrap();
        let path = dir.join("remote.log");
        if fs::metadata(&path).is_ok_and(|file| file.len() > 1_000_000) {
            let _ = fs::rename(&path, dir.join("remote.old.log"));
        }
        let file = fs::OpenOptions::new().create(true).append(true).open(path);
        if let Err(error) = file.and_then(|mut file| writeln!(file, "{line}")) {
            eprintln!("Could not write remote.log: {error}");
        }
    }
}

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| error.to_string())
}

async fn read_keys(team: &str) -> Result<JwkSet, String> {
    let url = format!("https://{team}.cloudflareaccess.com/cdn-cgi/access/certs");
    let read = async {
        let answer = http()?.get(url).send().await?.error_for_status()?;
        Ok::<_, Box<dyn std::error::Error + Send + Sync>>(answer.bytes().await?)
    };
    let bytes = read.await.map_err(|error| error.to_string())?;
    serde_json::from_slice(&bytes).map_err(|error| error.to_string())
}

/// Starts or stops the server to match `config`.
pub fn apply(app: &AppHandle, config: Config) -> Result<(), String> {
    let remote = app.state::<Arc<Remote>>();
    let mut running = remote.running.lock().unwrap();
    if !config.on {
        *running = None;
    } else if running.is_none() {
        let listen = || {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, PORT))?;
            listener.set_nonblocking(true)?;
            Ok(listener)
        };
        let listener = listen()
            .map_err(|error: std::io::Error| format!("포트 {PORT}을 열지 못했습니다: {error}"))?;
        let (stop, stopped) = oneshot::channel::<()>();
        let router = router(app.clone(), remote.inner().clone());
        tauri::async_runtime::spawn(async move {
            let result = async {
                let listener = tokio::net::TcpListener::from_std(listener)?;
                let until = async { drop(stopped.await) };
                axum::serve(listener, router)
                    .with_graceful_shutdown(until)
                    .await
            };
            if let Err(error) = result.await {
                eprintln!("The phone's server stopped: {error}");
            }
        });
        *running = Some(stop);
    }
    *remote.config.write().unwrap() = config;
    Ok(())
}

fn router(app: AppHandle, remote: Arc<Remote>) -> Router {
    let dir = app.state::<Store>().path("");
    Router::new()
        .route("/api/state", get(state))
        .route("/api/document", get(document))
        .route("/api/jobs", post(ask))
        .route("/api/chat", get(chat).post(write).delete(stop))
        .route("/api/devices", post(add_device).delete(forget_device))
        .fallback(get(page))
        .with_state(app)
        .layer(from_fn_with_state((remote, dir), guard))
}

/// The document is text from pull requests: nothing in the page may load from elsewhere.
const POLICY: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; \
    object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

async fn guard(
    Shared((remote, dir)): Shared<(Arc<Remote>, std::path::PathBuf)>,
    request: Request,
    next: Next,
) -> Response {
    let (method, uri) = (request.method().clone(), request.uri().clone());
    let admitted = remote.admit(&method, request.headers()).await;
    let who = admitted
        .clone()
        .unwrap_or_else(|reason| format!("({reason})"));
    let mut response = match admitted {
        Ok(_) => next.run(request).await,
        Err(_) => StatusCode::FORBIDDEN.into_response(),
    };
    let status = response.status();
    // The phone asks every few seconds whether the conversation went on.
    let nothing_new = method == Method::GET && status == StatusCode::NO_CONTENT;
    if uri.path().starts_with("/api/") && !nothing_new || status == StatusCode::FORBIDDEN {
        let now = chrono::DateTime::<chrono::Utc>::from(SystemTime::now());
        let now = now.to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        remote.log(
            &dir,
            &format!("{now} {who} {method} {uri} {}", status.as_u16()),
        );
    }
    let headers = response.headers_mut();
    for (name, value) in [
        (header::CONTENT_SECURITY_POLICY, POLICY),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::REFERRER_POLICY, "no-referrer"),
        // Nothing of the company's stays on the phone.
        (header::CACHE_CONTROL, "no-store"),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
    response
}

/// The phone's page, built with the window's own.
async fn page(Shared(app): Shared<AppHandle>, uri: Uri) -> Response {
    let path = match uri.path() {
        "/" => "phone.html",
        path @ ("/phone-worker.js" | "/phone.webmanifest" | "/phone-icon.png") => path,
        path if path.starts_with("/assets/") && !path.contains("..") => path,
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    match app.asset_resolver().get(path.into()) {
        Some(asset) => ([(header::CONTENT_TYPE, asset.mime_type)], asset.bytes).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// What the phone is told when something fails; the cause may name files of this computer.
fn failed(error: String) -> StatusCode {
    eprintln!("The phone's request failed: {error}");
    StatusCode::INTERNAL_SERVER_ERROR
}

#[derive(Serialize)]
struct Shown {
    pulls: Vec<Row>,
    jobs: Vec<Job>,
    devices: Vec<Device>,
    push_key: String,
    chat: bool,
}

async fn state(Shared(app): Shared<AppHandle>) -> Result<Json<Shown>, StatusCode> {
    let store = app.state::<Store>();
    let jobs = app.state::<Arc<Remote>>().jobs.lock().unwrap().0.clone();
    Ok(Json(Shown {
        pulls: store.rows().map_err(failed)?,
        jobs,
        devices: store.load("devices").map_err(failed)?,
        push_key: public_key(&push_key(&store).map_err(failed)?),
        chat: chat_is_on(&app).is_ok(),
    }))
}

#[derive(Deserialize)]
struct Target {
    url: String,
}

async fn document(
    Shared(app): Shared<AppHandle>,
    Query(target): Query<Target>,
) -> Result<String, StatusCode> {
    let path = app.state::<Store>().document_path(&target.url);
    fs::read_to_string(path).map_err(|_| StatusCode::NOT_FOUND)
}

async fn ask(Shared(app): Shared<AppHandle>, Json(target): Json<Target>) -> StatusCode {
    if !app.state::<Store>().contains(&target.url) {
        return StatusCode::NOT_FOUND;
    }
    if !app
        .state::<Arc<Remote>>()
        .jobs
        .lock()
        .unwrap()
        .add(target.url)
    {
        return StatusCode::TOO_MANY_REQUESTS;
    }
    let _ = app.emit("remote-job", ());
    StatusCode::ACCEPTED
}

/// Documents the phone asked for. The window hands them to the agent, as it owns the conversation.
// shortcut: kept in memory, so quitting the app forgets them; save them if that turns out to matter.
#[derive(Default)]
struct Jobs(Vec<Job>);

#[derive(Clone, Debug, PartialEq, Serialize)]
struct Job {
    url: String,
    state: Progress,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Progress {
    Waiting,
    Asked,
    Done,
    /// The agent answered without saving a document.
    Unsaved,
}

impl Jobs {
    fn open(&self) -> impl Iterator<Item = &Job> {
        let open = |job: &&Job| matches!(job.state, Progress::Waiting | Progress::Asked);
        self.0.iter().filter(open)
    }

    /// False when too many wait. One that already waits is not asked for twice.
    fn add(&mut self, url: String) -> bool {
        if self.open().any(|job| job.url == url) {
            return true;
        }
        if self.open().count() >= MOST_JOBS {
            return false;
        }
        self.0.retain(|job| job.url != url);
        let state = Progress::Waiting;
        self.0.push(Job { url, state });
        true
    }

    /// Moves every job in one state to another, and returns their addresses.
    fn turn(&mut self, from: Progress, to: Progress) -> Vec<String> {
        let found = self.0.iter_mut().filter(|job| job.state == from);
        found
            .map(|job| {
                job.state = to;
                job.url.clone()
            })
            .collect()
    }

    fn written(&mut self, url: &str) {
        for job in self.0.iter_mut().filter(|job| job.url == url) {
            job.state = Progress::Done;
        }
    }
}

/// The pull requests to ask the agent about now.
#[tauri::command(async)]
pub fn take_remote_jobs(
    store: State<Store>,
    remote: State<Arc<Remote>>,
) -> Result<Vec<Row>, String> {
    let mut rows = store.rows()?;
    let urls = {
        let mut jobs = remote.jobs.lock().unwrap();
        jobs.turn(Progress::Waiting, Progress::Asked)
    };
    rows.retain(|row| urls.contains(&row.pull.url));
    Ok(rows)
}

/// The agent is done with what it was asked, or could not be asked (`asked` is false) and will be later.
#[tauri::command]
pub fn end_remote_jobs(app: AppHandle, remote: State<Arc<Remote>>, asked: bool) {
    let to = if asked {
        Progress::Unsaved
    } else {
        Progress::Waiting
    };
    let urls = remote.jobs.lock().unwrap().turn(Progress::Asked, to);
    if asked {
        for url in urls {
            tell(&app, "문서가 저장되지 않음", &url, false);
        }
        if remote.chat.lock().unwrap().answered() {
            tell(&app, "에이전트가 답했습니다", "", false);
        }
    }
}

/// The conversation as the window last showed it, and what the phone wrote that the window has not taken yet.
// shortcut: kept in memory like the jobs.
#[derive(Default)]
struct Chat {
    /// Grows with every change, also over a restart of the app.
    version: i64,
    shown: serde_json::Value,
    waiting: Vec<Message>,
    /// The phone wrote something, so it is told about the answer.
    due: bool,
    /// When the phone last looked. While the user reads the chat, a notification tells nothing new.
    read: Option<Instant>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Message {
    id: i64,
    text: String,
    /// The pull request it is about.
    url: Option<String>,
    /// The agent could not be asked. It is not tried again on its own.
    failed: bool,
}

impl Chat {
    fn changed(&mut self) -> i64 {
        self.version = chrono::Utc::now().timestamp_millis().max(self.version + 1);
        self.version
    }

    /// False when too many wait.
    fn add(&mut self, text: String, url: Option<String>) -> bool {
        if self
            .waiting
            .iter()
            .filter(|message| !message.failed)
            .count()
            >= MOST_MESSAGES
        {
            return false;
        }
        // The user saw that they failed.
        self.waiting.retain(|message| !message.failed);
        let id = self.changed();
        self.waiting.push(Message {
            id,
            text,
            url,
            failed: false,
        });
        true
    }

    /// Whether to tell the phone that the agent is done with what it wrote.
    fn answered(&mut self) -> bool {
        let reading = |at: Instant| at.elapsed() < Duration::from_secs(10);
        std::mem::take(&mut self.due) && !self.read.is_some_and(reading)
    }

    fn next(&self) -> Option<Message> {
        self.waiting.iter().find(|message| !message.failed).cloned()
    }

    fn handed(&mut self, id: i64, sent: bool) {
        self.changed();
        if sent {
            self.due = true;
            self.waiting.retain(|message| message.id != id);
        }
        for message in self.waiting.iter_mut().filter(|message| message.id == id) {
            message.failed = true;
        }
    }

    /// True when the agent began to wait for an answer to what the phone wrote.
    fn show(&mut self, shown: serde_json::Value) -> bool {
        let asks = |shown: &serde_json::Value| {
            let asking = shown["asking"].as_array();
            asking.is_some_and(|asking| !asking.is_empty())
        };
        let began = self.due && asks(&shown) && !asks(&self.shown);
        self.shown = shown;
        self.changed();
        began
    }
}

fn chat_is_on(app: &AppHandle) -> Result<(), StatusCode> {
    let remote = app.state::<Arc<Remote>>();
    let on = remote.config.read().unwrap().chat;
    on.then_some(()).ok_or(StatusCode::FORBIDDEN)
}

#[derive(Deserialize)]
struct Seen {
    #[serde(default)]
    seen: i64,
}

async fn chat(
    Shared(app): Shared<AppHandle>,
    Query(Seen { seen }): Query<Seen>,
) -> Result<Response, StatusCode> {
    chat_is_on(&app)?;
    let remote = app.state::<Arc<Remote>>();
    let mut chat = remote.chat.lock().unwrap();
    chat.read = Some(Instant::now());
    if chat.version == seen {
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    let answer = serde_json::json!({
        "version": chat.version, "shown": chat.shown, "waiting": chat.waiting,
    });
    Ok(Json(answer).into_response())
}

#[derive(Deserialize)]
struct Written {
    text: String,
    url: Option<String>,
}

async fn write(
    Shared(app): Shared<AppHandle>,
    Json(Written { text, url }): Json<Written>,
) -> Result<StatusCode, StatusCode> {
    chat_is_on(&app)?;
    let text = text.trim();
    if text.is_empty() || text.chars().count() > LONGEST_MESSAGE {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    let store = app.state::<Store>();
    if url.as_ref().is_some_and(|url| !store.contains(url)) {
        return Err(StatusCode::NOT_FOUND);
    }
    let remote = app.state::<Arc<Remote>>();
    if !remote.chat.lock().unwrap().add(text.into(), url) {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    let _ = app.emit("remote-job", ());
    Ok(StatusCode::ACCEPTED)
}

async fn stop(Shared(app): Shared<AppHandle>) -> Result<StatusCode, StatusCode> {
    chat_is_on(&app)?;
    app.state::<Arc<Remote>>().chat.lock().unwrap().due = false;
    let _ = app.emit("remote-stop", ());
    Ok(StatusCode::ACCEPTED)
}

/// The next message of the phone, with the pull request it is about.
#[tauri::command(async)]
pub fn next_remote_message(
    store: State<Store>,
    remote: State<Arc<Remote>>,
) -> Result<Option<(Message, Option<Row>)>, String> {
    let next = remote.chat.lock().unwrap().next();
    let Some(message) = next.filter(|_| remote.config.read().unwrap().chat) else {
        return Ok(None);
    };
    let mut rows = store.rows()?;
    rows.retain(|row| Some(&row.pull.url) == message.url.as_ref());
    Ok(Some((message, rows.pop())))
}

/// The window handed the message to the agent, or could not.
#[tauri::command]
pub fn end_remote_message(remote: State<Arc<Remote>>, id: i64, sent: bool) {
    remote.chat.lock().unwrap().handed(id, sent);
}

/// The window shows the phone its conversation.
#[tauri::command]
pub fn show_chat(app: AppHandle, remote: State<Arc<Remote>>, chat: serde_json::Value) {
    if remote.chat.lock().unwrap().show(chat) {
        tell(&app, "Mac에서 확인이 필요합니다", "", false);
    }
}

/// For an agent that works for the phone: `gh` and `git` find no login, whatever the agent's own settings allow.
/// The agent reads GitHub with the tools of this app instead.
#[tauri::command]
pub fn phone_environment() -> std::collections::BTreeMap<&'static str, &'static str> {
    [
        // `gh` takes this over the login it keeps.
        ("GH_TOKEN", "blocked"),
        ("GIT_SSH_COMMAND", "false"),
        ("GIT_ASKPASS", "false"),
        ("SSH_ASKPASS", "false"),
        ("GIT_TERMINAL_PROMPT", "0"),
        // An empty helper takes out those named before it.
        ("GIT_CONFIG_COUNT", "1"),
        ("GIT_CONFIG_KEY_0", "credential.helper"),
        ("GIT_CONFIG_VALUE_0", ""),
    ]
    .into()
}

/// A browser that gets notifications.
#[derive(Clone, Deserialize, Serialize)]
pub struct Device {
    endpoint: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    name: String,
    /// Also for new review requests, not only for documents.
    #[serde(default)]
    requests: bool,
    p256dh: String,
    auth: String,
}

impl Device {
    /// The push service, when it is one of the browsers' own: this computer sends requests to it.
    fn service(&self) -> Option<String> {
        let uri: Uri = self.endpoint.parse().ok()?;
        let host = uri.host()?;
        let known = host == "fcm.googleapis.com"
            || host == "updates.push.services.mozilla.com"
            || host.ends_with(".push.apple.com")
            || host.ends_with(".notify.windows.com");
        let plain = uri.port().is_none() && uri.authority()?.as_str() == host;
        (known && plain && uri.scheme_str() == Some("https")).then(|| format!("https://{host}"))
    }

    fn message(&self, text: &str) -> Result<axum::http::Request<Vec<u8>>, String> {
        let bytes = |text: &str| BASE64.decode(text).map_err(|error| error.to_string());
        let key = p256::PublicKey::from_sec1_bytes(&bytes(&self.p256dh)?);
        let auth = bytes(&self.auth)?.try_into();
        WebPushBuilder::new(
            self.endpoint.parse().map_err(|_| "endpoint")?,
            key.map_err(|error| error.to_string())?,
            auth.map_err(|_| "auth")?,
        )
        .build(text)
        .map_err(|error| error.to_string())
    }
}

async fn add_device(
    Shared(app): Shared<AppHandle>,
    headers: HeaderMap,
    Json(mut device): Json<Device>,
) -> Result<StatusCode, StatusCode> {
    if device.service().is_none() || device.message("").is_err() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let agent = headers.get(header::USER_AGENT);
    let agent = agent.and_then(|agent| agent.to_str().ok()).unwrap_or("");
    let kinds = ["iPhone", "iPad", "Android", "Mac", "Windows"];
    let kind = kinds.iter().find(|kind| agent.contains(**kind));
    device.name = kind.unwrap_or(&"브라우저").to_string();
    change_devices(&app, |devices| {
        devices.retain(|known| known.endpoint != device.endpoint);
        devices.push(device);
    })
    .map_err(failed)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Endpoint {
    endpoint: String,
}

async fn forget_device(
    Shared(app): Shared<AppHandle>,
    Json(known): Json<Endpoint>,
) -> Result<StatusCode, StatusCode> {
    remove_device(app, known.endpoint).map_err(failed)?;
    Ok(StatusCode::NO_CONTENT)
}

fn change_devices(app: &AppHandle, change: impl FnOnce(&mut Vec<Device>)) -> Result<(), String> {
    let remote = app.state::<Arc<Remote>>();
    let _held = remote.devices.lock().unwrap();
    let store = app.state::<Store>();
    let mut devices = store.load("devices")?;
    change(&mut devices);
    store.save("devices", &devices)
}

#[tauri::command]
pub fn remove_device(app: AppHandle, endpoint: String) -> Result<(), String> {
    change_devices(&app, |devices| {
        devices.retain(|device| device.endpoint != endpoint)
    })
}

#[derive(Serialize)]
pub struct Settings {
    config: Config,
    devices: Vec<Device>,
    port: u16,
}

#[tauri::command(async)]
pub fn remote_settings(store: State<Store>) -> Result<Settings, String> {
    Ok(Settings {
        config: store.remote(),
        devices: store.load("devices")?,
        port: PORT,
    })
}

#[tauri::command(async)]
pub fn set_remote(app: AppHandle, config: Config) -> Result<(), String> {
    let config = config.checked()?;
    apply(&app, config.clone())?;
    app.state::<Store>().save_remote(config)
}

pub fn tell_document(app: &AppHandle, url: &str) {
    let remote = app.state::<Arc<Remote>>();
    remote.jobs.lock().unwrap().written(url);
    tell(app, "문서 준비됨", url, false);
}

pub fn tell_requests(app: &AppHandle, came: &[PullRequest]) {
    let asks = |pull: &&PullRequest| {
        pull.state == "OPEN" && !pull.is_draft && pull.viewer_latest_review.is_none()
    };
    for pull in came.iter().filter(asks) {
        tell(app, "새 리뷰 요청", &pull.url, true);
    }
}

/// A notification. Without an address it is about the chat. Others can see the phone's locked screen, so it names the pull request by its number only.
fn notification(title: &str, url: &str) -> String {
    let parts: Vec<_> = url.split('/').collect();
    let body = match parts[..] {
        [.., repository, "pull", number] => format!("{repository}#{number}"),
        _ => String::new(),
    };
    serde_json::json!({ "title": title, "body": body, "url": url }).to_string()
}

fn tell(app: &AppHandle, title: &str, url: &str, request: bool) {
    let host = {
        let remote = app.state::<Arc<Remote>>();
        let config = remote.config.read().unwrap();
        if !config.on {
            return;
        }
        config.host.clone()
    };
    let (app, text) = (app.clone(), notification(title, url));
    tauri::async_runtime::spawn(async move {
        let store = app.state::<Store>();
        let sent = async {
            let key = push_key(&store)?;
            for device in store.load::<Vec<Device>>("devices")? {
                if request && !device.requests {
                    continue;
                }
                match push(&key, &host, &device, &text).await {
                    // The browser dropped it.
                    Ok(404 | 410) => remove_device(app.clone(), device.endpoint)?,
                    Ok(200..300) => {}
                    Ok(status) => eprintln!("A push service answered {status}."),
                    Err(error) => eprintln!("Could not send a notification: {error}"),
                }
            }
            Ok::<_, String>(())
        };
        if let Err(error) = sent.await {
            eprintln!("Could not send notifications: {error}");
        }
    });
}

async fn push(
    key: &p256::SecretKey,
    host: &str,
    device: &Device,
    text: &str,
) -> Result<u16, String> {
    let service = device.service().ok_or("unknown push service")?;
    let (parts, body) = device.message(text)?.into_parts();
    let answer = http()?
        .post(&device.endpoint)
        .headers(parts.headers)
        .header("authorization", vapid(key, &service, host)?)
        .header("urgency", "normal")
        .body(body)
        .send()
        .await
        // Without the address, which lets anyone who has it write to the device.
        .map_err(|error| error.without_url().to_string())?;
    Ok(answer.status().as_u16())
}

/// Tells the push service that the notification is from the one the browser subscribed to (RFC 8292).
fn vapid(key: &p256::SecretKey, service: &str, host: &str) -> Result<String, String> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let until = now.map_err(|error| error.to_string())?.as_secs() + 12 * 60 * 60;
    let claims = serde_json::json!({
        "aud": service, "exp": until, "sub": format!("https://{host}"),
    });
    let der = key.to_pkcs8_der().map_err(|error| error.to_string())?;
    let signer = EncodingKey::from_ec_der(der.as_bytes());
    let token = jsonwebtoken::encode(&Header::new(Algorithm::ES256), &claims, &signer)
        .map_err(|error| error.to_string())?;
    Ok(format!("vapid t={token}, k={}", public_key(key)))
}

fn public_key(key: &p256::SecretKey) -> String {
    BASE64.encode(key.public_key().to_sec1_bytes())
}

/// Made once: the browsers' subscriptions are for this key only.
fn push_key(store: &Store) -> Result<p256::SecretKey, String> {
    static MAKING: Mutex<()> = Mutex::new(());
    let _held = MAKING.lock().unwrap();
    let saved: String = store.load("push-key")?;
    if saved.is_empty() {
        let key = p256::SecretKey::generate();
        store.save("push-key", &BASE64.encode(key.to_bytes()))?;
        return Ok(key);
    }
    let bytes = BASE64.decode(saved).map_err(|error| error.to_string())?;
    p256::SecretKey::from_slice(&bytes).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use jsonwebtoken::jwk::Jwk;
    use serde_json::{json, Value};
    use std::process::Command;
    use tower::ServiceExt;

    fn config() -> Config {
        Config {
            on: true,
            host: "pr.example.com".into(),
            team: "acme".into(),
            audience: "aud1".into(),
            email: "me@example.com".into(),
            chat: false,
        }
    }

    fn rsa() -> EncodingKey {
        let made = Command::new("openssl").args(["genrsa", "2048"]).output();
        EncodingKey::from_rsa_pem(&made.unwrap().stdout).unwrap()
    }

    fn token(key: &EncodingKey, change: impl FnOnce(&mut Value)) -> String {
        let now = jsonwebtoken::get_current_timestamp();
        let mut claims = json!({
            "aud": ["aud1"], "iss": "https://acme.cloudflareaccess.com",
            "exp": now + 600, "nbf": now - 10, "email": "me@example.com",
        });
        change(&mut claims);
        let mut head = Header::new(Algorithm::RS256);
        head.kid = Some("k1".into());
        jsonwebtoken::encode(&head, &claims, key).unwrap()
    }

    #[tokio::test]
    async fn only_the_user_with_a_token_from_access_gets_in() {
        let (key, other) = (rsa(), rsa());
        let mut public = Jwk::from_encoding_key(&key, Algorithm::RS256).unwrap();
        public.common.key_id = Some("k1".into());
        let remote = Arc::new(Remote::default());
        *remote.config.write().unwrap() = config();
        *remote.keys.lock().await = Keys {
            team: "acme".into(),
            set: JwkSet { keys: vec![public] },
            read: Some(Instant::now()),
        };
        let dir = tempfile::tempdir().unwrap();
        let app = Router::new()
            .route("/api/x", get(|| async {}).post(|| async {}))
            .layer(from_fn_with_state(
                (remote.clone(), dir.path().into()),
                guard,
            ));
        let ask = async |method: &str, headers: &[(&str, &str)]| {
            let mut request = Request::builder().method(method).uri("/api/x");
            for (name, value) in headers {
                request = request.header(*name, *value);
            }
            let request = request.body(Body::empty()).unwrap();
            app.clone().oneshot(request).await.unwrap()
        };
        let host = ("host", "pr.example.com");
        let jwt = "cf-access-jwt-assertion";
        let good = token(&key, |_| {});

        let answer = ask("GET", &[host, (jwt, &good)]).await;
        assert_eq!(answer.status(), 200);
        assert_eq!(answer.headers()["cache-control"], "no-store");

        let now = jsonwebtoken::get_current_timestamp();
        let bad = [
            token(&other, |_| {}),
            token(&key, |claims| claims["aud"] = json!(["aud2"])),
            token(&key, |claims| {
                claims["iss"] = json!("https://evil.cloudflareaccess.com")
            }),
            token(&key, |claims| claims["exp"] = json!(now - 600)),
            token(&key, |claims| claims["nbf"] = json!(now + 600)),
            token(&key, |claims| claims["email"] = json!("you@example.com")),
            token(&key, |claims| {
                claims.as_object_mut().unwrap().remove("email");
            }),
            token(&key, |claims| {
                claims.as_object_mut().unwrap().remove("aud");
            }),
            "junk".into(),
        ];
        for token in &bad {
            assert_eq!(ask("GET", &[host, (jwt, token)]).await.status(), 403);
        }
        assert_eq!(ask("GET", &[host]).await.status(), 403);
        let local = ("host", "127.0.0.1:1431");
        assert_eq!(ask("GET", &[local, (jwt, &good)]).await.status(), 403);

        let mine = ("origin", "https://pr.example.com");
        let theirs = ("origin", "https://evil.example");
        assert_eq!(ask("POST", &[host, mine, (jwt, &good)]).await.status(), 200);
        assert_eq!(
            ask("POST", &[host, theirs, (jwt, &good)]).await.status(),
            403
        );
        assert_eq!(ask("POST", &[host, (jwt, &good)]).await.status(), 403);

        remote.config.write().unwrap().on = false;
        assert_eq!(ask("GET", &[host, (jwt, &good)]).await.status(), 403);

        let log = fs::read_to_string(dir.path().join("remote.log")).unwrap();
        assert!(log.contains("me@example.com GET /api/x 200"));
        assert!(log.contains("(no token) GET /api/x 403") && !log.contains(&good));
    }

    #[test]
    fn settings_are_cleaned_and_must_be_complete_while_on() {
        let pasted = Config {
            host: " https://PR.example.com/ ".into(),
            team: "https://acme.cloudflareaccess.com".into(),
            ..config()
        };
        let clean = pasted.checked().unwrap();
        assert_eq!((&*clean.host, &*clean.team), ("pr.example.com", "acme"));
        let missing = |change: fn(&mut Config)| {
            let mut config = config();
            change(&mut config);
            config.checked().is_err()
        };
        assert!(missing(|config| config.host = "localhost".into()));
        assert!(missing(|config| config.team = "evil.com/x".into()));
        assert!(missing(|config| config.audience.clear()));
        assert!(missing(|config| config.email.clear()));
        assert!(Config::default().checked().is_ok());
    }

    #[test]
    fn a_job_is_asked_once_and_ends_with_a_document_or_without() {
        let mut jobs = Jobs::default();
        assert!(jobs.add("a".into()) && jobs.add("a".into()) && jobs.add("b".into()));
        assert_eq!(jobs.turn(Progress::Waiting, Progress::Asked), ["a", "b"]);
        assert!(jobs.turn(Progress::Waiting, Progress::Asked).is_empty());
        jobs.written("a");
        assert_eq!(jobs.turn(Progress::Asked, Progress::Unsaved), ["b"]);
        assert_eq!(jobs.0[0].state, Progress::Done);
        // It can be asked for again, and only open ones count.
        assert!(jobs.add("a".into()));
        assert!(["c", "d", "e", "f"]
            .iter()
            .all(|url| jobs.add((*url).into())));
        assert!(!jobs.add("g".into()));
    }

    #[test]
    fn messages_wait_their_turn_and_a_failed_one_is_not_sent_again() {
        let mut chat = Chat::default();
        for text in ["1", "2", "3", "4", "5"] {
            assert!(chat.add(text.into(), None));
        }
        assert!(!chat.add("6".into(), None));
        let (first, before) = (chat.next().unwrap(), chat.version);
        chat.handed(first.id, true);
        assert!(chat.due && chat.version > before);
        let second = chat.next().unwrap();
        assert_eq!((&*first.text, &*second.text), ("1", "2"));
        chat.handed(second.id, false);
        assert!(chat.waiting[0].failed);
        assert_eq!(chat.next().unwrap().text, "3");
        assert!(chat.add("6".into(), None) && chat.waiting.iter().all(|message| !message.failed));
    }

    #[test]
    fn the_phone_is_told_once_that_the_agent_waits_and_only_for_its_own_message() {
        let mut chat = Chat::default();
        let asks = || json!({ "asking": ["gh pr merge"] });
        assert!(!chat.show(asks()));
        chat.show(json!({ "asking": [] }));
        chat.due = true;
        assert!(chat.show(asks()) && !chat.show(asks()));
        assert!(chat.answered() && !chat.answered());
        (chat.due, chat.read) = (true, Some(Instant::now()));
        assert!(!chat.answered(), "the user is reading it");
    }

    #[test]
    fn an_agent_for_the_phone_finds_no_login_to_github() {
        let run = |program: &str, args: &[&str]| {
            let dir = tempfile::tempdir().unwrap();
            let config = dir.path().join("gitconfig");
            let helper =
                "[credential \"https://github.com\"]\n\thelper = \"!echo password=secret #\"\n";
            fs::write(&config, helper).unwrap();
            let asked = dir.path().join("asked");
            fs::write(&asked, "protocol=https\nhost=github.com\nusername=me\n\n").unwrap();
            let run = Command::new(program)
                .args(args)
                .env("GIT_CONFIG_GLOBAL", &config)
                .envs(phone_environment())
                .stdin(fs::File::open(asked).unwrap())
                .output()
                .unwrap();
            (run.status.success(), String::from_utf8(run.stdout).unwrap())
        };
        let (found, text) = run("git", &["credential", "fill"]);
        assert!(!found && !text.contains("secret"));
        assert!(!run("git", &["ls-remote", "git@github.com:acme/app.git"]).0);
    }

    #[test]
    fn a_notification_is_signed_and_only_the_device_can_read_it() {
        let phone = p256::SecretKey::generate();
        let auth = [7; 16];
        let mut device = Device {
            endpoint: "https://web.push.apple.com/abc".into(),
            name: String::new(),
            requests: false,
            p256dh: public_key(&phone),
            auth: BASE64.encode(auth),
        };
        let text = notification("문서 준비됨", "https://github.com/acme/app/pull/7");
        assert!(text.contains("\"app#7\""));
        let body = device.message(&text).unwrap().into_body();
        assert!(!body.windows(5).any(|part| part == b"app#7"));
        let read = web_push_native::decrypt(body, &phone, &auth).unwrap();
        assert_eq!(read, text.as_bytes());

        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        let key = push_key(&store).unwrap();
        assert_eq!(public_key(&push_key(&store).unwrap()), public_key(&key));
        let service = device.service().unwrap();
        let signed = vapid(&key, &service, "pr.example.com").unwrap();
        let token = signed.split(['=', ',']).nth(1).unwrap();
        let public = key.public_key().to_sec1_bytes();
        let mut rules = Validation::new(Algorithm::ES256);
        rules.set_audience(&["https://web.push.apple.com"]);
        let verifier = DecodingKey::from_ec_der(&public);
        assert!(jsonwebtoken::decode::<Value>(token, &verifier, &rules).is_ok());

        for endpoint in [
            "http://web.push.apple.com/abc",
            "https://127.0.0.1/abc",
            "https://push.apple.com.evil.example/abc",
            "https://web.push.apple.com:8443/abc",
            "https://user@web.push.apple.com/abc",
        ] {
            device.endpoint = endpoint.into();
            assert!(device.service().is_none(), "{endpoint}");
        }
    }
}
