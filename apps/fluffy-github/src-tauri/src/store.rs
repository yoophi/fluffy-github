//! The review requests last read from GitHub, with what the agent added to them.

use crate::github::PullRequest;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::UNIX_EPOCH,
};

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Group {
    /// Review this now.
    Now,
    /// Can wait.
    Later,
    /// Probably needs no review from me.
    Skip,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Sorted {
    pub group: Group,
    pub note: String,
}

/// A mark that only this app shows.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Label {
    pub name: String,
    /// Why the agent gave it.
    pub note: String,
    /// The commit it was given for: one that says a pull request is safe says nothing about later commits.
    pub head: String,
}

#[derive(Clone, Serialize)]
pub struct Row {
    #[serde(flatten)]
    pub pull: PullRequest,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sorted: Option<Sorted>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub labels: Vec<Label>,
    /// When its document was written, in milliseconds since 1970.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document: Option<u64>,
}

/// The groups are read from disk for every change instead of being kept here: a second copy of the app
/// (`tauri dev` leaves the old one running when it restarts) would otherwise write its old state over them.
pub struct Store {
    dir: PathBuf,
    /// None until the list was read once.
    pulls: Mutex<Option<Vec<PullRequest>>>,
    sidebar: Mutex<Sidebar>,
    /// The commit of each pull request when the agent last read it.
    read: Mutex<BTreeMap<String, String>>,
}

/// What the window's list shows now, as addresses in the order shown.
#[derive(Default, Deserialize)]
pub struct Sidebar {
    shown: Vec<String>,
    checked: Vec<String>,
}

#[derive(Default, Deserialize, Serialize)]
struct Settings {
    gh: Option<PathBuf>,
    #[serde(default)]
    remote: crate::remote::Config,
}

type Groups = BTreeMap<String, Sorted>;
type Labels = BTreeMap<String, Vec<Label>>;
/// Rows with whether each is checked.
type Shown = Vec<(Row, bool)>;

impl Store {
    pub fn open(dir: PathBuf) -> std::io::Result<Self> {
        fs::create_dir_all(dir.join("documents"))?;
        Ok(Self {
            dir,
            pulls: Mutex::default(),
            sidebar: Mutex::default(),
            read: Mutex::default(),
        })
    }

    pub fn rows(&self) -> Result<Vec<Row>, String> {
        let pulls = self.pulls.lock().unwrap();
        let mut groups: Groups = self.load("groups")?;
        let mut labels: Labels = self.load("labels")?;
        Ok(pulls
            .iter()
            .flatten()
            .map(|pull| Row {
                pull: pull.clone(),
                sorted: groups.remove(&pull.url),
                labels: labels.remove(&pull.url).unwrap_or_default(),
                document: written(&self.document_path(&pull.url)),
            })
            .collect())
    }

    pub fn set_sidebar(&self, sidebar: Sidebar) {
        *self.sidebar.lock().unwrap() = sidebar;
    }

    /// The rows the user sees, each with whether it is checked, and the checked ones a filter hides.
    pub fn sidebar(&self) -> Result<(Shown, Vec<Row>), String> {
        let mut rows: BTreeMap<_, _> = self
            .rows()?
            .into_iter()
            .map(|row| (row.pull.url.clone(), row))
            .collect();
        let sidebar = self.sidebar.lock().unwrap();
        let shown = sidebar
            .shown
            .iter()
            .filter_map(|url| Some((rows.remove(url)?, sidebar.checked.contains(url))))
            .collect();
        let hidden = sidebar
            .checked
            .iter()
            .filter_map(|url| rows.remove(url))
            .collect();
        Ok((shown, hidden))
    }

    /// Takes the list just read from GitHub. A pull request that left it and comes back later is a new
    /// request, so its old group is forgotten; its document stays. Returns those that came in since the last time.
    pub fn replace(&self, found: Vec<PullRequest>) -> Result<Vec<PullRequest>, String> {
        let mut pulls = self.pulls.lock().unwrap();
        let mut groups: Groups = self.load("groups")?;
        let before = groups.len();
        groups.retain(|url, _| found.iter().any(|pull| &pull.url == url));
        let came = pulls.as_ref().map_or_else(Vec::new, |old| {
            let new = |pull: &&PullRequest| !old.iter().any(|old| old.url == pull.url);
            found.iter().filter(new).cloned().collect()
        });
        *pulls = Some(found);
        if groups.len() != before {
            self.save("groups", &groups)?;
        }
        Ok(came)
    }

    /// Puts newer data about one pull request in its place in the list, if it is there.
    pub fn update(&self, found: &PullRequest) {
        let mut pulls = self.pulls.lock().unwrap();
        if let Some(pull) = pulls
            .iter_mut()
            .flatten()
            .find(|pull| pull.url == found.url)
        {
            *pull = found.clone();
        }
    }

    /// Returns the URLs that are not in the list.
    pub fn sort(&self, items: Vec<(String, Sorted)>) -> Result<Vec<String>, String> {
        let pulls = self.pulls.lock().unwrap();
        let mut groups: Groups = self.load("groups")?;
        let mut unknown = Vec::new();
        for (url, sorted) in items {
            if pulls.iter().flatten().any(|pull| pull.url == url) {
                groups.insert(url, sorted);
            } else {
                unknown.push(url);
            }
        }
        self.save("groups", &groups)?;
        Ok(unknown)
    }

    /// Gives labels, each as address, name and reason, or takes one off where there is no reason. Returns the URLs
    /// that are not in the list.
    pub fn label(
        &self,
        items: Vec<(String, String, Option<String>)>,
        by_agent: bool,
    ) -> Result<Vec<String>, String> {
        let pulls = self.pulls.lock().unwrap();
        let read = self.read.lock().unwrap();
        let mut labels: Labels = self.load("labels")?;
        let mut unknown = Vec::new();
        for (url, name, note) in items {
            let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
            if name.is_empty() || name.chars().count() > 40 {
                return Err("라벨 이름은 1~40자로 쓰세요.".into());
            }
            let Some(pull) = pulls.iter().flatten().find(|pull| pull.url == url) else {
                unknown.push(url);
                continue;
            };
            let head = read.get(&url).filter(|_| by_agent);
            let given = labels.entry(url).or_default();
            given.retain(|label| label.name != name);
            if let Some(note) = note {
                let head = head.unwrap_or(&pull.head_ref_oid).clone();
                given.push(Label { name, note, head });
            }
        }
        labels.retain(|_, given| !given.is_empty());
        self.save("labels", &labels)?;
        Ok(unknown)
    }

    pub fn contains(&self, url: &str) -> bool {
        let pulls = self.pulls.lock().unwrap();
        pulls.iter().flatten().any(|pull| pull.url == url)
    }

    pub fn write_document(&self, url: &str, body: &str) -> Result<(), String> {
        let pulls = self.pulls.lock().unwrap();
        let pull = pulls
            .iter()
            .flatten()
            .find(|pull| pull.url == url)
            .ok_or("리뷰 요청 목록에 없는 PR입니다.")?;
        // The commit it describes. Not the list's, which may be newer: the list refreshes while the agent writes.
        let read = self.read.lock().unwrap().get(url).cloned();
        let head = read
            .or_else(|| self.document_head(url))
            .unwrap_or_else(|| pull.head_ref_oid.clone());
        let html = document_html(pull, &head, &self.with_kept_images(url, body))?;
        write(&self.document_path(url), html.as_bytes())
    }

    /// The sections the agent wrote. An image inside them is too long for a tool answer, so it is a
    /// `kept-image-N` that `write_document` turns back into the image.
    pub fn read_document(&self, url: &str) -> Result<String, String> {
        let body = self.document_body(url).ok_or("아직 문서가 없습니다.")?;
        let mut short = body.clone();
        for (index, image) in images(&body).into_iter().enumerate() {
            short = short.replacen(image, &format!("kept-image-{index}"), 1);
        }
        Ok(short)
    }

    pub fn agent_reads(&self, pull: &PullRequest) {
        let mut read = self.read.lock().unwrap();
        read.insert(pull.url.clone(), pull.head_ref_oid.clone());
    }

    /// What happened to the pull request, as GitHub has it now, since its document was written.
    pub fn since_document(&self, pull: &PullRequest) -> &'static str {
        let head = self.document_head(&pull.url);
        if head.as_ref().is_some_and(|head| *head != pull.head_ref_oid) {
            return "코드 변경됨: 문서를 쓴 뒤 새 커밋이 올라왔습니다.";
        }
        let updated = chrono::DateTime::parse_from_rfc3339(&pull.updated_at)
            .map(|time| time.timestamp_millis() as u64);
        match (written(&self.document_path(&pull.url)), updated) {
            (Some(written), Ok(updated)) if updated <= written => {
                "변경 없음: 문서를 쓴 뒤 PR에 아무 변화도 없습니다."
            }
            _ if head.is_some() => {
                "코드 변경 없음: 커밋은 그대로이고 본문, 댓글, 리뷰 같은 다른 활동이 있었습니다."
            }
            // Documents from before the commit was kept.
            _ => "알 수 없음: 문서를 쓴 뒤 PR에 활동이 있었지만 코드가 바뀌었는지는 모릅니다.",
        }
    }

    fn document_head(&self, url: &str) -> Option<String> {
        let html = fs::read_to_string(self.document_path(url)).ok()?;
        // Only above the heading: below it is what the agent wrote.
        let (_, rest) = html.split_once("<header>")?.0.split_once(HEAD)?;
        Some(rest.split_once('"')?.0.to_owned())
    }

    fn with_kept_images(&self, url: &str, body: &str) -> String {
        let old = self.document_body(url).unwrap_or_default();
        let mut body = body.to_owned();
        // From the last, so that 1 is not found in 10.
        for (index, image) in images(&old).into_iter().enumerate().rev() {
            body = body.replace(&format!("kept-image-{index}"), image);
        }
        body
    }

    fn document_body(&self, url: &str) -> Option<String> {
        let html = fs::read_to_string(self.document_path(url)).ok()?;
        let (_, rest) = html.split_once("</header>\n")?;
        Some(rest.rsplit_once("\n</body>")?.0.to_owned())
    }

    /// Beside the document, which keeps the source of its charts.
    pub fn write_drawn(&self, url: &str, html: &str) -> Result<PathBuf, String> {
        let path = self.document_path(url).with_extension("drawn.html");
        write(&path, html.as_bytes())?;
        Ok(path)
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    pub fn document_path(&self, url: &str) -> PathBuf {
        let name: String = url
            .trim_start_matches("https://")
            .chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || ".-".contains(c) {
                    c
                } else {
                    '_'
                }
            })
            .collect();
        self.dir.join("documents").join(format!("{name}.html"))
    }

    /// The `gh` the user chose, if any.
    pub fn gh(&self) -> Option<PathBuf> {
        self.settings().gh
    }

    pub fn remote(&self) -> crate::remote::Config {
        self.settings().remote
    }

    fn settings(&self) -> Settings {
        self.load("settings").unwrap_or_else(|error| {
            eprintln!("Could not read the settings: {error}");
            Settings::default()
        })
    }

    pub fn save_gh(&self, gh: Option<PathBuf>) -> Result<(), String> {
        let settings = self.load("settings")?;
        self.save("settings", &Settings { gh, ..settings })
    }

    pub fn save_remote(&self, remote: crate::remote::Config) -> Result<(), String> {
        let settings = self.load("settings")?;
        self.save("settings", &Settings { remote, ..settings })
    }

    pub fn load<T: Default + DeserializeOwned>(&self, name: &str) -> Result<T, String> {
        let path = self.dir.join(format!("{name}.json"));
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
            Err(error) => return Err(format!("{}: {error}", path.display())),
        };
        serde_json::from_slice(&bytes).or_else(|error| {
            eprintln!("Could not read {}: {error}", path.display());
            // Kept aside, so the next save does not replace it.
            fs::rename(&path, self.dir.join(format!("{name}.broken.json")))
                .map(|()| T::default())
                .map_err(|error| format!("{}: {error}", path.display()))
        })
    }

    pub fn save(&self, name: &str, value: &impl Serialize) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(value).map_err(|error| error.to_string())?;
        write(&self.dir.join(format!("{name}.json")), &json)
    }
}

const HEAD: &str = "<meta name=\"pull-request-head\" content=\"";

/// The `data:` images in a document, in order.
fn images(body: &str) -> Vec<&str> {
    body.match_indices("data:image/")
        .map(|(start, _)| {
            let rest = &body[start..];
            &rest[..rest.find(['"', '\'', ')', '>', ' ']).unwrap_or(rest.len())]
        })
        .collect()
}

fn written(path: &Path) -> Option<u64> {
    let time = fs::metadata(path).ok()?.modified().ok()?;
    Some(time.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let write = || -> std::io::Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
        file.write_all(bytes)?;
        file.persist(path)?;
        Ok(())
    };
    write().map_err(|error| format!("{}: {error}", path.display()))
}

/// The agent writes only the sections; the app adds the heading and the style, so every document looks the same.
/// The text comes from a pull request, which anyone may have written: nothing in it may run or load.
fn document_html(pull: &PullRequest, head: &str, body: &str) -> Result<String, String> {
    let lower = body.to_ascii_lowercase();
    for tag in ["script", "meta", "iframe", "base", "link", "style", "form"] {
        if lower.contains(&format!("<{tag}")) {
            return Err(format!(
                "<{tag}>는 쓸 수 없습니다. 코드로 보여 주려면 &lt;로 바꾸세요."
            ));
        }
    }
    Ok(format!(
        r#"<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
{HEAD}{head}">
<title>{title}</title>
<style>
{style}</style>
</head>
<body>
<header>
<p>{repository} #{number} · {author}</p>
<h1>{title}</h1>
<p><a href="{url}">GitHub에서 보기</a></p>
</header>
{body}
</body>
</html>
"#,
        style = include_str!("document.css"),
        title = escape(&pull.title),
        repository = escape(&pull.repository.name_with_owner),
        number = pull.number,
        author = escape(&pull.author.login),
        url = escape(&pull.url),
        head = escape(head),
    ))
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::github::{Author, Repository};

    const URL: &str = "https://github.com/acme/app/pull/7";

    fn pull(url: &str) -> PullRequest {
        PullRequest {
            number: 7,
            title: "Fix <b>".into(),
            url: url.into(),
            is_draft: false,
            state: "OPEN".into(),
            review_decision: None,
            viewer_latest_review: None,
            viewer_commented: false,
            created_at: "2026-12-27T00:00:00Z".into(),
            updated_at: "2026-12-28T00:00:00Z".into(),
            head_ref_oid: "abc".into(),
            author: Author {
                login: "kim".into(),
            },
            repository: Repository {
                name_with_owner: "acme/app".into(),
            },
        }
    }

    fn now() -> Sorted {
        Sorted {
            group: Group::Now,
            note: "결제".into(),
        }
    }

    #[test]
    fn the_sidebar_keeps_the_order_shown_and_the_checked_ones_a_filter_hides() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        store
            .replace(["a", "b", "c", "d"].map(pull).to_vec())
            .unwrap();
        store.set_sidebar(Sidebar {
            shown: ["c", "gone", "a"].map(String::from).to_vec(),
            checked: ["a", "d"].map(String::from).to_vec(),
        });
        let (shown, hidden) = store.sidebar().unwrap();
        let shown: Vec<_> = shown
            .iter()
            .map(|(row, checked)| (row.pull.url.as_str(), *checked))
            .collect();
        assert_eq!(shown, [("c", false), ("a", true)]);
        assert_eq!(hidden.len(), 1);
        assert_eq!(hidden[0].pull.url, "d");
    }

    #[test]
    fn groups_survive_a_restart_until_the_request_goes_away() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        let unknown = store
            .sort(vec![(URL.into(), now()), ("https://x".into(), now())])
            .unwrap();
        assert_eq!(unknown, ["https://x"]);

        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        assert_eq!(
            store.rows().unwrap()[0].sorted.as_ref().unwrap().group,
            Group::Now
        );
        store.replace(vec![]).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        assert!(store.rows().unwrap()[0].sorted.is_none());
    }

    #[test]
    fn the_chosen_gh_survives_a_restart_until_it_is_cleared() {
        let dir = tempfile::tempdir().unwrap();
        let open = || Store::open(dir.path().into()).unwrap();
        assert_eq!(open().gh(), None);
        open().save_gh(Some("/opt/my tools/gh".into())).unwrap();
        assert_eq!(open().gh(), Some("/opt/my tools/gh".into()));
        open().save_gh(None).unwrap();
        assert_eq!(open().gh(), None);
    }

    #[test]
    fn only_what_comes_in_after_the_first_reading_is_new() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        assert!(store.replace(vec![]).unwrap().is_empty());
        assert_eq!(store.replace(vec![pull("a")]).unwrap().len(), 1);
        let came = store.replace(vec![pull("b"), pull("a")]).unwrap();
        assert_eq!((came.len(), came[0].url.as_str()), (1, "b"));

        let store = Store::open(dir.path().into()).unwrap();
        assert!(store.replace(vec![pull("a")]).unwrap().is_empty());
    }

    #[test]
    fn saving_one_setting_keeps_the_other() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        let remote = crate::remote::Config {
            host: "pr.example.com".into(),
            ..Default::default()
        };
        store.save_remote(remote).unwrap();
        store.save_gh(Some("/bin/gh".into())).unwrap();
        store.save_remote(store.remote()).unwrap();
        assert_eq!(store.remote().host, "pr.example.com");
        assert_eq!(store.gh(), Some("/bin/gh".into()));
    }

    #[test]
    fn newer_data_replaces_only_a_listed_pull_request() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        let mut merged = pull(URL);
        merged.state = "MERGED".into();
        store.update(&merged);
        store.update(&pull("https://github.com/acme/app/pull/8"));
        let rows = store.rows().unwrap();
        assert_eq!((rows.len(), rows[0].pull.state.as_str()), (1, "MERGED"));
    }

    #[test]
    fn a_document_cannot_run_or_load_anything() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        assert!(store.write_document(URL, "<SCRIPT>1</SCRIPT>").is_err());
        assert!(store.write_document("https://x", "<p>1</p>").is_err());
        assert!(store.rows().unwrap()[0].document.is_none());

        store.write_document(URL, "<p>요약</p>").unwrap();
        let html = fs::read_to_string(store.document_path(URL)).unwrap();
        assert!(html.contains("<p>요약</p>") && html.contains("Fix &lt;b&gt;"));
        assert!(html.contains("default-src 'none'"));
        assert!(store.rows().unwrap()[0].document.is_some());

        let drawn = store.write_drawn(URL, "<svg>").unwrap();
        assert_ne!(drawn, store.document_path(URL));
        assert_eq!(fs::read_to_string(store.document_path(URL)).unwrap(), html);
    }

    #[test]
    fn a_document_can_be_read_changed_and_saved_without_losing_its_images() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pull(URL)]).unwrap();
        assert!(store.read_document(URL).is_err());

        let image = |n: usize| format!("<img src=\"data:image/png;base64,{}\">", "A".repeat(n + 1));
        let body = (0..11).map(image).collect::<String>() + "<p>전</p>";
        store.write_document(URL, &body).unwrap();
        let read = store.read_document(URL).unwrap();
        assert!(read.starts_with("<img src=\"kept-image-0\">") && !read.contains("data:"));

        store
            .write_document(URL, &read.replace("전", "후"))
            .unwrap();
        assert_eq!(store.document_body(URL).unwrap(), body.replace("전", "후"));
    }

    #[test]
    fn a_document_tells_what_changed_since_it_was_written() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        let since = |pull: &PullRequest| store.since_document(pull).split(':').next().unwrap();
        let mut now = pull(URL);
        store.replace(vec![now.clone()]).unwrap();
        store.agent_reads(&now);
        // Pushed while the agent was writing, and already in the list.
        let mut pushed = now.clone();
        pushed.head_ref_oid = "def".into();
        store.replace(vec![pushed.clone()]).unwrap();
        store.write_document(URL, "<p>1</p>").unwrap();

        now.updated_at = "2020-01-01T00:00:00Z".into();
        assert_eq!(since(&now), "변경 없음");
        now.updated_at = "2999-01-01T00:00:00Z".into();
        assert_eq!(since(&now), "코드 변경 없음");
        assert_eq!(since(&pushed), "코드 변경됨");

        // Changing the text without reading the pull request again does not make it newer.
        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![pushed.clone()]).unwrap();
        store.write_document(URL, "<p>2</p>").unwrap();
        assert!(store.since_document(&pushed).starts_with("코드 변경됨"));

        let path = store.document_path(URL);
        let old = fs::read_to_string(&path).unwrap().replace(HEAD, "");
        fs::write(&path, old).unwrap();
        assert!(store.since_document(&now).starts_with("알 수 없음"));
        now.updated_at = "2020-01-01T00:00:00Z".into();
        assert!(store.since_document(&now).starts_with("변경 없음"));
    }

    #[test]
    fn a_label_survives_a_restart_and_keeps_the_commit_it_was_given_for() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        let mut now = pull(URL);
        store.agent_reads(&now);
        now.head_ref_oid = "def".into();
        store.replace(vec![now.clone()]).unwrap();
        let give = |url: &str, name: &str, by_agent| {
            store.label(
                vec![(url.into(), name.into(), Some("문구".into()))],
                by_agent,
            )
        };
        assert_eq!(give("https://x", "위험 없음", true).unwrap(), ["https://x"]);
        assert!(give(URL, "  ", true).is_err());
        give(URL, " 위험  없음 ", true).unwrap();
        give(URL, "위험 없음", true).unwrap();
        give(URL, "내일", false).unwrap();

        let store = Store::open(dir.path().into()).unwrap();
        store.replace(vec![now]).unwrap();
        let labels = || store.rows().unwrap().remove(0).labels;
        let found: Vec<_> = labels().into_iter().map(|l| (l.name, l.head)).collect();
        assert_eq!(
            found,
            [
                ("위험 없음".into(), "abc".into()),
                ("내일".into(), "def".to_string())
            ]
        );
        store
            .label(vec![(URL.into(), "위험 없음".into(), None)], true)
            .unwrap();
        assert_eq!(labels().len(), 1);
    }

    #[test]
    fn a_second_copy_of_the_app_does_not_undo_groups() {
        let dir = tempfile::tempdir().unwrap();
        let old = Store::open(dir.path().into()).unwrap();
        old.replace(vec![pull(URL)]).unwrap();
        let new = Store::open(dir.path().into()).unwrap();
        new.replace(vec![pull(URL)]).unwrap();
        new.sort(vec![(URL.into(), now())]).unwrap();
        old.replace(vec![pull(URL)]).unwrap();
        assert!(new.rows().unwrap()[0].sorted.is_some());
    }

    #[test]
    fn an_unreadable_file_is_kept_aside() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("groups.json"), "{").unwrap();
        let store = Store::open(dir.path().into()).unwrap();
        assert!(store.rows().unwrap().is_empty());
        assert_eq!(
            fs::read_to_string(dir.path().join("groups.broken.json")).unwrap(),
            "{"
        );
    }
}
