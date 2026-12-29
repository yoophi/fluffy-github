//! Connection to the Agentic Workbench server, which runs the ACP agents.

use std::path::Path;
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

#[tauri::command]
pub async fn agent_connection(
    window: WebviewWindow,
    state: State<'_, AgentWindows>,
) -> Result<WindowConnection, String> {
    let url = window.url().map_err(|error| error.to_string())?;
    state.connect(window.label(), &url).await
}
