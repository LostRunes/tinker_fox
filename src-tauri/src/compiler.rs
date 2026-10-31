//! Compiles Arduino sketches with the bundled arduino-cli, and plain C programs (FQBN sdcc:<port>:<code size>)
//! with the bundled SDCC.

use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone, Serialize)]
pub struct CompileResult {
    pub ok: bool,
    pub hex: Option<String>,
    /// Base64 flash image, for cores that don't produce Intel HEX (RP2040…).
    pub bin: Option<String>,
    pub log: String,
}

pub(crate) fn base64(data: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for chunk in data.chunks(3) {
        let n = chunk.iter().enumerate().fold(0u32, |n, (i, &b)| n | (b as u32) << (16 - 8 * i));
        for i in 0..4 {
            out.push(if i <= chunk.len() { ABC[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

#[derive(Default)]
pub struct CompileCache(Mutex<HashMap<u64, CompileResult>>);

/// Locates the `tools/` directory: next to the app when installed, or in the repo during development.
pub fn tools_dir(resource_dir: Option<PathBuf>) -> Option<PathBuf> {
    let candidates = [
        std::env::var_os("TINKERFOX_TOOLS").map(PathBuf::from),
        resource_dir.map(|d| d.join("tools")),
        Some(Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("tools")),
    ];
    candidates.into_iter().flatten().find(|d| d.join("arduino-cli.yaml").exists())
}

/// arduino-cli's settings for this installation. The tools folder can be anywhere (a Microsoft Store install is
/// a read-only folder under WindowsApps), so its config's directories are pointed at it and the result written
/// to the temp folder; downloads, never needed to compile, go there too.
fn cli_config(tools: &Path) -> Result<PathBuf, String> {
    let template = std::fs::read_to_string(tools.join("arduino-cli.yaml")).map_err(|e| e.to_string())?;
    let data = tools.join("arduino-data");
    let quoted = |p: &Path| format!("{:?}", p.to_string_lossy());
    let dirs = format!(
        "directories:\n  data: {}\n  downloads: {}\n  user: {}\n",
        quoted(&data),
        quoted(&std::env::temp_dir().join("tinkerfox-arduino-downloads")),
        quoted(&data.join("user")),
    );
    // Keep everything else (board manager URLs, network settings), replacing the directories block.
    let mut rest = String::new();
    let mut in_dirs = false;
    for line in template.lines() {
        if line.starts_with("directories:") {
            in_dirs = true;
            continue;
        }
        if in_dirs && line.starts_with(' ') {
            continue;
        }
        in_dirs = false;
        rest.push_str(line);
        rest.push('\n');
    }
    let path = std::env::temp_dir().join("tinkerfox-arduino-cli.yaml");
    std::fs::write(&path, dirs + &rest).map_err(|e| e.to_string())?;
    Ok(path)
}

pub fn compile(tools: &Path, cache: &CompileCache, code: &str, fqbn: &str) -> CompileResult {
    let mut h = DefaultHasher::new();
    (fqbn, code).hash(&mut h);
    let key = h.finish();
    if let Some(hit) = cache.0.lock().unwrap().get(&key) {
        return hit.clone();
    }

    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let work = std::env::temp_dir().join(format!("tinkerfox-{nanos}"));
    if fqbn.starts_with("sdcc:") {
        let result = compile_sdcc(tools, &work, code, fqbn).unwrap_or_else(|log| CompileResult { ok: false, hex: None, bin: None, log });
        let _ = std::fs::remove_dir_all(&work);
        if result.ok {
            cache.0.lock().unwrap().insert(key, result.clone());
        }
        return result;
    }
    let sketch_dir = work.join("sketch");
    let out_dir = work.join("out");
    let result = (|| -> Result<CompileResult, String> {
        std::fs::create_dir_all(&sketch_dir).map_err(|e| e.to_string())?;
        std::fs::write(sketch_dir.join("sketch.ino"), code).map_err(|e| e.to_string())?;
        let exe = tools.join("arduino-cli").join(if cfg!(windows) { "arduino-cli.exe" } else { "arduino-cli" });
        let mut cmd = Command::new(exe);
        cmd.arg("--config-file")
            .arg(cli_config(tools)?)
            .args(["compile", "--no-color", "-b", fqbn, "--jobs", "4", "--build-property"])
            // The WebAssembly toolchain for Tinker Fox's API-level boards (ESP32…).
            .arg(format!("tinkerfox.zig.path={}/", tools.join("zig").to_string_lossy()))
            .arg("--output-dir")
            .arg(&out_dir)
            .arg(&sketch_dir);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }
        let output = cmd.output().map_err(|e| format!("Could not run arduino-cli: {e}"))?;
        let log = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr))
            .replace(&sketch_dir.to_string_lossy().to_string(), "sketch");
        if !output.status.success() {
            return Ok(CompileResult { ok: false, hex: None, bin: None, log });
        }
        let hex_path = out_dir.join("sketch.ino.hex");
        if hex_path.exists() {
            let hex = std::fs::read_to_string(hex_path).map_err(|e| e.to_string())?;
            return Ok(CompileResult { ok: true, hex: Some(hex), bin: None, log });
        }
        let bin = std::fs::read(out_dir.join("sketch.ino.bin")).map_err(|e| e.to_string())?;
        Ok(CompileResult { ok: true, hex: None, bin: Some(base64(&bin)), log })
    })();
    let _ = std::fs::remove_dir_all(&work);

    let result = result.unwrap_or_else(|log| CompileResult { ok: false, hex: None, bin: None, log });
    if result.ok {
        cache.0.lock().unwrap().insert(key, result.clone());
    }
    result
}

/// SDCC: main.c → main.ihx for the port named in the FQBN (sdcc:<port>:<code size>[:<internal RAM>]).
fn compile_sdcc(tools: &Path, work: &Path, code: &str, fqbn: &str) -> Result<CompileResult, String> {
    let mut parts = fqbn.split(':').skip(1);
    let port = parts.next().unwrap_or("mcs51");
    let size = parts.next().unwrap_or("8192");
    let iram = parts.next().unwrap_or(if port == "stm8" { "STM8S103" } else { "256" });
    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    std::fs::write(work.join("main.c"), code).map_err(|e| e.to_string())?;
    if port == "stm8" {
        // The register header for the chip named in the FQBN (sdcc:stm8:<code size>:<chip>).
        std::fs::write(work.join("stm8s.h"), include_str!("../../platform/tinkerfox-stm8/stm8s.h")).map_err(|e| e.to_string())?;
    }
    let exe = tools.join("sdcc").join("bin").join(if cfg!(windows) { "sdcc.exe" } else { "sdcc" });
    let mut cmd = Command::new(exe);
    cmd.current_dir(work).arg(format!("-m{port}")).args(["--code-size", size]);
    if port == "mcs51" {
        cmd.args(["--iram-size", iram]);
    } else {
        cmd.arg("--out-fmt-ihx");
        if port == "stm8" {
            cmd.arg("-I.").arg(format!("-D{iram}"));
        }
    }
    cmd.arg("main.c");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output().map_err(|e| format!("Could not run SDCC: {e}"))?;
    let log = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr)).replace(&work.to_string_lossy().to_string(), "");
    if !output.status.success() {
        return Ok(CompileResult { ok: false, hex: None, bin: None, log });
    }
    let hex = std::fs::read_to_string(work.join("main.ihx")).map_err(|e| e.to_string())?;
    Ok(CompileResult { ok: true, hex: Some(hex), bin: None, log })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_rfc4648() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn compiles_blink_and_reports_errors() {
        let tools = tools_dir(None).expect("run `npm run setup:arduino` first");
        let cache = CompileCache::default();
        let ok = compile(&tools, &cache, "void setup(){pinMode(13,OUTPUT);} void loop(){}", "arduino:avr:uno");
        assert!(ok.ok, "{}", ok.log);
        assert!(ok.hex.unwrap().starts_with(':'));
        let bad = compile(&tools, &cache, "void setup(){ oops } void loop(){}", "arduino:avr:uno");
        assert!(!bad.ok);
        assert!(bad.log.contains("oops"), "{}", bad.log);
        assert!(!bad.log.contains("tinkerfox-"), "temp path should be hidden: {}", bad.log);
    }
}
