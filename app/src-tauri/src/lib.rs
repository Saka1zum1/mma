//! Tauri command layer and URI scheme proxies for the MMA desktop app.
//!
//! This is the application entry point. It registers all IPC commands (via tauri-specta),
//! custom URI scheme handlers (svtile, gmaps, bmaps, ggapi, googl, mma-buf, mma-plugin), and Tauri plugins.
//! No business logic lives here -- commands delegate to `location_store`, `map_meta`, `import`, etc.

use crate::types::{AppError, AppResult};
use tauri::Manager;

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[cfg(debug_assertions)]
pub fn promote_serialize_bindings(path: &std::path::Path) {
    let src = std::fs::read_to_string(path).expect("read bindings");
    let mut out = String::with_capacity(src.len());
    for line in src.lines() {
        // Drop union alias lines: `export type Foo = Foo_Serialize | Foo_Deserialize;`
        if line.starts_with("export type ")
            && line.contains("_Serialize | ")
            && line.contains("_Deserialize;")
        {
            continue;
        }
        let line = line.replace("_Serialize", "");
        // Specta's deserialize path rewrites optional maps with an identity transform:
        // `providers:({...x.providers,apple:x.providers.apple==null?x.providers.apple:x.providers.apple,...})`
        // and `virtualTags:Object.fromEntries(Object.entries(x.virtualTags).map(...))`.
        // Both are no-ops, and both crash `tsc` when the map is omitted (`undefined`
        // is not a valid `Object.entries` argument, and `.apple` is not valid on it).
        let line = collapse_identity_maps(&line);
        out.push_str(&line);
        out.push('\n');
    }
    std::fs::write(path, out.as_bytes()).expect("write bindings");
}

/// Drop Specta's identity rewrites of optional maps. `expr` is the property path
/// (`settings.providers`, `patch.settings.virtualTags`, …).
fn collapse_identity_maps(line: &str) -> String {
    let line = collapse_identity_providers(line);
    collapse_identity_virtual_tags(&line)
}

fn collapse_identity_providers(line: &str) -> String {
    const MARKER: &str = "providers:({...";
    let mut out = String::new();
    let mut rest = line;
    while let Some(start) = rest.find(MARKER) {
        let expr_at = start + MARKER.len();
        let Some(rel) = rest[expr_at..].find(",apple:") else {
            out.push_str(&rest[..expr_at]);
            rest = &rest[expr_at..];
            continue;
        };
        let expr = &rest[expr_at..expr_at + rel];
        let expected = format!(
            ",apple:{expr}.apple==null?{expr}.apple:{expr}.apple,baidu:{expr}.baidu==null?{expr}.baidu:{expr}.baidu,tencent:{expr}.tencent==null?{expr}.tencent:{expr}.tencent,yandex:{expr}.yandex==null?{expr}.yandex:{expr}.yandex}})"
        );
        let tail = expr_at + rel;
        if rest[tail..].starts_with(&expected) {
            out.push_str(&rest[..start]);
            out.push_str("providers:");
            out.push_str(expr);
            rest = &rest[tail + expected.len()..];
        } else {
            out.push_str(&rest[..expr_at]);
            rest = &rest[expr_at..];
        }
    }
    out.push_str(rest);
    out
}

fn collapse_identity_virtual_tags(line: &str) -> String {
    const MARKER: &str = "virtualTags:Object.fromEntries(Object.entries(";
    const SUFFIX: &str = ").map(([k,v])=>[k,({...v,order:v.order==null?v.order:v.order})]))";
    let mut out = String::new();
    let mut rest = line;
    while let Some(start) = rest.find(MARKER) {
        let expr_at = start + MARKER.len();
        let Some(rel) = rest[expr_at..].find(SUFFIX) else {
            out.push_str(&rest[..expr_at]);
            rest = &rest[expr_at..];
            continue;
        };
        let expr = &rest[expr_at..expr_at + rel];
        if expr.contains(')') {
            out.push_str(&rest[..expr_at]);
            rest = &rest[expr_at..];
            continue;
        }
        out.push_str(&rest[..start]);
        out.push_str("virtualTags:");
        out.push_str(expr);
        rest = &rest[expr_at + rel + SUFFIX.len()..];
    }
    out.push_str(rest);
    out
}

mod arrow_bridge;
mod arrow_migrate;
mod selections;
mod spatial;
#[cfg(all(debug_assertions, windows))]
mod stall_reporter;
#[macro_use]
mod storage;
mod types;
mod update;
mod util;
#[macro_use]
mod location_store;
mod borders;
mod export;
mod field_expr;
mod gdoc;
mod geo_cmd;
mod geocoder;
mod geoguessr;
mod import;
mod learnable_meta;
mod map_meta;
mod maps_url;
mod plugins;
mod presence;
mod procedure;
mod remote_api;
mod remote_mapping;
mod review;
mod saved_selections;
mod seen;
mod sidecar;
mod sv_net;
mod sync;
mod sync_diff;
mod sync_engine;
mod sync_geoguessr;
mod sync_keying;
mod sync_log;
mod sync_map_making;
#[cfg(test)]
mod test_util;
mod vcs;
mod vcs_delta;

#[cfg(feature = "bench")]
pub use location_store::bench as bench_api;

#[cfg(feature = "web-serve")]
pub mod serve;

/// App handle, captured once in `setup()`. Private: the only capability exposed is
/// event emission via [`emit_event`], so commands don't carry an `AppHandle`
/// parameter just to emit.
static APP_HANDLE: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

/// The app handle, available once `setup()` has run.
pub(crate) fn app_handle() -> Option<&'static tauri::AppHandle> {
    APP_HANDLE.get()
}

/// Emit a typed specta event. The event name comes from the `Event` derive.
pub(crate) fn emit_typed<E: tauri_specta::Event + serde::Serialize + Clone>(payload: E) {
    emit_event(E::NAME, payload);
}

/// Emit an app-wide event to all windows. No-op before setup completes.
pub(crate) fn emit_event(event: &str, payload: impl serde::Serialize + Clone) {
    use tauri::Emitter;
    // Browser tabs aren't app webviews, so app.emit can't reach them — bridge the
    // event to the web-serve SSE channel (no-op when no browser is connected).
    #[cfg(feature = "web-serve")]
    if let Ok(value) = serde_json::to_value(&payload) {
        tauri_plugin_webserve::forward_event(event, value);
    }
    if let Some(app) = APP_HANDLE.get() {
        let _ = app.emit(event, payload);
    }
}

/// Write arbitrary text content to a named temp file (`mma_{name}`). Returns the path.
/// Used by JS to pass large payloads via file instead of IPC serialization.
#[tauri::command]
#[specta::specta]
fn write_temp_file(name: String, content: String) -> AppResult<String> {
    let path = std::env::temp_dir().join(format!("mma_{name}"));
    std::fs::write(&path, &content)?;
    Ok(path.to_string_lossy().to_string())
}

/// Read a file from disk as UTF-8 text. Used by JS to read temp files and plugin sources.
#[tauri::command]
#[specta::specta]
fn read_file(path: String) -> AppResult<String> {
    std::fs::read_to_string(&path).map_err(AppError::from)
}

/// Return the platform-specific app data directory path (e.g., `%LOCALAPPDATA%/app.map-making.local`).
#[tauri::command]
#[specta::specta]
fn get_app_data_dir() -> AppResult<String> {
    storage::app_data_dir().map(|p| p.to_string_lossy().into_owned())
}

/// The active and default data-folder paths, plus whether a custom override is in effect.
#[derive(serde::Serialize, specta::Type)]
struct DataLocation {
    /// Folder currently in use this session (default or override).
    path: String,
    /// OS default, ignoring any override -- used for the "reset" affordance.
    default_path: String,
    /// True when `path` differs from the OS default.
    is_custom: bool,
}

/// Report where map data is currently stored.
#[tauri::command]
#[specta::specta]
fn get_data_location() -> AppResult<DataLocation> {
    let path = storage::app_data_dir()?;
    let default_path = storage::default_data_dir()?;
    Ok(DataLocation {
        is_custom: path != default_path,
        path: path.to_string_lossy().into_owned(),
        default_path: default_path.to_string_lossy().into_owned(),
    })
}

/// Set (`Some`) or clear (`None`) the data-folder override. Takes effect after relaunch.
/// Does not move existing data -- the caller warns the user.
#[tauri::command]
#[specta::specta]
fn set_data_location(path: Option<String>) -> AppResult<()> {
    storage::set_data_location(path.as_deref().map(std::path::Path::new))
}

/// Hand a path to the OS shell (file explorer / default handler).
fn os_open(path: &std::path::Path) -> AppResult<()> {
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "linux")]
    let program = "xdg-open";
    std::process::Command::new(program).arg(path).spawn()?;
    Ok(())
}

/// Open the app data directory in the OS file explorer.
#[tauri::command]
#[specta::specta]
fn open_data_folder() -> AppResult<()> {
    os_open(&storage::app_data_dir()?)
}

/// Open the current log file in the OS default handler.
#[tauri::command]
#[specta::specta]
fn open_log_file(app: tauri::AppHandle) -> AppResult<()> {
    os_open(&app.path().app_log_dir()?.join("mma.log"))
}

/// A plugin's declared sidecar binary (downloaded from GitHub Releases on install).
#[derive(serde::Serialize, Clone, specta::Type)]
struct PluginSidecar {
    name: String,
    version: String,
    /// Expected SHA-256 hex digest of the platform-specific zip archive.
    #[serde(skip_serializing_if = "Option::is_none")]
    sha256: Option<String>,
}

/// Manifest form of a sidecar: the digest is keyed per platform (`sha256-{platform_tag}`).
#[derive(serde::Deserialize)]
struct RawSidecar {
    name: String,
    version: String,
    #[serde(flatten)]
    digests: std::collections::HashMap<String, serde_json::Value>,
}

impl<'de> serde::Deserialize<'de> for PluginSidecar {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let raw = RawSidecar::deserialize(d)?;
        let sha256 = sidecar::platform_tag().ok().and_then(|p| {
            raw.digests
                .get(&format!("sha256-{p}"))?
                .as_str()
                .map(str::to_string)
        });
        Ok(PluginSidecar {
            name: raw.name,
            version: raw.version,
            sha256,
        })
    }
}

/// Metadata for a user-installed plugin, read from `plugins/{id}/manifest.json`.
#[derive(serde::Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase", default)]
struct PluginManifest {
    id: String,
    name: String,
    description: String,
    icon: String,
    main: String,
    version: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    experimental: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    coming_soon: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    min_app_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    sidecar: Option<PluginSidecar>,
}

impl Default for PluginManifest {
    fn default() -> Self {
        PluginManifest {
            id: String::new(),
            name: String::new(),
            description: String::new(),
            icon: String::new(),
            main: "index.js".to_string(),
            version: String::new(),
            experimental: false,
            coming_soon: false,
            min_app_version: None,
            sidecar: None,
        }
    }
}

/// Plugin ids, sidecar names, and sidecar commands all end up in paths, argv, or URL
/// paths, so they share one conservative charset.
fn validate_ident(kind: &str, value: &str) -> AppResult<()> {
    if value.is_empty()
        || !value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError(format!("Invalid {kind}: {value}")));
    }
    Ok(())
}

fn validate_sidecar_name(name: &str) -> AppResult<()> {
    validate_ident("sidecar name", name)
}

pub(crate) fn validate_sidecar_command(command: &str) -> AppResult<()> {
    validate_ident("sidecar command", command)
}

/// First caller per app run wins the silent update pass. Every webview boots the
/// plugin loader, so without this a restored editor window plus the map list run
/// two full passes -- double registry fetches, double downloads, and interleaved
/// install progress for the same plugin.
#[tauri::command]
#[specta::specta]
fn claim_plugin_update_pass() -> bool {
    static CLAIMED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    !CLAIMED.swap(true, std::sync::atomic::Ordering::SeqCst)
}

/// Scan the `plugins/` directory under app data and return manifests for all installed plugins.
#[tauri::command]
#[specta::specta]
fn list_user_plugins() -> Vec<PluginManifest> {
    let dir = match storage::app_data_dir() {
        Ok(d) => d.join("plugins"),
        Err(_) => return vec![],
    };
    let entries = match std::fs::read_dir(&dir) {
        Ok(e) => e,
        Err(_) => return vec![],
    };
    let mut plugins = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("manifest.json");
        if let Ok(content) = std::fs::read_to_string(&manifest_path) {
            match serde_json::from_str::<PluginManifest>(&content) {
                Ok(mut manifest) => {
                    let folder_name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("unknown");
                    if manifest.id.is_empty() {
                        manifest.id = folder_name.to_string();
                    }
                    if manifest.name.is_empty() {
                        manifest.name = folder_name.to_string();
                    }
                    plugins.push(manifest);
                }
                Err(e) => log::warn!("Invalid manifest {}: {e}", manifest_path.display()),
            }
        }
    }
    plugins
}

/// Base URL for the plugin marketplace repository on GitHub.
const PLUGIN_REPO_BASE: &str = "https://raw.githubusercontent.com/Saka1zum1/mma/master/plugins";

/// This checkout's `plugins/` directory. Only used by debug builds so a plugin
/// that is not on master yet can still be installed from `cargo tauri dev`.
#[cfg(debug_assertions)]
fn workspace_plugin_dir(id: &str) -> Option<std::path::PathBuf> {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../plugins")
        .join(id);
    dir.join("manifest.json").is_file().then_some(dir)
}

#[cfg(debug_assertions)]
fn install_plugin_from_workspace(id: &str, dir: &std::path::Path) -> AppResult<PluginManifest> {
    let dest = storage::app_data_dir()?.join("plugins").join(id);
    std::fs::create_dir_all(&dest)?;
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let is_js = name.ends_with(".js");
        if name != "manifest.json" && !is_js {
            continue;
        }
        std::fs::copy(entry.path(), dest.join(name))?;
    }
    let bytes = std::fs::read(dest.join("manifest.json"))?;
    let mut manifest: PluginManifest =
        serde_json::from_slice(&bytes).map_err(|e| format!("Invalid manifest JSON: {e}"))?;
    if manifest.name.is_empty() {
        manifest.name = id.to_string();
    }
    manifest.id = id.to_string();
    log::info!("[plugin] installed {id} from {}", dir.display());
    Ok(manifest)
}

pub(crate) fn validate_plugin_id(id: &str) -> AppResult<()> {
    validate_ident("plugin id", id)
}

/// Download a plugin from the GitHub plugin repository and install it to the local plugins directory.
/// Fetches `manifest.json` and the main JS file specified in the manifest.
#[tauri::command]
#[specta::specta]
fn install_plugin(id: String) -> AppResult<PluginManifest> {
    validate_plugin_id(&id)?;
    #[cfg(debug_assertions)]
    if let Some(dir) = workspace_plugin_dir(&id) {
        return install_plugin_from_workspace(&id, &dir);
    }
    let dir = storage::app_data_dir()?.join("plugins").join(&id);
    std::fs::create_dir_all(&dir)?;

    let manifest_url = format!("{PLUGIN_REPO_BASE}/{id}/manifest.json");
    let manifest_bytes = proxy_client()
        .get(&manifest_url)
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Failed to fetch manifest: {e}"))?
        .bytes()?;
    std::fs::write(dir.join("manifest.json"), &manifest_bytes)?;

    let mut manifest: PluginManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("Invalid manifest JSON: {e}"))?;
    let main = manifest.main.clone();
    if main.contains("..") || main.contains('/') || main.contains('\\') {
        return Err(AppError(format!("Invalid main field in manifest: {main}")));
    }

    let main_url = format!("{PLUGIN_REPO_BASE}/{id}/{main}");
    let main_bytes = proxy_client()
        .get(&main_url)
        .send()
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("Failed to fetch {main}: {e}"))?
        .bytes()?;
    std::fs::write(dir.join(&main), &main_bytes)?;

    if manifest.name.is_empty() {
        manifest.name = id.clone();
    }
    manifest.id = id;
    Ok(manifest)
}

/// Remove a plugin by deleting its directory from the local plugins folder.
#[tauri::command]
#[specta::specta]
fn uninstall_plugin(id: String) -> AppResult<()> {
    validate_plugin_id(&id)?;
    let dir = storage::app_data_dir()?.join("plugins").join(&id);
    // A live sidecar holds the directory open on Windows, so delete under the
    // plugin's process lock with everything stopped.
    sidecar::with_plugin_stopped(&id, || {
        if dir.exists() {
            std::fs::remove_dir_all(&dir)?;
        }
        Ok(())
    })?;
    Ok(())
}

// ---------------------------------------------------------------------------
// HTTP clients
// ---------------------------------------------------------------------------

fn build_http_client(follow_redirects: bool) -> reqwest::blocking::Client {
    let redirect = if follow_redirects {
        reqwest::redirect::Policy::default()
    } else {
        reqwest::redirect::Policy::none()
    };
    reqwest::blocking::Client::builder()
        .use_rustls_tls()
        .redirect(redirect)
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .expect("failed to build http client")
}

/// Follows redirects (svtile tiles, gmaps RPC, gdoc).
pub(crate) fn proxy_client() -> &'static reqwest::blocking::Client {
    static C: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    C.get_or_init(|| build_http_client(true))
}

/// Sync transfers move whole maps, far past the proxy client's 15s total cap, so this client
/// bounds the CONNECT, not the transfer.
pub(crate) fn sync_client() -> &'static reqwest::blocking::Client {
    static C: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    C.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .use_rustls_tls()
            .connect_timeout(std::time::Duration::from_secs(20))
            .timeout(std::time::Duration::from_secs(300))
            .build()
            .expect("failed to build sync http client")
    })
}

/// Does NOT follow redirects, so the `Location` header is readable (googl).
fn resolve_client() -> &'static reqwest::blocking::Client {
    static C: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    C.get_or_init(|| build_http_client(false))
}

/// Response builder pre-seeded with the CORS header every scheme handler sends.
fn cors() -> tauri::http::response::Builder {
    tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*")
}

/// CORS response with a status and body, no content type.
fn cors_resp(status: u16, body: Vec<u8>) -> tauri::http::Response<Vec<u8>> {
    cors().status(status).body(body).unwrap()
}

/// Run a blocking scheme-handler body off the webview thread.
fn respond_async(
    responder: tauri::UriSchemeResponder,
    f: impl FnOnce() -> tauri::http::Response<Vec<u8>> + Send + 'static,
) {
    tauri::async_runtime::spawn_blocking(move || responder.respond(f()));
}

#[cfg(not(feature = "e2e"))]
fn focus_existing(app: &tauri::AppHandle) {
    use tauri::Manager;
    let Some(window) = app
        .webview_windows()
        .into_values()
        .next()
        .map(|w| w.as_ref().window())
    else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

/// Build a 502 error response with CORS headers for failed proxy requests.
pub(crate) fn proxy_error(msg: String) -> tauri::http::Response<Vec<u8>> {
    cors_resp(502, msg.into_bytes())
}

/// Relays an upstream response body + content-type back to the webview with CORS.
pub(crate) fn relay(
    resp: reqwest::blocking::Response,
    default_ct: &str,
) -> tauri::http::Response<Vec<u8>> {
    let status = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or(default_ct)
        .to_string();
    match resp.bytes() {
        Ok(body) => cors()
            .status(status)
            .header("Content-Type", content_type)
            .body(body.to_vec())
            .unwrap(),
        Err(e) => proxy_error(format!("read error: {e}")),
    }
}

/// mma-buf POST: write an uploaded file into its session dir. The target must
/// sit directly inside a valid `mma_upload_*` session dir (see
/// [`export::upload_session_dir`]) -- anything else is rejected.
pub(crate) fn write_upload(path: &str, body: &[u8]) -> tauri::http::Response<Vec<u8>> {
    let target = std::path::Path::new(path);
    let session_ok = target
        .parent()
        .and_then(|p| p.to_str())
        .is_some_and(|p| crate::export::upload_session_dir(p).is_ok());
    if !session_ok {
        return cors_resp(403, b"upload outside session dir".to_vec());
    }
    match std::fs::write(target, body) {
        Ok(()) => cors_resp(200, vec![]),
        Err(e) => cors_resp(500, format!("upload write failed: {e}").into_bytes()),
    }
}

/// A tile or coverage GET lost in transit (timeout, reset) is sent again. The sleep
/// is short: this runs on a blocking scheme thread, and the webview cancels by
/// dropping the image rather than by an abort flag we can poll.
fn send_idempotent(
    build: impl Fn() -> reqwest::blocking::RequestBuilder,
) -> Result<reqwest::blocking::Response, reqwest::Error> {
    let mut delay = std::time::Duration::from_millis(50);
    let mut last = None;
    for attempt in 0..3 {
        match build().send() {
            Ok(resp) => return Ok(resp),
            Err(e) if (e.is_timeout() || e.is_connect() || e.is_request()) && attempt + 1 < 3 => {
                std::thread::sleep(delay);
                delay = delay.saturating_mul(2);
                last = Some(e);
            }
            Err(e) => return Err(e),
        }
    }
    Err(last.expect("the retry loop records the last transport error"))
}

fn gmaps_read(method: &reqwest::Method, url: &str) -> bool {
    *method == reqwest::Method::GET
        || url.contains("MapsJsInternalService/GetMetadata")
        || url.contains("MapsJsInternalService/SingleImageSearch")
        || url.contains("/maps/photometa/")
}

/// svtile: StreetView photosphere tiles via lh3.ggpht.com.
/// Paths under `gps-csg/` are unofficial tiles and must hit the ggpht root
/// (not `/jsapi2/a/b/c/…`), otherwise Google returns 400.
pub(crate) fn fetch_svtile(url: &str) -> tauri::http::Response<Vec<u8>> {
    match send_idempotent(|| proxy_client().get(url)) {
        Ok(resp) => {
            let mut out = relay(resp, "image/jpeg");
            if let Ok(v) = "private, max-age=86400".parse() {
                out.headers_mut()
                    .insert(tauri::http::header::CACHE_CONTROL, v);
            }
            out
        }
        Err(e) => proxy_error(format!("svtile fetch error: {e}")),
    }
}

/// gmaps: forward a request (POST batchexecute etc.) to www.google.com.
pub(crate) fn proxy_gmaps(
    method: reqwest::Method,
    url: &str,
    content_type: String,
    user_agent: String,
    body: Vec<u8>,
) -> tauri::http::Response<Vec<u8>> {
    let send = if gmaps_read(&method, url) {
        send_idempotent(|| {
            proxy_client()
                .request(method.clone(), url)
                .header(reqwest::header::CONTENT_TYPE, content_type.clone())
                .header(reqwest::header::USER_AGENT, user_agent.clone())
                .body(body.clone())
        })
    } else {
        proxy_client()
            .request(method, url)
            .header(reqwest::header::CONTENT_TYPE, content_type)
            .header(reqwest::header::USER_AGENT, user_agent)
            .body(body)
            .send()
    };
    match send {
        Ok(resp) => relay(resp, "text/plain"),
        Err(e) => proxy_error(format!("gmaps fetch error: {e}")),
    }
}

/// bmaps: forward a request to j.map.baidu.com (Baidu share short-link API).
pub(crate) fn proxy_bmaps(url: &str) -> tauri::http::Response<Vec<u8>> {
    match send_idempotent(|| proxy_client().get(url)) {
        Ok(resp) => relay(resp, "application/json"),
        Err(e) => proxy_error(format!("bmaps fetch error: {e}")),
    }
}

/// Expand a `j.map.baidu.com/...` short link by reading its redirect `Location`
/// header; returns the target URL as a JSON string (same shape as `googl`).
pub(crate) fn resolve_bmapslink(path: &str) -> tauri::http::Response<Vec<u8>> {
    let path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };
    let url = format!("https://j.map.baidu.com{path}");
    match resolve_client().get(&url).send() {
        Ok(resp) => match resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
        {
            Some(location) => tauri::http::Response::builder()
                .status(200)
                .header("Content-Type", "application/json")
                .header("Access-Control-Allow-Origin", "*")
                .body(
                    serde_json::to_string(location)
                        .unwrap_or_default()
                        .into_bytes(),
                )
                .unwrap(),
            None => tauri::http::Response::builder()
                .status(404)
                .header("Access-Control-Allow-Origin", "*")
                .body(Vec::new())
                .unwrap(),
        },
        Err(e) => proxy_error(format!("bmaps resolve error: {e}")),
    }
}

/// The redirect target of a goo.gl / maps.app.goo.gl short link, if the
/// resolver can read a `Location` header.
pub(crate) fn short_link_target(id: &str, mapsapp: bool) -> Result<Option<String>, String> {
    let url = if mapsapp {
        format!("https://maps.app.goo.gl/{id}")
    } else {
        format!("https://goo.gl/maps/{id}")
    };
    match resolve_client().get(&url).send() {
        Ok(resp) => Ok(resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)),
        Err(e) => Err(format!("googl fetch error: {e}")),
    }
}

/// googl: resolve a goo.gl / maps.app.goo.gl short link by reading its redirect
/// `Location` header; returns the target URL as a JSON string.
pub(crate) fn resolve_googl(id: &str, mapsapp: bool) -> tauri::http::Response<Vec<u8>> {
    match short_link_target(id, mapsapp) {
        Ok(Some(location)) => cors()
            .status(200)
            .header("Content-Type", "application/json")
            .body(
                serde_json::to_string(&location)
                    .unwrap_or_default()
                    .into_bytes(),
            )
            .unwrap(),
        Ok(None) => cors_resp(404, Vec::new()),
        Err(e) => proxy_error(e),
    }
}

/// Application entry point. Configures panic logging, URI scheme protocols, Tauri plugins,
/// the IPC command handler (with specta binding generation in debug builds), and window setup.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
static START_INSTANT: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
static STARTUP_MS: std::sync::OnceLock<u32> = std::sync::OnceLock::new();

#[tauri::command]
#[specta::specta]
fn app_ready() -> u32 {
    *STARTUP_MS.get_or_init(|| {
        let ms = START_INSTANT
            .get()
            .map(|t| t.elapsed().as_millis() as u32)
            .unwrap_or(0);
        log::info!("[startup] app ready in {ms}ms");
        ms
    })
}

/// Reveal with the native open animation: a true first show() (DWM plays its pop-in),
/// then maximize back-to-back while the shell is still blank. The show must come first:
/// maximize on a hidden window reveals it without setting tao's visible flag, and the
/// window gets re-hidden a frame later.
#[tauri::command]
#[specta::specta]
#[allow(clippy::needless_pass_by_value)]
fn reveal_window(window: tauri::WebviewWindow, maximized: bool) {
    let _ = window.show();
    if maximized {
        let _ = window.maximize();
    }
    let _ = window.set_focus();
}

/// Single source of truth for the IPC command surface. Used by both the desktop
/// app (`run`) and the web sidecar (`serve`), so adding a command here wires it
/// for both transports automatically — no second list.
pub fn specta_builder() -> tauri_specta::Builder<tauri::Wry> {
    tauri_specta::Builder::<tauri::Wry>::new()
        .dangerously_cast_bigints_to_number()
        .error_handling(tauri_specta::ErrorHandlingMode::Throw)
        .semantic_types(
            specta_typescript::semantic::Configuration::default().enable_lossless_floats(),
        )
        // Exported for TS but not carried by any command signature.
        .typ::<map_meta::CameraType>()
        .constant("KNOWN_FIELDS", map_meta::KNOWN_FIELDS)
        .constant("BUILTIN_FIELDS", selections::BUILTIN_FIELDS)
        .constant("PROJECTIONS", selections::PROJECTIONS)
        .constant(
            "DEFAULT_DUPLICATE_SCORE",
            selections::DEFAULT_DUPLICATE_SCORE,
        )
        .commands(tauri_specta::collect_commands![
            write_temp_file,
            read_file,
            // --- Utility ---
            app_ready,
            reveal_window,
            get_app_data_dir,
            get_data_location,
            set_data_location,
            open_data_folder,
            open_log_file,
            claim_plugin_update_pass,
            list_user_plugins,
            install_plugin,
            uninstall_plugin,
            sidecar::sidecar_install,
            sidecar::sidecar_installed_version,
            sidecar::sidecar_request,
            sidecar::sidecar_stop,
            sidecar::sidecar_stop_all,
            sidecar::sidecar_cancel,
            borders::check_border_file,
            borders::download_border_file,
            borders::border_lookup,
            borders::border_classify,
            geocoder::reverse_geocode,
            presence::discord_presence_set,
            presence::discord_presence_clear,
            remote_api::remote_api_start,
            remote_api::remote_api_stop,
            remote_api::remote_api_respond,
            // --- Map lifecycle ---
            location_store::store_open_map,
            location_store::store_close_map,
            location_store::store_save_dirty,
            location_store::store_copy_locations_to_map,
            location_store::store_add_locations_to_map,
            location_store::store_get_summary,
            // --- Map metadata ---
            map_meta::store_list_maps,
            map_meta::store_get_map,
            map_meta::store_create_map,
            map_meta::store_duplicate_map,
            map_meta::store_get_map_defaults,
            map_meta::store_set_map_defaults,
            map_meta::store_delete_map,
            map_meta::store_update_map_meta,
            map_meta::store_touch_map_opened,
            map_meta::store_rename_folder,
            map_meta::store_delete_folder,
            map_meta::store_db_table_info,
            // --- Location CRUD ---
            location_store::store_add_locations,
            location_store::store_remove_locations,
            location_store::store_update_locations,
            location_store::store_set_active,
            location_store::store_set_marker_color,
            location_store::store_resolve,
            location_store::store_count,
            location_store::store_sample,
            location_store::store_spaced,
            location_store::store_group_by,
            location_store::store_count_by,
            location_store::store_values,
            location_store::store_coverage,
            location_store::store_bounds,
            location_store::store_collect,
            location_store::store_columns,
            location_store::store_apply_field_op,
            field_expr::field_expr_error,
            procedure::engine::procedure_run,
            procedure::engine::procedure_cancel,
            procedure::engine::procedure_query,
            procedure::engine::procedure_query_cancel,
            procedure::engine::procedure_activity,
            location_store::store_country_distribution,
            location_store::store_find_nearby,
            location_store::store_rank_duplicates,
            location_store::store_merge_locations,
            location_store::store_group_by_expr,
            location_store::store_find_nearest,
            location_store::store_near_any,
            geo_cmd::honeycomb_points,
            geo_cmd::polygon_random_points,
            geo_cmd::polygon_poisson_points,
            geo_cmd::polygon_contains_points,
            geo_cmd::polygon_bounds,
            geo_cmd::polygon_untangle,
            sv_net::photometa_pano_ids,
            sv_net::baidu_traverse_chunk,
            sv_net::google_batch_metadata,
            sv_net::coverage_tile_alpha,
            learnable_meta::learnable_meta_clue,
            // --- Tag CRUD ---
            location_store::store_create_tags,
            location_store::store_update_tags,
            location_store::store_delete_tags,
            location_store::store_reorder_tags,
            // --- Undo / redo ---
            location_store::store_undo,
            location_store::store_redo,
            location_store::store_reset_undo,
            location_store::store_commit_diff,
            // --- Selections ---
            location_store::store_sync_selections,
            location_store::store_duplicate_groups,
            location_store::store_merge_duplicates,
            location_store::store_prune_duplicates,
            // --- Render ---
            location_store::store_fill_render_file,
            location_store::store_resolve_pick,
            // --- Import / export ---
            import::bulk_import_preview,
            import::bulk_import_confirm,
            import::bulk_import_cancel,
            import::store_import_preview,
            import::store_import_paste_preview,
            import::store_import_staged_location,
            import::store_import_file,
            maps_url::parse_maps_url,
            export::store_export_json,
            export::store_export_csv,
            export::store_export_geojson,
            export::store_save_export_file,
            export::store_export_bulk_zip,
            export::store_upload_begin,
            export::store_upload_finish,
            export::store_upload_abort,
            // --- Version control ---
            map_meta::store_db_clear_table,
            map_meta::store_db_stats,
            seen::store_seen_write,
            seen::store_seen_list,
            seen::store_seen_count,
            seen::store_seen_countries,
            seen::store_seen_maps,
            seen::store_seen_clear,
            review::store_review_create,
            review::store_review_get,
            review::store_review_list,
            review::store_review_update,
            review::store_review_delete,
            saved_selections::store_list_saved_selections,
            saved_selections::store_get_saved_selections,
            saved_selections::store_save_selection,
            saved_selections::store_delete_saved_selection,
            saved_selections::legacy::store_import_legacy_saved_selections,
            remote_mapping::remote_mapping_get,
            remote_mapping::remote_mapping_upsert,
            remote_mapping::remote_mapping_delete,
            remote_mapping::remote_mapping_clear,
            sync_engine::sync_reconcile,
            geoguessr::geoguessr_login,
            geoguessr::geoguessr_me,
            geoguessr::geoguessr_logout,
            geoguessr::geoguessr_has_session,
            sync_map_making::map_making_has_key,
            sync_map_making::map_making_set_key,
            sync_map_making::map_making_clear_key,
            sync_map_making::map_making_get_user,
            sync_map_making::map_making_list_maps,
            sync_map_making::map_making_create_map,
            sync_log::sync_log_append,
            sync_log::sync_log_list,
            vcs::store_commit,
            vcs::store_list_commits,
            vcs::store_checkout_commit,
            vcs::store_get_commit_delta,
            vcs::store_collapse_history,
            // --- Plugins (vali) ---
            plugins::vali_generate,
            plugins::vali_download,
            plugins::vali_download_stale,
            plugins::vali_cancel,
            plugins::vali_subdivisions,
            plugins::vali_data_status,
            plugins::vali_countries,
            update::update_check,
            update::update_install,
        ])
        .events(tauri_specta::collect_events![
            sidecar::SidecarProgress,
            sidecar::SidecarLine,
            sidecar::SidecarLog,
            sidecar::SidecarDone,
            import::ImportProgress,
            export::ExportProgress,
            location_store::ExternalMutation,
            types::StoreWarning,
            plugins::ValiProgress,
            procedure::engine::ProcedureProgress,
            procedure::engine::ProcedureResult,
            update::UpdateProgress,
        ])
}

pub fn run() {
    let _ = START_INSTANT.set(std::time::Instant::now());
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("[PANIC] {info}");
        default_hook(info);
    }));
    let builder = tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("mma-buf", |_ctx, req, responder| {
            let raw = percent_encoding::percent_decode_str(req.uri().path())
                .decode_utf8_lossy()
                .into_owned();
            // Uploads POST binary bodies (image/jpeg), which makes the browser
            // preflight the cross-origin request first.
            if req.method() == tauri::http::Method::OPTIONS {
                responder.respond(
                    cors()
                        .status(204)
                        .header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
                        .header("Access-Control-Allow-Headers", "*")
                        .body(Vec::new())
                        .unwrap(),
                );
                return;
            }
            let post_body = (req.method() == tauri::http::Method::POST).then(|| req.body().clone());
            respond_async(responder, move || {
                let _t = std::time::Instant::now();
                let trimmed = raw.trim_start_matches('/');
                let clean = if trimmed.starts_with(|c: char| c.is_ascii_alphabetic())
                    && trimmed.as_bytes().get(1) == Some(&b':')
                {
                    trimmed
                } else {
                    &raw
                };
                if let Some(body) = post_body {
                    return write_upload(clean, &body);
                }
                match std::fs::read(clean) {
                    Ok(data) => {
                        log::debug!(
                            "[mma-buf] read {} bytes in {:.1}ms",
                            data.len(),
                            _t.elapsed().as_secs_f64() * 1000.0
                        );
                        cors()
                            .header("Content-Type", "application/octet-stream")
                            .body(data)
                            .unwrap()
                    }
                    Err(e) => cors_resp(404, format!("file not found: {clean} — {e}").into_bytes()),
                }
            });
        })
        .register_uri_scheme_protocol("mma-plugin", |_ctx, req| {
            let plugins_dir = storage::app_data_dir().unwrap_or_default().join("plugins");
            let path = percent_encoding::percent_decode_str(req.uri().path()).decode_utf8_lossy();
            let resolved = plugins_dir.join(path.trim_start_matches('/'));
            let canonical = resolved.canonicalize().unwrap_or_default();
            if !canonical.starts_with(&plugins_dir) {
                return tauri::http::Response::builder()
                    .status(403)
                    .body(vec![])
                    .unwrap();
            }
            match std::fs::read(&canonical) {
                Ok(data) => {
                    let mime = if canonical
                        .extension()
                        .is_some_and(|e| e == "js" || e == "mjs")
                    {
                        "application/javascript"
                    } else {
                        "application/octet-stream"
                    };
                    cors().header("Content-Type", mime).body(data).unwrap()
                }
                Err(_) => tauri::http::Response::builder()
                    .status(404)
                    .body(vec![])
                    .unwrap(),
            }
        })
        .register_asynchronous_uri_scheme_protocol("svtile", |_ctx, req, responder| {
            let path = req.uri().path().trim_start_matches('/').to_string();
            let query = req
                .uri()
                .query()
                .map(|q| format!("?{q}"))
                .unwrap_or_default();
            // Unofficial photosphere tiles use /gps-csg/{id}=x-y-z at the ggpht root.
            // Official tiles stay under /jsapi2/a/b/c/.
            let url = if path.starts_with("gps-csg/") {
                format!("https://lh3.ggpht.com/{path}{query}")
            } else {
                format!("https://lh3.ggpht.com/jsapi2/a/b/c/{path}{query}")
            };
            respond_async(responder, move || fetch_svtile(&url));
        })
        .register_asynchronous_uri_scheme_protocol("gmaps", |_ctx, req, responder| {
            let path = req.uri().path().to_string();
            let query = req
                .uri()
                .query()
                .map(|q| format!("?{q}"))
                .unwrap_or_default();
            let url = format!("https://www.google.com{path}{query}");
            let method = req.method().clone();
            let content_type = req
                .headers()
                .get(tauri::http::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("application/x-www-form-urlencoded")
                .to_string();
            let user_agent = req
                .headers()
                .get(tauri::http::header::USER_AGENT)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let body = req.body().clone();
            respond_async(responder, move || {
                proxy_gmaps(method, &url, content_type, user_agent, body)
            });
        })
        .register_asynchronous_uri_scheme_protocol("ggapi", |_ctx, req, responder| {
            if req.method() == tauri::http::Method::OPTIONS {
                responder.respond(
                    cors()
                        .status(204)
                        .header(
                            "Access-Control-Allow-Methods",
                            "GET, POST, PUT, PATCH, DELETE, OPTIONS",
                        )
                        .header("Access-Control-Allow-Headers", "*")
                        .body(Vec::new())
                        .unwrap(),
                );
                return;
            }
            let path = req.uri().path().to_string();
            let query = req.uri().query().map(str::to_string);
            let method = req.method().clone();
            let content_type = req
                .headers()
                .get(tauri::http::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(str::to_string);
            let body = req.body().clone();
            respond_async(responder, move || {
                geoguessr::proxy(method, &path, query.as_deref(), content_type, body)
            });
        })
        .register_asynchronous_uri_scheme_protocol("bmaps", |_ctx, req, responder| {
            let path = req.uri().path().to_string();
            let query = req.uri().query().unwrap_or("").to_string();
            let resolve = query.split('&').any(|kv| kv == "mma_resolve=1");
            respond_async(responder, move || {
                if resolve {
                    resolve_bmapslink(&path)
                } else {
                    let qs = if query.is_empty() {
                        String::new()
                    } else {
                        format!("?{query}")
                    };
                    let url = format!("https://j.map.baidu.com{path}{qs}");
                    proxy_bmaps(&url)
                }
            });
        })
        .register_asynchronous_uri_scheme_protocol("gdoc", |_ctx, req, responder| {
            let doc_id = req.uri().path().trim_start_matches('/').to_string();
            respond_async(responder, move || gdoc::fetch_gdoc(&doc_id));
        })
        .register_asynchronous_uri_scheme_protocol("googl", |_ctx, req, responder| {
            let id = req.uri().path().trim_start_matches('/').to_string();
            let mapsapp = req
                .uri()
                .query()
                .unwrap_or("")
                .split('&')
                .any(|kv| kv == "source=mapsapp");
            respond_async(responder, move || resolve_googl(&id, mapsapp));
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(location_store::StoreState::new(
            location_store::StoreManager::new(),
        ))
        .manage(plugins::ValiState::new())
        .invoke_handler({
            let specta_builder = specta_builder();

            #[cfg(debug_assertions)]
            {
                let out = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("../src/bindings.gen.ts");
                eprintln!("[specta] exporting to {}", out.display());
                match specta_builder.export(specta_typescript::Typescript::default(), &out) {
                    Ok(()) => {
                        promote_serialize_bindings(&out);
                        eprintln!("[specta] bindings exported OK");
                    }
                    Err(e) => {
                        eprintln!("[specta] export FAILED: {e}");
                        eprintln!("[specta] debug: {e:?}");
                    }
                }
            }

            specta_builder.invoke_handler()
        })
        .plugin(
            tauri_plugin_log::Builder::default()
                .level(if cfg!(debug_assertions) {
                    log::LevelFilter::Debug
                } else {
                    log::LevelFilter::Info
                })
                // updater dumps full release manifests at debug
                .level_for("tauri_plugin_updater", log::LevelFilter::Info)
                .max_file_size(2_000_000)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepAll)
                // default targets include LogDir{None} ("Map Making App.log"); .target()
                // appends, so without clearing, every line is written to two files
                .clear_targets()
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Stdout,
                ))
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("mma".to_string()),
                    },
                ))
                .build(),
        )
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    // MAXIMIZED excluded: tao's SW_MAXIMIZE reveals a hidden window, so the
                    // creation-time restore would defeat the first-frame show gate. The
                    // frontend re-applies it right before showing (window.ts).
                    tauri_plugin_window_state::StateFlags::all()
                        - tauri_plugin_window_state::StateFlags::VISIBLE
                        - tauri_plugin_window_state::StateFlags::MAXIMIZED,
                )
                .build(),
        )
        .setup(|app| {
            // GTK adopts the user's LC_NUMERIC, and QuickJS parses numbers with strtod.
            #[cfg(target_os = "linux")]
            unsafe {
                libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr());
            }
            let t = std::time::Instant::now();
            let _ = APP_HANDLE.set(app.handle().clone());
            storage::init_paths(app.handle())?;
            storage::run_migrations()?;
            let swept = storage::sweep_orphaned_tmp();
            if swept > 0 {
                log::info!("[startup] swept {swept} orphaned .tmp files");
            }
            log::info!("[startup] migrations: {}ms", t.elapsed().as_millis());
            std::thread::spawn(geocoder::warm);

            #[cfg(all(debug_assertions, windows))]
            stall_reporter::start();

            #[cfg(desktop)]
            {
                app.handle()
                    .plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;
            }

            if let Some(t0) = START_INSTANT.get() {
                log::info!(
                    "[startup] setup done: {}ms since run()",
                    t0.elapsed().as_millis()
                );
            }
            Ok(())
        });

    #[cfg(not(feature = "e2e"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
        focus_existing(app);
    }));

    #[cfg(feature = "e2e")]
    let builder = builder.plugin(tauri_plugin_webdriver::init());

    builder
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, event| {
            #[cfg(all(debug_assertions, windows))]
            stall_reporter::beat();
            if let tauri::RunEvent::Exit = event {
                sidecar::kill_all_sidecars();
                presence::shutdown();
            }
        });
}

#[cfg(test)]
mod bindings_export {
    use super::collapse_identity_maps;

    #[test]
    fn optional_map_identity_rewrites_pass_the_value_through() {
        let providers = "storeSetMapDefaults: (settings: MapSettings_Deserialize | null) => ({ settings: settings==null?settings:({...settings,virtualTags:Object.fromEntries(Object.entries(settings.virtualTags).map(([k,v])=>[k,({...v,order:v.order==null?v.order:v.order})])),providers:({...settings.providers,apple:settings.providers.apple==null?settings.providers.apple:settings.providers.apple,baidu:settings.providers.baidu==null?settings.providers.baidu:settings.providers.baidu,tencent:settings.providers.tencent==null?settings.providers.tencent:settings.providers.tencent,yandex:settings.providers.yandex==null?settings.providers.yandex:settings.providers.yandex})}) })";
        assert_eq!(
            collapse_identity_maps(providers),
            "storeSetMapDefaults: (settings: MapSettings_Deserialize | null) => ({ settings: settings==null?settings:({...settings,virtualTags:settings.virtualTags,providers:settings.providers}) })"
        );
        let patch = "virtualTags:Object.fromEntries(Object.entries(patch.settings.virtualTags).map(([k,v])=>[k,({...v,order:v.order==null?v.order:v.order})])),providers:patch.settings.providers";
        assert_eq!(
            collapse_identity_maps(patch),
            "virtualTags:patch.settings.virtualTags,providers:patch.settings.providers"
        );
        // A real null guard stays: that map is already safe for tsc.
        let guarded = "fields:x.fields==null?x.fields:Object.fromEntries(Object.entries(x.fields).map(([k,v])=>[k,v]))";
        assert_eq!(collapse_identity_maps(guarded), guarded);
    }
}
