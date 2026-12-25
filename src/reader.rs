// Read only the document body, relationships, and embedded raster images.
// Never extract the Word package to disk or follow external relationships.
use crate::{Result, V, json};
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{fs::File, io::Read, path::Path};
use zip::ZipArchive;

pub fn mime(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "avif" => "image/avif",
        _ => return None,
    })
}

fn part(file: impl Read, limit: usize) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > limit {
        return Err("Document exceeds the preview size limit.".into());
    }
    Ok(bytes)
}
pub fn word(path: &Path) -> Result<V> {
    let mut zip = ZipArchive::new(File::open(path)?)?;
    let body = String::from_utf8(part(zip.by_name("word/document.xml")?, 16 * 1024 * 1024)?)?;
    let rels = match zip.by_name("word/_rels/document.xml.rels") {
        Ok(entry) => String::from_utf8(part(entry, 1024 * 1024)?)?,
        Err(zip::result::ZipError::FileNotFound) => String::new(),
        Err(err) => return Err(err.into()),
    };
    let mut images = json!({});
    let mut budget = 24 * 1024 * 1024;
    for i in 0..zip.len() {
        let mut file = zip.by_index(i)?;
        let Some(target) = file.name().strip_prefix("word/media/").map(str::to_owned) else {
            continue;
        };
        if target.contains('/') || file.size() > budget as u64 {
            continue;
        }
        let Some(mime) = mime(&target.rsplit('.').next().unwrap_or("").to_ascii_lowercase()) else {
            continue;
        };
        let bytes = part(&mut file, budget)?;
        budget -= bytes.len();
        images[format!("media/{target}")] =
            json!(format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
    }
    Ok(json!({"body":body,"rels":rels,"images":images}))
}
