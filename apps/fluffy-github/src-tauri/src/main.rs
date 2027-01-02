#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent;
mod github;
mod mcp;
mod remote;
mod store;

use std::path::PathBuf;
use store::{Row, Store};
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;
use workbench_desktop_client::AgentWindows;

/// Reads the list from GitHub again. Finished pull requests are included back to `since`.
#[tauri::command(async)]
fn refresh(app: AppHandle, store: State<Store>, since: String) -> Result<Vec<Row>, String> {
    let came = store.replace(github::review_requests(&since)?)?;
    remote::tell_requests(&app, &came);
    store.rows()
}

/// The agent can ask what the list shows, so the window tells whenever that changes.
#[tauri::command]
fn set_sidebar(store: State<Store>, sidebar: store::Sidebar) {
    store.set_sidebar(sidebar);
}

/// Labels stay in this app; GitHub's own are not touched.
#[tauri::command(async)]
fn set_label(store: State<Store>, url: String, name: String, on: bool) -> Result<Vec<Row>, String> {
    let note = on.then(String::new);
    store.label(vec![(url, name, note)], false)?;
    store.rows()
}

#[derive(serde::Serialize)]
struct Opened {
    pull: github::PullRequest,
    details: serde_json::Value,
    images: String,
}

/// Reads a pull request, listed or not, and brings its row in the list up to date.
#[tauri::command(async)]
fn read_details(store: State<Store>, url: String) -> Result<Opened, String> {
    let (pull, images, details) = std::thread::scope(|scope| {
        let pull = scope.spawn(|| github::pull(&url));
        let images = scope.spawn(|| github::images(&url));
        let details = github::details(&url, 200_000, 50_000);
        (pull.join(), images.join(), details)
    });
    let pull = pull.map_err(|_| "PR 읽기가 중단됐습니다.")??;
    store.update(&pull);
    let details = serde_json::from_str(&details?).map_err(|error| error.to_string())?;
    // Without them the images are links.
    let images = images.ok().and_then(Result::ok).unwrap_or_default();
    Ok(Opened {
        pull,
        details,
        images,
    })
}

#[tauri::command(async)]
fn read_diff(url: String) -> Result<Vec<serde_json::Value>, String> {
    github::files(&url)
}

/// Approves on GitHub in the user's name. Only the window can call it; the agent has no such tool.
#[tauri::command(async)]
fn approve(store: State<Store>, url: String, head: String) -> Result<github::PullRequest, String> {
    let pull = github::approve(&url, &head)?;
    store.update(&pull);
    Ok(pull)
}

#[tauri::command(async)]
fn read_document(store: State<Store>, url: String) -> Result<String, String> {
    std::fs::read_to_string(store.document_path(&url)).map_err(|error| error.to_string())
}

/// Opens the document as the window shows it, with its charts drawn, in the browser, where it can be printed or
/// saved as PDF.
#[tauri::command(async)]
fn open_document(
    app: AppHandle,
    store: State<Store>,
    url: String,
    html: String,
) -> Result<(), String> {
    let path = store.write_drawn(&url, &html)?;
    app.opener()
        .open_path(path.to_string_lossy(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[derive(serde::Serialize)]
struct GhPath {
    chosen: Option<PathBuf>,
    found: Option<PathBuf>,
}

#[tauri::command]
fn gh_path(store: State<Store>) -> GhPath {
    GhPath {
        chosen: store.gh(),
        found: github::find_gh(),
    }
}

/// Asks for the file. Nothing changes until `set_gh_path`.
#[tauri::command(async)]
fn pick_gh(window: tauri::WebviewWindow) -> Option<PathBuf> {
    let found = github::find_gh();
    let mut dialog = window.dialog().file().set_parent(&window);
    if let Some(dir) = found.as_deref().and_then(|path| path.parent()) {
        dialog = dialog.set_directory(dir);
    }
    let picked = dialog.blocking_pick_file()?.into_path().ok()?;
    // The panel follows links, and Homebrew's lead to a folder that the next upgrade removes.
    let same = |path: &PathBuf| path.canonicalize().ok() == picked.canonicalize().ok();
    Some(found.filter(same).unwrap_or(picked))
}

/// An empty path goes back to the `gh` that is found.
#[tauri::command(async)]
fn set_gh_path(store: State<Store>, path: String) -> Result<(), String> {
    let path = Some(path.trim())
        .filter(|path| !path.is_empty())
        .map(PathBuf::from);
    if let Some(path) = &path {
        github::check_gh(path)?;
    }
    store.save_gh(path.clone())?;
    github::use_gh(path);
    Ok(())
}

/// The app's own pages stay in the window; every other link opens in the browser.
fn links<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("links")
        .on_navigation(|webview, url| {
            let own = matches!(url.scheme(), "tauri" | "about")
                || matches!(url.host_str(), Some("tauri.localhost" | "localhost"));
            if !own && matches!(url.scheme(), "https" | "http") {
                if let Err(error) = webview.opener().open_url(url.as_str(), None::<&str>) {
                    eprintln!("Could not open {url}: {error}");
                }
            }
            own
        })
        .build()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(links())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let store = Store::open(dir.clone())?;
            if let Err(error) = agent::write_skills(&dir) {
                eprintln!("Could not write the agents' skills: {error}");
            }
            github::use_gh(store.gh());
            let remote = store.remote();
            app.manage(store);
            app.manage(std::sync::Arc::new(remote::Remote::default()));
            if let Err(error) = remote::apply(app.handle(), remote) {
                eprintln!("Could not open the list to the phone: {error}");
            }
            app.manage(agent::windows(app.handle())?);
            if let Err(error) = mcp::start(app.handle()) {
                eprintln!("Could not start fluffy-github MCP server: {error}");
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, WindowEvent::Destroyed) {
                window.state::<AgentWindows>().retire(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            refresh,
            set_sidebar,
            set_label,
            read_details,
            read_diff,
            approve,
            read_document,
            open_document,
            gh_path,
            pick_gh,
            set_gh_path,
            agent::agent_connection,
            mcp::mcp_url,
            remote::remote_settings,
            remote::set_remote,
            remote::remove_device,
            remote::take_remote_jobs,
            remote::end_remote_jobs,
            remote::next_remote_message,
            remote::end_remote_message,
            remote::show_chat,
            remote::phone_environment
        ])
        .build(tauri::generate_context!())
        .expect("failed to build fluffy-github")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                tauri::async_runtime::block_on(app.state::<AgentWindows>().shutdown());
            }
        });
}
