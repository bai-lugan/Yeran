use serde::{Deserialize,Serialize};
use std::{fs,path::{Path,PathBuf}};
use super::local_paths::{direct_file, document_resource, entry_exists, real_directory, redirects};

#[derive(Serialize,Deserialize)]
pub struct PackageFile { pub name:String, pub data:Vec<u8> }
fn valid_name(name:&str)->bool { !name.is_empty()&&!name.starts_with('/')&&!name.contains('\\')&&name.split('/').all(|p|{let stem=p.split('.').next().unwrap_or("").to_uppercase();!p.is_empty()&&p!="."&&p!=".."&&!p.ends_with('.')&&!p.ends_with(' ')&&!p.contains(':')&&!p.chars().any(|c|c<' ')&&!matches!(stem.as_str(),"CON"|"PRN"|"AUX"|"NUL"|"COM1"|"COM2"|"COM3"|"COM4"|"COM5"|"COM6"|"COM7"|"COM8"|"COM9"|"LPT1"|"LPT2"|"LPT3"|"LPT4"|"LPT5"|"LPT6"|"LPT7"|"LPT8"|"LPT9")}) }
fn bundle_entries(root: &Path) -> Result<Vec<(String, PathBuf, fs::Metadata)>, String> {
    real_directory(root)?;
    let mut entries = Vec::new();
    let mut pending = vec![(root.to_path_buf(), 0)];
    let mut bytes = 0;
    while let Some((directory, depth)) = pending.pop() {
        for entry in fs::read_dir(directory).map_err(|e| e.to_string())? {
            let path = entry.map_err(|e| e.to_string())?.path();
            let metadata = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            if redirects(&metadata) { return Err("TextBundle 不能包含重解析点。".into()); }
            let name = path.strip_prefix(root).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
            if !valid_name(&name) || depth >= 32 || entries.len() >= 2048 {
                return Err("TextBundle 资源路径、深度或数量超限。".into());
            }
            if metadata.is_dir() { pending.push((path.clone(), depth + 1)); }
            else if metadata.is_file() {
                bytes += metadata.len();
                if bytes > 64 * 1024 * 1024 { return Err("TextBundle 超过 64 MB。".into()); }
            } else { return Err("TextBundle 包含非普通文件。".into()); }
            entries.push((name, path, metadata));
        }
    }
    Ok(entries)
}
pub fn directory_stamp(path:&Path)->Result<String,String>{
    let mut entries = Vec::new();
    for (_, file, metadata) in bundle_entries(path)? {
        if metadata.is_file() { entries.push(format!("{}:{}:{}",file.strip_prefix(path).map_err(|e|e.to_string())?.display(),metadata.len(),super::stamp(&file)?)); }
    }
    entries.sort();let mut hash:u64=0xcbf29ce484222325;for b in entries.join("\n").bytes(){hash^=b as u64;hash=hash.wrapping_mul(0x100000001b3)}Ok(format!("bundle-{hash:016x}"))
}
#[tauri::command]
pub async fn read_textbundle(path:String)->Result<Vec<PackageFile>,String>{tauri::async_runtime::spawn_blocking(move||{
    let root=PathBuf::from(path);
    let entries = bundle_entries(&root)?;
    direct_file(&root.join("info.json"))?;
    entries.into_iter().filter(|(name, _, metadata)| metadata.is_file() && !name.split('/').any(|part| part == "__MACOSX" || part.starts_with("._")))
        .map(|(name, path, _)| Ok(PackageFile { name, data: fs::read(path).map_err(|e| e.to_string())? })).collect()
}).await.map_err(|e|e.to_string())?}
#[tauri::command]
pub async fn read_binary_document(path:String)->Result<tauri::ipc::Response,String>{tauri::async_runtime::spawn_blocking(move||{let p=PathBuf::from(path);if direct_file(&p)?.len()>64*1024*1024{return Err("TextPack 文件超过 64 MB。".into())}Ok(tauri::ipc::Response::new(fs::read(p).map_err(|e|e.to_string())?))}).await.map_err(|e|e.to_string())?}
#[tauri::command]
pub async fn write_binary_document(path:String,data:Vec<u8>,expected_modified:Option<String>,fail_if_missing:Option<bool>)->Result<super::Saved,String>{tauri::async_runtime::spawn_blocking(move||{
    if data.len()>64*1024*1024{return Err("TextPack 文件超过 64 MB。".into())}let target=PathBuf::from(&path);if fail_if_missing.unwrap_or(false)&&!target.is_file(){return Err("自动保存已停止：原文件已移走或删除。".into())}let old=if entry_exists(&target)?{direct_file(&target)?;Some(super::stamp(&target)?)}else{None};if expected_modified.is_some()&&expected_modified!=old{return Err("文件已被其他应用修改。".into())}
    let temp=tempfile::NamedTempFile::new_in(target.parent().ok_or("无效文件路径")?).map_err(|e|e.to_string())?;fs::write(temp.path(),data).map_err(|e|e.to_string())?;temp.as_file().sync_all().map_err(|e|e.to_string())?;
    if (if entry_exists(&target)?{Some(super::stamp(&target)?)}else{None})!=old{return Err("保存期间文件已被其他应用修改。".into())}
    let result = if old.is_some() { temp.persist(&target) } else { temp.persist_noclobber(&target) };
    result.map_err(|e|e.to_string())?;Ok(super::Saved{path,modified:super::stamp(&target)?,history_warning:None})
}).await.map_err(|e|e.to_string())?}
#[tauri::command]
pub async fn write_textbundle(path:String,files:Vec<PackageFile>,expected_modified:Option<String>,fail_if_missing:Option<bool>)->Result<super::Saved,String>{tauri::async_runtime::spawn_blocking(move||{
    let target=PathBuf::from(&path);if fail_if_missing.unwrap_or(false)&&!target.is_dir(){return Err("自动保存已停止：原文件夹已移走或删除。".into())}if target.extension().and_then(|s|s.to_str()).map(|s|s.to_lowercase())!=Some("textbundle".into()){return Err("目标目录必须使用 .textbundle 后缀。".into())}
    if files.len()>1024||files.iter().map(|f|f.data.len()).sum::<usize>()>64*1024*1024||!files.iter().any(|f|f.name=="info.json"){return Err("TextBundle 内容或大小无效。".into())}
    let old=if entry_exists(&target)?{Some(directory_stamp(&target)?)}else{None};
    if old!=expected_modified{return Err("请选择新目录，或重新打开原 TextBundle 后保存。".into())}
    let temp=tempfile::tempdir_in(target.parent().ok_or("目录路径无效")?).map_err(|e|e.to_string())?;let stage=temp.path().join("next");fs::create_dir(&stage).map_err(|e|e.to_string())?;
    for file in files {
        if !valid_name(&file.name){return Err("包内路径无效。".into())}
        let entry=stage.join(&file.name);
        if let Some(parent)=entry.parent(){fs::create_dir_all(parent).map_err(|e|e.to_string())?}
        use std::io::Write;
        fs::OpenOptions::new().write(true).create_new(true).open(entry).and_then(|mut dest| dest.write_all(&file.data)).map_err(|e|e.to_string())?;
    }
    if old.is_some() {
        for (name, path, metadata) in bundle_entries(&target)? {
            let destination = stage.join(name);
            if metadata.is_dir() { fs::create_dir_all(destination).map_err(|e| e.to_string())?; }
            else if !destination.exists() {
                fs::create_dir_all(destination.parent().ok_or("包内路径无效")?).map_err(|e|e.to_string())?;
                fs::copy(path, destination).map_err(|e|e.to_string())?;
            }
        }
    }
    let modified = directory_stamp(&stage)?;
    if (if entry_exists(&target)?{Some(directory_stamp(&target)?)}else{None})!=old{return Err("保存期间 TextBundle 已被其他应用修改。".into())}
    let backup=temp.path().join("previous");
    if old.is_some(){fs::rename(&target,&backup).map_err(|e|e.to_string())?}
    if let Err(error)=fs::rename(&stage,&target){
        if backup.exists() && fs::rename(&backup,&target).is_err() {
            let recovery = temp.keep().join("previous");
            return Err(format!("保存失败，原文稿保留在 {}：{error}", super::library::display_path(&recovery)));
        }
        return Err(error.to_string());
    }
    Ok(super::Saved{path,modified,history_warning:None})
}).await.map_err(|e|e.to_string())?}

#[tauri::command]
pub async fn resolve_document_path(base:String,href:String)->Result<String,String>{tauri::async_runtime::spawn_blocking(move || {
    let target=document_resource(Path::new(&base), &href)?;
    if !["md","markdown","txt","textpack","tetpack","textbundle"].contains(&target.extension().and_then(|s|s.to_str()).unwrap_or("").to_lowercase().as_str()){return Err("仅支持跳转到 Markdown / TextBundle 文稿。".into())}
    Ok(super::library::display_path(&target))
}).await.map_err(|error| error.to_string())?}
