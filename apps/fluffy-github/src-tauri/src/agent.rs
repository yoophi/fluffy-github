//! Connection to the Agentic Workbench server, which runs the ACP agents.

use std::{fs, path::Path};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use workbench_desktop_client::{AgentWindows, WindowConnection};

pub fn windows(app: &AppHandle) -> tauri::Result<AgentWindows> {
    Ok(AgentWindows::new(
        &app.path().data_dir()?,
        tauri::async_runtime::handle().inner().clone(),
        &Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../vendor/agentic-workspace/target"),
        1430,
    ))
}

const SKILLS: [(&str, &str); 2] = [
    (
        "pr-review-document",
        include_str!("../skills/pr-review-document/SKILL.md"),
    ),
    (
        "pr-approval-check",
        include_str!("../skills/pr-approval-check/SKILL.md"),
    ),
];

/// Puts the app's skills where the agents look for those of the folder they work in: Claude in `.claude`, the others in
/// `.agents`. Written at every start, so that they are the ones this version came with.
pub fn write_skills(dir: &Path) -> std::io::Result<()> {
    for home in [".claude", ".agents"] {
        for (name, text) in SKILLS {
            let dir = dir.join(home).join("skills").join(name);
            fs::create_dir_all(&dir)?;
            fs::write(dir.join("SKILL.md"), text)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn agent_connection(
    window: WebviewWindow,
    state: State<'_, AgentWindows>,
) -> Result<WindowConnection, String> {
    let url = window.url().map_err(|error| error.to_string())?;
    state.connect(window.label(), &url).await
}
