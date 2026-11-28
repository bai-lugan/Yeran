#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use serde::{Serialize, Deserialize};
mod packages;
mod assets;
mod library;
mod text_io;
mod rename;
mod local_paths;
use tauri::{Manager,Emitter};
use std::collections::VecDeque;
use std::sync::Mutex;
struct PendingFiles(Mutex<VecDeque<PathBuf>>);

fn launch_paths(args: impl Iterator<Item = String>, cwd: &Path) -> VecDeque<PathBuf> {
    args.filter(|arg| !arg.is_empty()).map(|arg| cwd.join(arg)).collect()
}

fn is_launch_document(path: &Path) -> bool {
    path.is_file() || path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("textbundle")) && path.is_dir()
}

#[tauri::command]
async fn take_open_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let pending = app.state::<PendingFiles>();
        loop {
            let file = pending.0.lock().ok()?.pop_front()?;
            if is_launch_document(&file) { return Some(file.to_string_lossy().into_owned()); }
        }
    }).await.map_err(|error| error.to_string())
}
use std::{fs, path::{Path, PathBuf}, process::Command, time::{Duration, Instant, UNIX_EPOCH}};
#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct Document { content: String, path: String, modified: String, text_encoding:String }
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Saved { path: String, modified: String, history_warning: Option<String> }
#[derive(Serialize, Deserialize, Clone)]
struct HistoryEntry { id: String, created: String, reason: String, characters: usize }
fn history_dir(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in key.replace('\\', "/").to_lowercase().as_bytes() { hash ^= *byte as u64; hash = hash.wrapping_mul(0x100000001b3); }
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&app_dir).map_err(|e| e.to_string())?;
    local_paths::real_directory(&app_dir)?;
    let root = app_dir.join("history-v1");
    let dir = root.join(format!("{hash:016x}"));
    for folder in [&root, &dir] {
        if !local_paths::entry_exists(folder)? { fs::create_dir_all(folder).map_err(|e| e.to_string())?; }
        local_paths::real_directory(folder)?;
    }
    Ok(dir)
}
fn history_entries(dir: &Path) -> Vec<HistoryEntry> {
    let mut entries: Vec<HistoryEntry> = fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|entry| {
        let path = entry.path();
        let id = path.file_stem()?.to_str()?;
        if path.extension().and_then(|s| s.to_str()) != Some("json") || !valid_history_id(id)
            || local_paths::direct_file(&path).ok()?.len() > 64 * 1024
            || local_paths::direct_file(&dir.join(format!("{id}.md"))).is_err() { return None }
        let record: HistoryEntry = serde_json::from_slice(&fs::read(&path).ok()?).ok()?;
        (record.id == id).then_some(record)
    }).collect();
    entries.sort_by(|a,b| b.id.cmp(&a.id)); entries
}
fn valid_history_id(id: &str) -> bool { !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_digit()) }
fn snapshot(app: &tauri::AppHandle, key: &str, content: &str, reason: &str) -> Result<(), String> {
    let dir = history_dir(app, key)?;
    let entries = history_entries(&dir);
    if let Some(latest) = entries.first() {
        if fs::read_to_string(dir.join(format!("{}.md", latest.id))).ok().as_deref() == Some(content) { return Ok(()) }
    }
    let now = std::time::SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    let entry = HistoryEntry { id: now.as_nanos().to_string(), created: now.as_millis().to_string(), reason: reason.to_owned(), characters: content.chars().count() };
    let data = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    fs::write(data.path(), content).map_err(|e| e.to_string())?;
    data.as_file().sync_all().map_err(|e| e.to_string())?;
    data.persist_noclobber(dir.join(format!("{}.md", entry.id))).map_err(|e| e.to_string())?;
    let meta = serde_json::to_vec(&entry).map_err(|e| e.to_string())?;
    use std::io::Write;
    fs::OpenOptions::new().write(true).create_new(true).open(dir.join(format!("{}.json", entry.id)))
        .and_then(|mut file| file.write_all(&meta)).map_err(|e| e.to_string())?;
    let mut bytes = content.len() as u64;
    for (index, old) in entries.iter().enumerate() {
        let file = dir.join(format!("{}.md", old.id)); bytes += fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
        if index >= 29 || index > 0 && bytes > 64 * 1024 * 1024 { let _ = fs::remove_file(file); let _ = fs::remove_file(dir.join(format!("{}.json", old.id))); }
    }
    Ok(())
}
#[tauri::command]
async fn record_history(app: tauri::AppHandle, key: String, content: String, reason: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || snapshot(&app, &key, &content, &reason)).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn list_history(app: tauri::AppHandle, key: String) -> Result<Vec<HistoryEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || history_dir(&app, &key).map(|dir| history_entries(&dir))).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn read_history(app: tauri::AppHandle, key: String, id: String) -> Result<String, String> {
    if !valid_history_id(&id) { return Err("历史版本编号无效".into()) }
    tauri::async_runtime::spawn_blocking(move || {
        let file = history_dir(&app, &key)?.join(format!("{id}.md"));
        local_paths::direct_file(&file)?;
        fs::read_to_string(file).map_err(|e| e.to_string())
    }).await.map_err(|e| e.to_string())?
}
#[derive(Serialize)]
struct DocumentStatus { modified: Option<String>, missing: bool }
#[tauri::command]
async fn document_status(path: String) -> Result<DocumentStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let target = PathBuf::from(path);
    let metadata = match fs::metadata(&target) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(DocumentStatus { modified: None, missing: true }),
        Err(error) => return Err(error.to_string()),
    };
    let modified = if metadata.is_dir() { packages::directory_stamp(&target)? } else { modified_stamp(&metadata)? };
    Ok(DocumentStatus { modified: Some(modified), missing: false })
    }).await.map_err(|error| error.to_string())?
}
fn stamp(path: &Path) -> Result<String, String> {
    modified_stamp(&fs::metadata(path).map_err(|error| error.to_string())?)
}
fn modified_stamp(metadata: &fs::Metadata) -> Result<String, String> {
    metadata.modified().map(|t| t.duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos().to_string()).map_err(|e| e.to_string())
}
#[tauri::command]
async fn read_document(path: String) -> Result<Document, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = Path::new(&path);
        let metadata = local_paths::direct_file(target).map_err(|e| format!("无法打开文件：{e}"))?;
        if metadata.len() > 20 * 1024 * 1024 { return Err("支持 20 MB 以内的文本文件。".into()); }
        let modified = modified_stamp(&metadata)?;
        let (content, encoding) = text_io::read(target)?;
        Ok(Document { content, modified, path, text_encoding: encoding.into() })
    }).await.map_err(|error| error.to_string())?
}
#[tauri::command]
async fn write_document(app: tauri::AppHandle, path: String, content: String, expected_modified: Option<String>, fail_if_missing: Option<bool>,text_encoding:Option<String>) -> Result<Saved, String> {
    tauri::async_runtime::spawn_blocking(move || {
    let target = PathBuf::from(&path);
    if fail_if_missing.unwrap_or(false) && !target.is_file() { return Err("自动保存已停止：原文件已移走或删除。".into()) }
    let original_stamp = if local_paths::entry_exists(&target)? { local_paths::direct_file(&target)?; Some(stamp(&target)?) } else { None };
    if expected_modified.is_some() && expected_modified != original_stamp {
        return Err("文件已移走或被其他应用修改。请另存为。".into());
    }
    if target.is_file() {
        let previous = text_io::read(&target)?.0;
        snapshot(&app, &path, &previous, "保存前版本").map_err(|e| format!("历史备份失败，原文件未覆盖：{e}"))?;
    }
    let parent = target.parent().ok_or("文件路径无效")?;
    let temp = tempfile::NamedTempFile::new_in(parent).map_err(|e| format!("无法创建临时文件：{e}"))?;
    let bytes=text_io::encode(&content,text_encoding.as_deref().unwrap_or("utf8"))?;
    fs::write(temp.path(), bytes).map_err(|e| format!("保存失败：{e}"))?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    if (if local_paths::entry_exists(&target)? { Some(stamp(&target)?) } else { None }) != original_stamp { return Err("备份期间文件又被其他应用修改，原文件未覆盖。".into()) }
    // tempfile::persist atomically replaces the target; the original remains intact on failure.
    let result = if original_stamp.is_some() { temp.persist(&target) } else { temp.persist_noclobber(&target) };
    result.map_err(|e| format!("无法完成保存，原文件未替换：{e}"))?;
    let history_warning = snapshot(&app, &path, &content, "已保存").err();
    Ok(Saved { modified: stamp(&target)?, path, history_warning })
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
async fn launch_file() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        launch_paths(std::env::args().skip(1), &std::env::current_dir().unwrap_or_default())
            .into_iter().find(|path| is_launch_document(path)).map(|path| path.to_string_lossy().into_owned())
    }).await.map_err(|error| error.to_string())
}
fn find_browser() -> Option<PathBuf> {
    let candidates = [
        ("PROGRAMFILES(X86)", "Microsoft/Edge/Application/msedge.exe"),
        ("PROGRAMFILES", "Microsoft/Edge/Application/msedge.exe"),
        ("PROGRAMFILES", "Google/Chrome/Application/chrome.exe"),
        ("LOCALAPPDATA", "Microsoft/Edge/Application/msedge.exe"),
        ("LOCALAPPDATA", "Google/Chrome/Application/chrome.exe"),
    ];
    candidates.iter().filter_map(|(base, suffix)| std::env::var_os(base).map(|p| PathBuf::from(p).join(suffix))).find(|p| p.is_file())
}
#[tauri::command]
async fn export_pdf(html: String, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let outline=html.contains("<meta name=\"yeran-pdf-outline\" content=\"true\">");
        let browser = find_browser().ok_or("未找到 Microsoft Edge 或 Chrome，无法导出 PDF。")?;
        let temp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let source = temp.path().join("document.html");
        let output = temp.path().join("document.pdf");
        let target = PathBuf::from(path);
        if !target.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("pdf")) { return Err("输出文件必须使用 .pdf 后缀。".into()); }
        let old = if local_paths::entry_exists(&target)? { local_paths::direct_file(&target)?; Some(stamp(&target)?) } else { None };
        const PRINT_CSP: &str = r#"<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">"#;
        let html = if let Some((before, after)) = html.split_once("<head>") {
            if before.trim().eq_ignore_ascii_case("<!doctype html><html lang=\"zh-CN\">") { format!("{before}<head>{PRINT_CSP}{after}") }
            else { format!("<!doctype html><head>{PRINT_CSP}</head>{html}") }
        } else { format!("<!doctype html><head>{PRINT_CSP}</head>{html}") };
        fs::write(&source, html).map_err(|e| e.to_string())?;
        let url = url::Url::from_file_path(&source).map_err(|_| "临时路径无效")?;
        let mut command = Command::new(browser);
        if outline {command.arg("--generate-pdf-document-outline");}
        command.args(["--headless=new", "--disable-gpu", "--no-pdf-header-footer", "--no-first-run", "--disable-extensions", "--disable-background-networking"])
            .arg(format!("--user-data-dir={}", temp.path().join("profile").display()))
            .arg(format!("--print-to-pdf={}", output.display()))
            .arg(url.as_str()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)] command.creation_flags(0x08000000);
        let mut child = command.spawn().map_err(|e| format!("无法启动 PDF 导出：{e}"))?;
        let started = Instant::now();
        let mut previous_size = 0;
        let mut stable_size = 0;
        loop {
            match child.try_wait().map_err(|e| e.to_string())? {
                Some(status) => { if !status.success() { return Err("PDF 导出进程失败，文稿未受影响。".into()) } },
                None if started.elapsed() > Duration::from_secs(60) => { let _ = child.kill(); let _ = child.wait(); return Err("PDF 导出超时，请缩小文档或检查图片后重试。".into()) },
                None => {},
            }
            // On Windows the Edge launcher may exit before its browser process writes the PDF.
            let size = fs::metadata(&output).map(|m| m.len()).unwrap_or(0);
            if size > 100 && size == previous_size { stable_size += 1; } else { stable_size = 0; }
            if stable_size >= 3 { break; }
            if started.elapsed() > Duration::from_secs(60) { let _ = child.kill(); let _ = child.wait(); return Err("未能生成 PDF，请检查 Edge 后重试。".into()); }
            previous_size = size;
            std::thread::sleep(Duration::from_millis(150));
        }
        if !output.is_file() || fs::metadata(&output).map_err(|e| e.to_string())?.len() < 100 { return Err("没有生成有效的 PDF 文件。".into()) }
        let parent = target.parent().ok_or("输出路径无效")?;
        let dest = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        fs::copy(&output, dest.path()).map_err(|e| e.to_string())?;
        let now = if local_paths::entry_exists(&target)? { Some(stamp(&target)?) } else { None };
        if now != old { return Err("导出期间目标文件发生变化。".into()); }
        let result = if old.is_some() { dest.persist(&target) } else { dest.persist_noclobber(&target) };
        result.map_err(|e| e.to_string())?;
        Ok(())
    }).await.map_err(|e| e.to_string())?
}
fn copy_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let metadata = fs::symlink_metadata(entry.path())?;
        if local_paths::redirects(&metadata) { continue }
        if metadata.is_dir() { copy_tree(&entry.path(), &target)? }
        else if metadata.is_file() { fs::copy(entry.path(), &target)?; }
    }
    Ok(())
}
// 0.x builds used the com.paperleaf.editor identifier, so drafts, settings and
// document history live in that directory. Copy it across once; the original is
// kept so a downgrade still finds its data.
fn migrate_legacy_data() {
    for base in [std::env::var_os("APPDATA"), std::env::var_os("LOCALAPPDATA")].into_iter().flatten() {
        let base = PathBuf::from(base);
        let legacy = base.join("com.paperleaf.editor");
        let current = base.join("com.yeran.editor");
        if local_paths::real_directory(&legacy).is_err() || current.exists() { continue }
        let Ok(staging) = tempfile::Builder::new().prefix(".yeran-migration-").tempdir_in(base) else { continue };
        let copy = staging.path().join("app-data");
        if copy_tree(&legacy, &copy).is_ok() { let _ = fs::rename(&copy, &current); }
    }
}

#[cfg(all(test, windows))]
mod file_safety_tests {
    use super::*;
    use tauri::async_runtime::block_on;

    #[test]
    fn bundle_updates_preserve_unlisted_files_and_refuse_traversal() {
        let test = tempfile::tempdir().unwrap();
        let target = test.path().join("fixture.textbundle");
        fs::create_dir(&target).unwrap();
        fs::write(target.join("text.md"), "before").unwrap();
        fs::write(target.join("extra.txt"), "keep").unwrap();
        fs::write(target.join("info.json"), r#"{"version":2}"#).unwrap();
        let path = target.to_str().unwrap().to_owned();
        let files = || vec![
            packages::PackageFile { name: "text.md".into(), data: b"after".to_vec() },
            packages::PackageFile { name: "info.json".into(), data: br#"{"version":2}"#.to_vec() },
        ];
        assert!(block_on(packages::write_textbundle(path.clone(), files(), None, None)).is_err());
        let stamp = packages::directory_stamp(&target).unwrap();
        let mut invalid = files();
        invalid.push(packages::PackageFile { name: "../outside.md".into(), data: b"unsafe".to_vec() });
        assert!(block_on(packages::write_textbundle(path.clone(), invalid, Some(stamp.clone()), None)).is_err());
        assert_eq!(fs::read_to_string(target.join("text.md")).unwrap(), "before");
        assert!(!test.path().join("outside.md").exists());
        block_on(packages::write_textbundle(path, files(), Some(stamp), None)).unwrap();
        assert_eq!(fs::read_to_string(target.join("text.md")).unwrap(), "after");
        assert_eq!(fs::read_to_string(target.join("extra.txt")).unwrap(), "keep");
    }

    #[test]
    fn pdf_export_writes_a_pdf_and_refuses_other_destinations() {
        let temp = tempfile::tempdir().unwrap();
        let original = temp.path().join("untouched.md");
        fs::write(&original, "keep").unwrap();
        let html = r#"<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body><h1>Yeran PDF</h1></body></html>"#;
        assert!(block_on(export_pdf(html.into(), original.to_str().unwrap().into())).is_err());
        assert_eq!(fs::read_to_string(original).unwrap(), "keep");
        if find_browser().is_some() {
            let output = temp.path().join("output.pdf");
            block_on(export_pdf(html.into(), output.to_str().unwrap().into())).unwrap();
            assert!(fs::read(output).unwrap().starts_with(b"%PDF"));
        }
    }
}

fn main() {
    migrate_legacy_data();
    tauri::Builder::default()
        .manage(PendingFiles(Mutex::new(launch_paths(std::env::args().skip(1),&std::env::current_dir().unwrap_or_default()))))
        .plugin(tauri_plugin_single_instance::init(|app,args,cwd|{
            let files=launch_paths(args.into_iter().skip(1),Path::new(&cwd));
            if let Ok(mut pending)=app.state::<PendingFiles>().0.lock(){pending.extend(files)}
            let _=app.emit("yeran-open-files",());
            if let Some(window)=app.get_webview_window("main"){let _=window.show();let _=window.unminimize();let _=window.set_focus();}
        }))
        .plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![read_document, write_document, export_pdf, launch_file, take_open_file, record_history, list_history, read_history, document_status, packages::read_textbundle, packages::read_binary_document, packages::write_binary_document, packages::write_textbundle, packages::resolve_document_path, assets::save_image_asset, assets::read_image_asset, library::list_folder,library::index_folder,library::search_folder,library::create_library_entry,library::open_library_folder,rename::rename_document])
        .run(tauri::generate_context!()).expect("无法启动页然");
}
