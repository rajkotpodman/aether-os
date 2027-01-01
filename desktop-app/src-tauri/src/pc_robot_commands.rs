//! Tauri command & Kill-Switch bridge into `pc_robot` while preserving all SpeakoFlow voice features.

use once_cell::sync::Lazy;
use pc_robot::{
    capture_browser_dom, capture_uia_snapshot, execute_action, global_kill_switch, global_takeover,
    ActionRequest, ActionResult, AuditEntry, AuditLogger, BrowserDomSnapshot, CapturedFrame,
    ScreenPerceptionConfig, ScreenPerceptionEngine, SkillCandidate, SkillsStore, TakeoverStatus,
    UiaSnapshot, VoiceSkill,
};
use serde::{Deserialize, Serialize};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::path::PathBuf;
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, Manager};

static BACKEND_CHILD: Lazy<Mutex<Option<Child>>> = Lazy::new(|| Mutex::new(None));

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectivityStatus {
    pub status: String,
    pub reason: String,
    pub backend_running: bool,
    pub has_api_keys: bool,
    pub ollama_reachable: bool,
}

fn is_tcp_reachable(host_port: &str, timeout_ms: u64) -> bool {
    let Ok(addrs) = host_port.to_socket_addrs() else {
        return false;
    };
    for addr in addrs {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(timeout_ms)).is_ok() {
            return true;
        }
    }
    false
}

fn extract_host_port(url: &str, default_port: u16) -> Option<String> {
    let stripped = url
        .trim()
        .strip_prefix("http://")
        .or_else(|| url.trim().strip_prefix("https://"))
        .unwrap_or(url.trim());
    let host_part = stripped.split('/').next().unwrap_or("").trim();
    if host_part.is_empty() {
        return None;
    }
    if host_part.contains(':') {
        Some(host_part.to_string())
    } else {
        Some(format!("{host_part}:{default_port}"))
    }
}

fn find_server_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        let mut cur = Some(cwd.as_path());
        for _ in 0..5 {
            if let Some(p) = cur {
                candidates.push(p.to_path_buf());
                cur = p.parent();
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut cur = exe.parent();
        for _ in 0..6 {
            if let Some(p) = cur {
                candidates.push(p.to_path_buf());
                cur = p.parent();
            }
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir);
    }
    if let Ok(custom_dir) = std::env::var("SPEAKOFLOW_SERVER_DIR") {
        if !custom_dir.trim().is_empty() {
            candidates.push(PathBuf::from(custom_dir.trim()));
        }
    }
    let home = dirs_or_home();
    candidates.push(home.join("aether-os"));
    candidates.push(PathBuf::from(r"E:\ai asistent\aether-os"));
    candidates.push(home.join("ai-voice-assistant"));
    candidates.push(PathBuf::from(r"E:\ai asistent\ai-voice-assistant"));
    candidates.into_iter().find(|d| d.join("server.ts").is_file())
}

pub fn ensure_backend_running(app: &tauri::AppHandle) {
    if is_tcp_reachable("127.0.0.1:3000", 200) {
        return;
    }
    let Some(server_dir) = find_server_dir(app) else {
        log::info!("Auto-start skipped: server.ts not found adjacent to executable");
        return;
    };

    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("cmd");
        c.args(["/C", "npx", "tsx", "server.ts"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        c
    } else {
        let mut c = Command::new("npx");
        c.args(["tsx", "server.ts"]);
        c
    };

    cmd.current_dir(&server_dir)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    match cmd.spawn() {
        Ok(child) => {
            log::info!("Auto-started local backend server.ts from {:?}", server_dir);
            if let Ok(mut guard) = BACKEND_CHILD.lock() {
                *guard = Some(child);
            }
        }
        Err(e) => {
            log::warn!("Failed to auto-start server.ts: {}", e);
        }
    }
}

pub fn stop_backend_if_started() {
    if let Ok(mut guard) = BACKEND_CHILD.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
            log::info!("Stopped auto-started local backend server.ts");
        }
    }
}

static SCREEN_ENGINE: Lazy<Mutex<ScreenPerceptionEngine>> =
    Lazy::new(|| Mutex::new(ScreenPerceptionEngine::new(ScreenPerceptionConfig::default())));

static SCREEN_WATCHING: AtomicBool = AtomicBool::new(true);
static AVATAR_ENABLED: AtomicBool = AtomicBool::new(true);
static AVATAR_SHOW_ON_MINIMIZE: AtomicBool = AtomicBool::new(true);
static AVATAR_ALWAYS_ON_TOP: AtomicBool = AtomicBool::new(true);
static STEALTH_MAIN: AtomicBool = AtomicBool::new(false);
static STEALTH_AVATAR: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StealthStatus {
    pub main: bool,
    pub avatar: bool,
}

#[derive(Debug, Clone, Serialize)]
struct StealthChangedPayload {
    window_label: String,
    enabled: bool,
}

#[tauri::command]
pub fn set_stealth_mode(
    app: tauri::AppHandle,
    window_label: String,
    enabled: bool,
) -> Result<(), String> {
    let label = if window_label.trim().is_empty() {
        "main".to_string()
    } else {
        window_label.trim().to_string()
    };

    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window '{label}' not found"))?;

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::UI::WindowsAndMessaging::{
            SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE,
        };
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        let affinity = if enabled {
            WDA_EXCLUDEFROMCAPTURE
        } else {
            WDA_NONE
        };
        unsafe { SetWindowDisplayAffinity(hwnd, affinity) }
            .map_err(|e| format!("SetWindowDisplayAffinity failed for '{label}': {e}"))?;
    }

    if label == "main" {
        STEALTH_MAIN.store(enabled, Ordering::SeqCst);
    } else if label == "avatar" {
        STEALTH_AVATAR.store(enabled, Ordering::SeqCst);
    }

    let _ = app.emit(
        "aether-stealth-changed",
        StealthChangedPayload {
            window_label: label,
            enabled,
        },
    );
    Ok(())
}

#[tauri::command]
pub fn pc_robot_get_stealth_status() -> StealthStatus {
    StealthStatus {
        main: STEALTH_MAIN.load(Ordering::SeqCst),
        avatar: STEALTH_AVATAR.load(Ordering::SeqCst),
    }
}

pub fn toggle_all_stealth(app: &tauri::AppHandle) -> bool {
    let next = !(STEALTH_MAIN.load(Ordering::SeqCst) || STEALTH_AVATAR.load(Ordering::SeqCst));
    for label in ["main", "avatar"] {
        let _ = set_stealth_mode(app.clone(), label.to_string(), next);
    }
    next
}

pub fn should_show_avatar_on_minimize() -> bool {
    AVATAR_ENABLED.load(Ordering::SeqCst) && AVATAR_SHOW_ON_MINIMIZE.load(Ordering::SeqCst)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ByoAssistantSettings {
    pub has_gemini_key: bool,
    pub has_groq_key: bool,
    pub ollama_url: String,
    pub kokoro_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ByoAssistantSaveInput {
    pub gemini_api_key: String,
    pub groq_api_key: String,
    pub ollama_url: String,
    pub kokoro_url: String,
}

fn non_secret_settings_path() -> PathBuf {
    let base = dirs_or_home().join(".ai-voice-assistant");
    base.join("assistant_urls.json")
}

fn dirs_or_home() -> PathBuf {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn start_kill_switch_hotkey() {
    global_kill_switch().start_global_hotkey_listener();
}

pub fn start_http_bridge() {
    crate::pc_robot_bridge::start_http_bridge();
}

pub fn start_takeover_monitor() {
    global_takeover().start_override_monitor();
}

#[tauri::command]
pub fn pc_robot_capture_screen_if_changed() -> Result<Option<CapturedFrame>, String> {
    if !SCREEN_WATCHING.load(Ordering::SeqCst) {
        return Ok(None);
    }
    let mut engine = SCREEN_ENGINE
        .lock()
        .map_err(|e| format!("Screen engine lock poisoned: {e}"))?;
    engine.capture_if_changed().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_set_screen_watching(enabled: bool) -> bool {
    SCREEN_WATCHING.store(enabled, Ordering::SeqCst);
    enabled
}

#[tauri::command]
pub fn pc_robot_get_screen_watching() -> bool {
    SCREEN_WATCHING.load(Ordering::SeqCst)
}

#[tauri::command]
pub fn pc_robot_uia_snapshot(max_elements: Option<usize>) -> Result<UiaSnapshot, String> {
    capture_uia_snapshot(max_elements.unwrap_or(80)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_execute_action(request: ActionRequest) -> Result<ActionResult, String> {
    let logger = AuditLogger::default_workspace_logger();
    execute_action(&request, &logger, None).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_read_audit_log(limit: Option<usize>) -> Result<Vec<AuditEntry>, String> {
    let logger = AuditLogger::default_workspace_logger();
    logger
        .read_entries(limit.unwrap_or(100))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_replay_workflow(actions: Vec<ActionRequest>) -> Result<Vec<ActionResult>, String> {
    let logger = AuditLogger::default_workspace_logger();
    let mut results = Vec::with_capacity(actions.len());
    for req in &actions {
        if matches!(req, ActionRequest::RawClick { .. }) {
            return Err("Replay Workflow only permits L0-L3 semantic actions.".to_string());
        }
        let res = execute_action(req, &logger, None).map_err(|e| e.to_string())?;
        results.push(res);
    }
    Ok(results)
}

#[tauri::command]
pub fn pc_robot_save_byo_settings(input: ByoAssistantSaveInput) -> Result<ByoAssistantSettings, String> {
    // Store API keys exclusively in OS keychain (Windows Credential Manager); never in plain files
    #[cfg(windows)]
    {
        if !input.gemini_api_key.trim().is_empty() {
            let entry = keyring::Entry::new("ai-voice-assistant", "gemini_api_key")
                .map_err(|e| e.to_string())?;
            entry
                .set_password(input.gemini_api_key.trim())
                .map_err(|e| e.to_string())?;
        }
        if !input.groq_api_key.trim().is_empty() {
            let entry = keyring::Entry::new("ai-voice-assistant", "groq_api_key")
                .map_err(|e| e.to_string())?;
            entry
                .set_password(input.groq_api_key.trim())
                .map_err(|e| e.to_string())?;
        }
    }

    let path = non_secret_settings_path();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let urls_json = serde_json::json!({
        "ollama_url": input.ollama_url.trim(),
        "kokoro_url": input.kokoro_url.trim(),
    });
    std::fs::write(&path, serde_json::to_string_pretty(&urls_json).unwrap())
        .map_err(|e| e.to_string())?;

    pc_robot_load_byo_settings()
}

#[tauri::command]
pub fn pc_robot_load_byo_settings() -> Result<ByoAssistantSettings, String> {
    let mut has_gemini_key = false;
    let mut has_groq_key = false;

    #[cfg(windows)]
    {
        if let Ok(e) = keyring::Entry::new("ai-voice-assistant", "gemini_api_key") {
            has_gemini_key = e.get_password().map(|v| !v.is_empty()).unwrap_or(false);
        }
        if let Ok(e) = keyring::Entry::new("ai-voice-assistant", "groq_api_key") {
            has_groq_key = e.get_password().map(|v| !v.is_empty()).unwrap_or(false);
        }
    }

    let path = non_secret_settings_path();
    let mut ollama_url = "http://localhost:11434/v1".to_string();
    let mut kokoro_url = "http://localhost:8880/v1".to_string();
    if path.exists() {
        if let Ok(raw) = std::fs::read_to_string(&path) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(u) = val.get("ollama_url").and_then(|v| v.as_str()) {
                    if !u.is_empty() {
                        ollama_url = u.to_string();
                    }
                }
                if let Some(u) = val.get("kokoro_url").and_then(|v| v.as_str()) {
                    if !u.is_empty() {
                        kokoro_url = u.to_string();
                    }
                }
            }
        }
    }

    Ok(ByoAssistantSettings {
        has_gemini_key,
        has_groq_key,
        ollama_url,
        kokoro_url,
    })
}

#[tauri::command]
pub fn pc_robot_toggle_floating_hud(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(hud_win) = app.get_webview_window("floating-hud") {
        let visible = hud_win.is_visible().unwrap_or(false);
        if visible {
            hud_win.hide().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        let _ = hud_win.unminimize();
        hud_win.show().map_err(|e| e.to_string())?;
        let _ = hud_win.set_focus();
        return Ok(true);
    }
    Err("Floating HUD window not found".to_string())
}

#[tauri::command]
pub fn pc_robot_get_connectivity_status() -> ConnectivityStatus {
    let backend_running = is_tcp_reachable("127.0.0.1:3000", 200)
        || SocketAddr::from(([127, 0, 0, 1], 3000))
            .pipe_connect(200);
    let byo = pc_robot_load_byo_settings().ok();
    let has_env_keys = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY"]
        .iter()
        .any(|k| std::env::var(k).map(|v| !v.trim().is_empty()).unwrap_or(false));
    let has_api_keys = has_env_keys
        || byo
            .as_ref()
            .map(|b| b.has_gemini_key || b.has_groq_key)
            .unwrap_or(false);

    let ollama_url = byo
        .map(|b| b.ollama_url)
        .unwrap_or_else(|| "http://localhost:11434/v1".to_string());
    let ollama_reachable = extract_host_port(&ollama_url, 11434)
        .map(|hp| is_tcp_reachable(&hp, 200))
        .unwrap_or(false);

    let (status, reason) = if backend_running && has_api_keys {
        ("ONLINE", "Backend localhost:3000 & API keys ready")
    } else if backend_running {
        ("ONLINE", "Backend localhost:3000 running")
    } else if ollama_reachable {
        ("LOCAL", "Local Ollama reachable")
    } else if has_api_keys {
        ("API READY", "API keys saved in Keychain (backend localhost:3000 not running)")
    } else {
        ("OFFLINE", "Backend localhost:3000 not running")
    };

    ConnectivityStatus {
        status: status.to_string(),
        reason: reason.to_string(),
        backend_running,
        has_api_keys,
        ollama_reachable,
    }
}

trait PipeConnect {
    fn pipe_connect(&self, timeout_ms: u64) -> bool;
}
impl PipeConnect for SocketAddr {
    fn pipe_connect(&self, timeout_ms: u64) -> bool {
        TcpStream::connect_timeout(self, Duration::from_millis(timeout_ms)).is_ok()
    }
}

#[tauri::command]
pub fn pc_robot_minimize_to_tray(window: tauri::Window) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_minimize_to_avatar(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.hide();
    }
    if let Some(hud_win) = app.get_webview_window("floating-hud") {
        let _ = hud_win.hide();
    }
    if let Some(avatar_win) = app.get_webview_window("avatar") {
        let _ = avatar_win.unminimize();
        avatar_win.show().map_err(|e| e.to_string())?;
        let _ = avatar_win.set_always_on_top(true);
        return Ok(());
    }
    Err("Avatar overlay window not found".to_string())
}

#[tauri::command]
pub fn pc_robot_restore_main_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(avatar_win) = app.get_webview_window("avatar") {
        let _ = avatar_win.hide();
    }
    crate::show_main_window(&app);
    Ok(())
}

#[tauri::command]
pub fn pc_robot_show_avatar(app: tauri::AppHandle) -> Result<(), String> {
    if !AVATAR_ENABLED.load(Ordering::SeqCst) {
        return Ok(());
    }
    if let Some(avatar_win) = app.get_webview_window("avatar") {
        let _ = avatar_win.unminimize();
        avatar_win.show().map_err(|e| e.to_string())?;
        let _ = avatar_win.set_always_on_top(AVATAR_ALWAYS_ON_TOP.load(Ordering::SeqCst));
        return Ok(());
    }
    Err("Avatar overlay window not found".to_string())
}

#[tauri::command]
pub fn pc_robot_toggle_avatar(app: tauri::AppHandle) -> Result<bool, String> {
    if let Some(avatar_win) = app.get_webview_window("avatar") {
        let visible = avatar_win.is_visible().unwrap_or(false);
        if visible {
            avatar_win.hide().map_err(|e| e.to_string())?;
            return Ok(false);
        }
        let _ = avatar_win.unminimize();
        avatar_win.show().map_err(|e| e.to_string())?;
        let _ = avatar_win.set_always_on_top(AVATAR_ALWAYS_ON_TOP.load(Ordering::SeqCst));
        return Ok(true);
    }
    Err("Avatar overlay window not found".to_string())
}

#[tauri::command]
pub fn pc_robot_set_avatar_runtime_flags(
    enabled: bool,
    show_on_minimize: bool,
    always_on_top: bool,
) -> Result<(), String> {
    AVATAR_ENABLED.store(enabled, Ordering::SeqCst);
    AVATAR_SHOW_ON_MINIMIZE.store(show_on_minimize, Ordering::SeqCst);
    AVATAR_ALWAYS_ON_TOP.store(always_on_top, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn pc_robot_apply_avatar_window(
    app: tauri::AppHandle,
    visible: Option<bool>,
    always_on_top: Option<bool>,
    width: Option<f64>,
    height: Option<f64>,
    position_preset: Option<String>,
    reset_position: Option<bool>,
) -> Result<(), String> {
    let avatar_win = app
        .get_webview_window("avatar")
        .ok_or_else(|| "Avatar overlay window not found".to_string())?;

    if let Some(aot) = always_on_top {
        AVATAR_ALWAYS_ON_TOP.store(aot, Ordering::SeqCst);
        let _ = avatar_win.set_always_on_top(aot);
    }
    if let (Some(w), Some(h)) = (width, height) {
        let _ = avatar_win.set_size(tauri::LogicalSize::new(w.max(80.0), h.max(120.0)));
    }
    let preset = if reset_position.unwrap_or(false) {
        Some("bottom-right".to_string())
    } else {
        position_preset
    };
    if let Some(pos) = preset {
        if let Some(monitor) = avatar_win
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| avatar_win.primary_monitor().ok().flatten())
        {
            let scale = monitor.scale_factor();
            let mon_w = monitor.size().width as f64 / scale;
            let mon_h = monitor.size().height as f64 / scale;
            let win_w = width.unwrap_or(220.0);
            let win_h = height.unwrap_or(360.0);
            let margin = 24.0;
            let (x, y) = match pos.as_str() {
                "bottom-left" => (margin, (mon_h - win_h - 64.0).max(margin)),
                "top-right" => ((mon_w - win_w - margin).max(margin), margin + 16.0),
                "top-left" => (margin, margin + 16.0),
                _ => (
                    (mon_w - win_w - margin).max(margin),
                    (mon_h - win_h - 64.0).max(margin),
                ),
            };
            let _ = avatar_win.set_position(tauri::LogicalPosition::new(x, y));
        }
    }
    if let Some(v) = visible {
        if v {
            let _ = avatar_win.unminimize();
            let _ = avatar_win.show();
            let _ = avatar_win.set_always_on_top(AVATAR_ALWAYS_ON_TOP.load(Ordering::SeqCst));
        } else {
            let _ = avatar_win.hide();
        }
    }
    Ok(())
}

#[tauri::command]
pub fn pc_robot_emit_avatar_state(app: tauri::AppHandle, state: String) -> Result<(), String> {
    app.emit("pc-robot-avatar-state", state)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_kill_switch_status() -> bool {
    global_kill_switch().is_halted()
}

#[tauri::command]
pub fn pc_robot_trigger_kill_switch() {
    global_kill_switch().trigger();
}

#[tauri::command]
pub fn pc_robot_reset_kill_switch() {
    global_kill_switch().reset();
}

#[tauri::command]
pub fn pc_robot_takeover_status() -> TakeoverStatus {
    global_takeover().status()
}

#[tauri::command]
pub fn pc_robot_start_takeover(action_label: String, countdown_secs: Option<u64>) -> TakeoverStatus {
    global_takeover().start_countdown(&action_label, countdown_secs.unwrap_or(3))
}

#[tauri::command]
pub fn pc_robot_user_override(reason: Option<String>) -> TakeoverStatus {
    global_takeover().trigger_user_override(reason.as_deref().unwrap_or("User reclaimed control"))
}

#[tauri::command]
pub fn pc_robot_reset_takeover() -> TakeoverStatus {
    global_takeover().reset()
}

#[tauri::command]
pub fn pc_robot_browser_dom(max_elements: Option<usize>) -> Result<BrowserDomSnapshot, String> {
    capture_browser_dom(max_elements.unwrap_or(100)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pc_robot_list_skills() -> Vec<VoiceSkill> {
    SkillsStore::default_workspace_store().list()
}

#[tauri::command]
pub fn pc_robot_save_skill(
    name: String,
    description: Option<String>,
    trigger_phrases: Option<Vec<String>>,
    actions: Vec<ActionRequest>,
) -> Result<VoiceSkill, String> {
    SkillsStore::default_workspace_store().save_skill(
        &name,
        description.as_deref().unwrap_or(""),
        trigger_phrases.unwrap_or_default(),
        actions,
    )
}

#[tauri::command]
pub fn pc_robot_delete_skill(slug_or_name: String) -> Result<bool, String> {
    SkillsStore::default_workspace_store().delete_skill(&slug_or_name)
}

#[tauri::command]
pub fn pc_robot_skill_candidates() -> Result<Vec<SkillCandidate>, String> {
    let entries = AuditLogger::default_workspace_logger()
        .read_entries(200)
        .map_err(|e| e.to_string())?;
    Ok(SkillsStore::compile_candidates(&entries, 2))
}

#[tauri::command]
pub fn pc_robot_run_skill(slug_or_name: String) -> Result<Vec<ActionResult>, String> {
    let store = SkillsStore::default_workspace_store();
    let target = SkillsStore::slugify(&slug_or_name);
    let skill = store
        .list()
        .into_iter()
        .find(|s| s.slug == target || s.name.eq_ignore_ascii_case(slug_or_name.trim()))
        .ok_or_else(|| format!("Skill not found: {slug_or_name}"))?;
    let results = pc_robot_replay_workflow(skill.actions)?;
    store.increment_run_count(&skill.slug);
    Ok(results)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectChatResponse {
    pub reply: String,
    pub model: String,
    pub preferred_language: String,
}

fn detect_language_switch(prompt: &str) -> Option<&'static str> {
    let p = prompt.to_lowercase();
    if (p.contains("hindi") || p.contains("hindee"))
        && (p.contains("talk")
            || p.contains("speak")
            || p.contains("reply")
            || p.contains("baat")
            || p.contains("bol")
            || p.contains("in hindi")
            || p.contains("with me"))
        || prompt.contains("हिंदी में")
        || prompt.contains("हिन्दी में")
        || prompt.contains("तो तो विट में इन्दी")
        || prompt.contains("विट में इन्दी")
        || p.contains("hindi mein")
        || p.contains("hindi me baat")
    {
        return Some("hi");
    }
    if ((p.contains("gujarati") || p.contains("gujrati"))
        && (p.contains("talk")
            || p.contains("speak")
            || p.contains("reply")
            || p.contains("baat")
            || p.contains("in gujarati")))
        || prompt.contains("ગુજરાતી")
    {
        return Some("gu");
    }
    if p.contains("english")
        && (p.contains("talk") || p.contains("speak") || p.contains("reply") || p.contains("in english"))
    {
        return Some("en");
    }
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DirectTranscribeResponse {
    pub text: String,
    pub model: String,
}

fn resolve_groq_key() -> Option<String> {
    if let Ok(v) = std::env::var("GROQ_API_KEY") {
        if !v.trim().is_empty() {
            return Some(v.trim().to_string());
        }
    }
    #[cfg(windows)]
    {
        for user in ["groq_api_key"] {
            if let Ok(e) = keyring::Entry::new("ai-voice-assistant", user) {
                if let Ok(pw) = e.get_password() {
                    if !pw.trim().is_empty() {
                        return Some(pw.trim().to_string());
                    }
                }
            }
        }
    }
    for key_id in ["cloud_stt:groq", "post_process:groq", "assistant_tts:groq"] {
        if let Some(pw) = crate::secret_store::get(key_id) {
            if !pw.trim().is_empty() {
                return Some(pw.trim().to_string());
            }
        }
    }
    None
}

#[tauri::command]
pub async fn pc_robot_direct_chat(
    prompt: String,
    preferred_language: Option<String>,
    history: Option<Vec<DirectChatMessage>>,
) -> Result<DirectChatResponse, String> {
    let api_key = resolve_groq_key().ok_or_else(|| {
        "GROQ_API_KEY is not configured. Add your Groq API key in Models or Mini HUD -> Keys."
            .to_string()
    })?;

    let lang = detect_language_switch(&prompt)
        .map(|s| s.to_string())
        .unwrap_or_else(|| preferred_language.unwrap_or_else(|| "en".to_string()));
    let lang_name = match lang.as_str() {
        "hi" => "Hindi",
        "gu" => "Gujarati",
        _ => "English",
    };

    let mut messages = vec![serde_json::json!({
        "role": "system",
        "content": format!(
            "You are AetherOS, a multilingual personal assistant. Always reply in the language the user requests or speaks (Hindi, Gujarati, or English). Never refuse Hindi or Gujarati and never say 'I'm sorry, I can only respond in English'. LANGUAGE LOCK: Reply strictly in {lang_name} ({lang}). Never revert to English after executing tools. End completed tasks with one crisp confirmation sentence in {lang_name}."
        )
    })];
    if let Some(hist) = history {
        for m in hist.into_iter().rev().take(8).collect::<Vec<_>>().into_iter().rev() {
            messages.push(serde_json::json!({
                "role": if m.role == "assistant" { "assistant" } else { "user" },
                "content": m.content
            }));
        }
    }
    messages.push(serde_json::json!({ "role": "user", "content": prompt }));

    let client = reqwest::Client::new();
    let mut last_err = String::new();
    for model in ["openai/gpt-oss-120b", "llama-3.3-70b-versatile"] {
        let resp = client
            .post("https://api.groq.com/openai/v1/chat/completions")
            .bearer_auth(&api_key)
            .json(&serde_json::json!({
                "model": model,
                "messages": messages,
                "temperature": 0.6,
                "max_tokens": 512
            }))
            .send()
            .await;

        match resp {
            Ok(r) if r.status().is_success() => {
                let body: serde_json::Value = r.json().await.map_err(|e| e.to_string())?;
                if let Some(text) = body["choices"][0]["message"]["content"].as_str() {
                    return Ok(DirectChatResponse {
                        reply: text.trim().to_string(),
                        model: model.to_string(),
                        preferred_language: lang.clone(),
                    });
                }
            }
            Ok(r) => {
                let status = r.status();
                let txt = r.text().await.unwrap_or_default();
                last_err = format!("Groq ({model}) HTTP {status}: {txt}");
            }
            Err(e) => {
                last_err = format!("Groq ({model}) request error: {e}");
            }
        }
    }

    Err(last_err)
}

#[tauri::command]
pub async fn pc_robot_direct_transcribe(
    audio_base64: String,
    mime: Option<String>,
    language: Option<String>,
) -> Result<DirectTranscribeResponse, String> {
    use base64::Engine;
    let api_key = resolve_groq_key().ok_or_else(|| {
        "GROQ_API_KEY is not configured for Whisper transcription. Add your Groq key in Models -> Speech to Text."
            .to_string()
    })?;

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(audio_base64.trim())
        .map_err(|e| format!("Invalid audio base64: {e}"))?;

    let mime_str = mime.unwrap_or_else(|| "audio/webm".to_string());
    let ext = if mime_str.contains("wav") {
        "wav"
    } else if mime_str.contains("ogg") {
        "ogg"
    } else if mime_str.contains("mp4") || mime_str.contains("m4a") {
        "m4a"
    } else {
        "webm"
    };

    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name(format!("audio.{ext}"))
        .mime_str(&mime_str)
        .map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new()
        .text("model", "whisper-large-v3-turbo")
        .part("file", part);
    if let Some(lang) = language {
        if !lang.trim().is_empty() {
            form = form.text("language", lang);
        }
    }

    let client = reqwest::Client::new();
    let resp = client
        .post("https://api.groq.com/openai/v1/audio/transcriptions")
        .bearer_auth(&api_key)
        .multipart(form)
        .send()
        .await
        .map_err(|e| format!("Groq Whisper request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("Groq Whisper HTTP {status}: {txt}"));
    }

    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let text = body["text"].as_str().unwrap_or("").trim().to_string();
    Ok(DirectTranscribeResponse {
        text,
        model: "whisper-large-v3-turbo".to_string(),
    })
}
