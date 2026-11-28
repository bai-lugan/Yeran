use std::{fs, path::{Path, PathBuf}};

pub fn redirects(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        return metadata.file_attributes() & 0x400 != 0;
    }
    #[cfg(not(windows))]
    metadata.file_type().is_symlink()
}

pub fn real_directory(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_dir() || redirects(&metadata) {
        return Err("不能使用符号链接、目录联接或其他重解析点。".into());
    }
    Ok(())
}

pub fn direct_file(path: &Path) -> Result<fs::Metadata, String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if !metadata.is_file() || redirects(&metadata) {
        return Err("目标不是普通文件，或是重解析点。".into());
    }
    Ok(metadata)
}

pub fn entry_exists(path: &Path) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if !redirects(&metadata) => Ok(true),
        Ok(_) => Err("不能写入符号链接、目录联接或其他重解析点。".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(e.to_string()),
    }
}

pub fn document_resource(base: &Path, href: &str) -> Result<PathBuf, String> {
    let directory = if base.is_dir() { base } else { base.parent().ok_or("文稿路径无效")? };
    let root = directory.canonicalize().map_err(|e| e.to_string())?;
    let ordinary_root = PathBuf::from(super::library::display_path(&root));
    let path = Path::new(href);
    if href.starts_with("//") || href.starts_with('\\') {
        return Err("文稿资源不能指定独立的网络路径。".into());
    }
    let target = if path.is_absolute() {
        if !path.starts_with(&ordinary_root) && !path.starts_with(&root) {
            return Err("文稿资源必须位于文稿目录内。".into());
        }
        path.to_path_buf()
    } else {
        let origin = url::Url::from_directory_path(ordinary_root).map_err(|_| "文稿目录无效")?;
        let location = origin.join(href).map_err(|_| "文稿资源地址无效")?;
        if !location.as_str().starts_with(origin.as_str()) || url::Url::parse(href).is_ok() {
            return Err("文稿资源必须位于文稿目录内。".into());
        }
        location.to_file_path().map_err(|_| "文稿资源不是本地路径")?
    };
    let full = target.canonicalize().map_err(|e| e.to_string())?;
    if full == root || !full.starts_with(&root) {
        return Err("文稿资源必须位于文稿目录内。".into());
    }
    Ok(full)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn document_resources_stay_under_the_document_directory() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("docs");
        fs::create_dir_all(root.join("assets")).unwrap();
        let base = root.join("doc.md");
        fs::write(&base, "").unwrap();
        let image = root.join("assets/pic name.png");
        fs::write(&image, "").unwrap();
        let outside = temp.path().join("outside.md");
        fs::write(&outside, "").unwrap();
        assert_eq!(document_resource(&base, "assets/pic%20name.png").unwrap(), image.canonicalize().unwrap());
        assert!(document_resource(&base, "../outside.md").is_err());
        assert!(document_resource(&base, "%2e%2e/outside.md").is_err());
        assert!(document_resource(&base, outside.to_str().unwrap()).is_err());
        assert!(document_resource(&base, "//remote.invalid/share/image.png").is_err());
    }
}
