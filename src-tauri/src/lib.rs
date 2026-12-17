mod compiler;
mod net_bridge;

use compiler::{CompileCache, CompileResult};
use tauri::{Manager, State};

#[tauri::command]
async fn compile_sketch(app: tauri::AppHandle, code: String, fqbn: String) -> CompileResult {
    let tools = compiler::tools_dir(app.path().resource_dir().ok());
    let Some(tools) = tools else {
        return CompileResult {
            ok: false,
            hex: None,
            bin: None,
            log: "Arduino toolchain not found. Run `npm run setup:arduino` in the project folder.".into(),
        };
    };
    tauri::async_runtime::spawn_blocking(move || {
        let cache: State<CompileCache> = app.state();
        compiler::compile(&tools, &cache, &code, &fqbn)
    })
    .await
    .unwrap_or_else(|e| CompileResult { ok: false, hex: None, bin: None, log: e.to_string() })
}

/// The local network bridge for simulated boards (started on first use), or an error message.
#[tauri::command]
fn net_bridge_url(bridge: State<NetBridge>) -> Result<String, String> {
    let mut url = bridge.0.lock().unwrap();
    if url.is_none() {
        *url = Some(net_bridge::start().map_err(|e| e.to_string())?);
    }
    Ok(url.clone().unwrap())
}

#[derive(Default)]
struct NetBridge(std::sync::Mutex<Option<String>>);

/// The page only ever reads and writes project files; refusing other paths keeps these commands from being
/// a way to read or overwrite arbitrary files.
fn project_path(path: &str) -> Result<&str, String> {
    let ext = std::path::Path::new(path).extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if ext == "tfox" || ext == "json" {
        Ok(path)
    } else {
        Err("Tinker Fox projects are .tfox files.".into())
    }
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(project_path(&path)?).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(project_path(&path)?, contents).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(CompileCache::default())
        .manage(NetBridge::default())
        .invoke_handler(tauri::generate_handler![compile_sketch, net_bridge_url, read_text_file, write_text_file])
        .run(tauri::generate_context!())
        .expect("error while running Tinker Fox");
}
