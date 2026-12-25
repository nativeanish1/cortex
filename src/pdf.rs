// Generate bounded page rasters outside WebKit when Poppler is installed.
// The bundled PDF.js fallback also reads the file in bounded ranges.
use crate::{Result, V, json};
use base64::{Engine, engine::general_purpose::STANDARD};
use rusqlite::{Connection, OptionalExtension, params};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant, UNIX_EPOCH},
};

static GENERATION: AtomicU64 = AtomicU64::new(0);
pub fn cancel() {
    GENERATION.fetch_add(1, Ordering::Relaxed);
}

fn tool(name: &str, args: &[&str], path: &Path, generation: u64) -> Result<Vec<u8>> {
    let mut output = tempfile::tempfile()?;
    let mut cmd = Command::new(name);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .args(args)
        .arg(path)
        .env("LC_ALL", "C")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(output.try_clone()?)
        .spawn()?;
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            if !status.success() {
                return Err("Cannot render this PDF.".into());
            }
            break;
        }
        if generation != GENERATION.load(Ordering::Relaxed)
            || start.elapsed() > Duration::from_secs(20)
        {
            let _ = child.kill();
            let _ = child.wait();
            return Err("PDF operation cancelled or timed out.".into());
        }
        std::thread::sleep(Duration::from_millis(15));
    }
    if output.metadata()?.len() > 12 * 1024 * 1024 {
        return Err("Page exceeds rendering limit".into());
    }
    output.rewind()?;
    let mut bytes = Vec::new();
    output.read_to_end(&mut bytes)?;
    Ok(bytes)
}
fn pages(path: &Path, generation: u64) -> Option<u32> {
    if std::env::args().any(|s| s == "--smoke-test")
        && std::env::var_os("CORTEX_TEST_PDFJS").is_some()
    {
        return None;
    }
    let bytes = tool("pdfinfo", &[], path, generation).ok()?;
    String::from_utf8_lossy(&bytes)
        .lines()
        .find_map(|line| line.strip_prefix("Pages:")?.trim().parse().ok())
        .filter(|n| *n > 0)
}
fn raster(path: &Path, n: u32, thumb: bool, generation: u64) -> Result<String> {
    let page = n.to_string();
    let size = if thumb { "384" } else { "1600" };
    let bytes = tool(
        "pdftoppm",
        &[
            "-f",
            &page,
            "-l",
            &page,
            "-singlefile",
            "-scale-to",
            size,
            "-jpeg",
            "-jpegopt",
            "quality=90",
        ],
        path,
        generation,
    )?;
    if !bytes.starts_with(&[255, 216]) {
        return Err("Unable to render PDF page".into());
    }
    Ok(format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes)))
}
pub fn call(db_path: &Path, d: &V) -> Result<V> {
    let generation = GENERATION.load(Ordering::Relaxed);
    let file = d["file"].as_str().ok_or("Missing PDF")?;
    let path = Path::new(file);
    if !path.is_absolute() || crate::imports::ext(path) != "pdf" || !path.is_file() {
        return Err("PDF not found. Check the linked file in Backups & storage.".into());
    }
    let mut input = File::open(path)?;
    let meta = input.metadata()?;
    let len = meta.len();
    let mtime = meta
        .modified()?
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let stamp = format!("{len}-{mtime}");
    match d["action"].as_str().unwrap_or("") {
        "range" => {
            let begin = d["begin"].as_u64().ok_or("Missing offset")?;
            let end = d["end"].as_u64().ok_or("Missing end")?;
            if end <= begin || end > len || end - begin > 512 * 1024 {
                return Err("Invalid page range".into());
            }
            input.seek(SeekFrom::Start(begin))?;
            let mut bytes = vec![0; (end - begin) as usize];
            input.read_exact(&mut bytes)?;
            Ok(json!(STANDARD.encode(bytes)))
        }
        "page" => {
            let n = d["page"]
                .as_u64()
                .filter(|n| (1..=1_000_000).contains(n))
                .ok_or("Invalid page number")?;
            Ok(json!(raster(path, n as u32, false, generation)?))
        }
        "info" => Ok(json!({"size":len,"pages":pages(path,generation)})),
        "thumbnail" | "cache" => {
            let db = Connection::open(db_path)?;
            db.execute_batch("CREATE TABLE IF NOT EXISTS pdf_thumbnails(file TEXT UNIQUE, stamp TEXT, pages INTEGER, image TEXT)")?;
            if let Some((count, image)) = db
                .query_row(
                    "SELECT pages,image FROM pdf_thumbnails WHERE file=? AND stamp=?",
                    params![file, stamp],
                    |row| Ok((row.get::<_, u32>(0)?, row.get::<_, String>(1)?)),
                )
                .optional()?
            {
                return Ok(json!({"pages":count,"image":image,"cached":true}));
            }
            let (count, image) = if d["action"] == "cache" {
                if d["stamp"] != stamp {
                    return Err("PDF changed during preview".into());
                }
                let image = d["image"]
                    .as_str()
                    .filter(|s| s.starts_with("data:image/jpeg;base64,") && s.len() < 384 * 1024)
                    .ok_or("Invalid thumbnail")?;
                let count = d["pages"]
                    .as_u64()
                    .filter(|n| *n > 0 && *n <= 1_000_000)
                    .ok_or("Invalid page count")?;
                (count as u32, image.to_owned())
            } else if let Some(count) = pages(path, generation)
                && let Ok(image) = raster(path, 1, true, generation)
            {
                (count, image)
            } else {
                return Ok(json!({"size":len,"stamp":stamp}));
            };
            db.execute(
                "INSERT OR REPLACE INTO pdf_thumbnails(file,stamp,pages,image) VALUES(?,?,?,?)",
                params![file, stamp, count, image],
            )?;
            db.execute("DELETE FROM pdf_thumbnails WHERE rowid NOT IN (SELECT rowid FROM pdf_thumbnails ORDER BY rowid DESC LIMIT 96)",[])?;
            Ok(json!({"pages":count,"image":image}))
        }
        _ => Err("Unknown PDF operation".into()),
    }
}
#[test]
fn bounded_ranges_and_preview_invalidation() -> Result<()> {
    let root = tempfile::tempdir()?;
    let path = root.path().join("book.pdf");
    let db = root.path().join("db");
    std::fs::write(&path, b"%PDF-sample")?;
    let mut request = json!({"file":path,"action":"range","begin":0,"end":5});
    assert_eq!(call(&db, &request)?, STANDARD.encode(b"%PDF-"));
    request["end"] = json!(600000);
    assert!(call(&db, &request).is_err());
    request["action"] = json!("thumbnail");
    let info = call(&db, &request)?;
    let cached = json!({"action":"cache","file":path,"stamp":info["stamp"],"pages":3,"image":"data:image/jpeg;base64,/9j/"});
    call(&db, &cached)?;
    assert_eq!(call(&db, &request)?["cached"], true);
    std::fs::write(&path, b"%PDF-new data")?;
    assert!(call(&db, &request)?["cached"].is_null());
    assert!(call(&db, &cached).is_err());
    Ok(())
}
