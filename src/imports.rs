// Each import gets its own directory, so duplicate names never collide.
use crate::{Result, V, json};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};

fn copy(root: &Path, name: &str, mut source: impl Read) -> Result<PathBuf> {
    let dir = root.join("Attachments");
    fs::create_dir_all(&dir)?;
    let temp = tempfile::Builder::new().prefix("File-").tempdir_in(&dir)?;
    let safe: String = name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " ._-".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    let dest = temp.path().join(safe);
    let mut out = fs::File::create(&dest)?;
    std::io::copy(&mut source, &mut out)?;
    out.flush()?;
    out.sync_all()?;
    let _ = temp.keep();
    Ok(dest)
}

pub const SUPPORTED: &[&str] = &[
    "pdf", "docx", "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif", "md", "markdown", "txt",
    "mp4", "webm", "mov", "m4v", "ogv", "mp3", "wav", "m4a", "ogg", "oga", "opus", "flac", "aac",
];
pub fn ext(path: &Path) -> String {
    path.extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
}
pub fn import(root: &Path, path: &Path) -> Result<V> {
    if !path.is_file() {
        return Err("File not found".into());
    }
    let title = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid filename")?;
    let suffix = ext(path);
    match suffix.as_str() {
        ext if ext == "docx"
            || crate::reader::mime(ext).is_some()
            || crate::media::mime(ext).is_some() =>
        {
            let kind = if suffix == "docx" {
                zip::ZipArchive::new(fs::File::open(path)?)?.by_name("word/document.xml")?;
                "docx"
            } else if let Some(mime) = crate::media::mime(ext) {
                if mime.starts_with("audio/") {
                    "audio"
                } else {
                    "video"
                }
            } else {
                "image"
            };
            let file = copy(root, title, fs::File::open(path)?)?;
            Ok(json!({"sourceFile":file,"title":title,"kind":kind}))
        }
        "pdf" => {
            let file = copy(root, title, fs::File::open(path)?)?;
            Ok(json!({"file":file,"title":title}))
        }
        "md" | "markdown" | "txt" | "json" => {
            let body = fs::read_to_string(path)?;
            let file = copy(root, title, body.as_bytes())?;
            Ok(
                json!({"kind":if suffix=="txt"{"text"}else{"markdown"},"sourceFile":file,"body":body,"title":path.file_stem().and_then(|n|n.to_str())}),
            )
        }
        _ => Err("Unsupported file type".into()),
    }
}

#[test]
fn independent_copies_survive_source_removal() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("research.md");
    fs::write(&path, "first")?;
    let a = import(root.path(), &path)?;
    fs::write(&path, "second")?;
    let b = import(root.path(), &path)?;
    fs::remove_file(&path)?;
    assert_ne!(a["sourceFile"], b["sourceFile"]);
    assert_eq!(
        fs::read_to_string(a["sourceFile"].as_str().unwrap())?,
        "first"
    );
    Ok(())
}
