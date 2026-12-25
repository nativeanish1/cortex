// A loopback-only URL lets native webview players seek without reading an
// entire recording into IPC. Each mounted player gets a revocable URL.
use crate::{Result, backup, imports};
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
    sync::{Arc, Mutex, OnceLock},
};
use tiny_http::{Header, Method, Request, Response};
pub fn mime(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "m4a" => "audio/mp4",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        _ => return None,
    })
}
type Files = Arc<Mutex<HashMap<String, String>>>;
struct Service {
    origin: String,
    files: Files,
}
static SERVER: OnceLock<std::result::Result<Service, String>> = OnceLock::new();
fn start() -> std::result::Result<Service, String> {
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let host = server.server_addr().to_string();
    let origin = format!("http://{host}");
    let files = Files::default();
    let grants = files.clone();
    std::thread::spawn(move || {
        for request in server.incoming_requests() {
            let path = grants.lock().unwrap().get(request.url()).cloned();
            if let Some(path) = path
                && matches!(request.method(), Method::Get | Method::Head)
                && request
                    .headers()
                    .iter()
                    .any(|h| h.field.equiv("Host") && h.value.as_str() == host)
                && let Ok(file) = File::open(&path)
                && let Some(kind) = mime(&imports::ext(Path::new(&path)))
            {
                std::thread::spawn(move || {
                    let _ = stream(request, file, kind);
                });
            } else {
                let _ = request.respond(Response::empty(404));
            }
        }
    });
    Ok(Service { origin, files })
}
pub fn grant(root: &Path, file: &str) -> Result<String> {
    if !backup::managed(root, file) || mime(&imports::ext(Path::new(file))).is_none() {
        return Err("Media is unavailable in this workspace.".into());
    }
    let service = SERVER.get_or_init(start).as_ref().map_err(String::clone)?;
    let path = format!("/{}", uuid::Uuid::new_v4());
    service
        .files
        .lock()
        .unwrap()
        .insert(path.clone(), file.to_owned());
    Ok(format!("{}{path}", service.origin))
}
#[cfg(target_os = "linux")]
pub fn clear() {
    if let Some(Ok(server)) = SERVER.get() {
        server.files.lock().unwrap().clear();
    }
}
pub fn revoke(url: &str) {
    if let Some(Ok(server)) = SERVER.get()
        && let Some(path) = url.strip_prefix(&server.origin)
    {
        server.files.lock().unwrap().remove(path);
    }
}
fn range(value: &str, len: u64) -> Option<(u64, u64)> {
    let (a, b) = value.strip_prefix("bytes=")?.split_once('-')?;
    let last = len.checked_sub(1)?;
    let start = if a.is_empty() {
        len.saturating_sub(b.parse().ok()?)
    } else {
        a.parse().ok()?
    };
    let end = if b.is_empty() || a.is_empty() {
        last
    } else {
        last.min(b.parse().ok()?)
    };
    (start <= end).then_some((start, end))
}
fn header(line: String) -> Header {
    line.parse().unwrap()
}
fn stream(request: Request, mut file: File, kind: &str) -> std::io::Result<()> {
    let len = file.metadata()?.len();
    let mut headers = vec![
        header(format!("Content-Type: {kind}")),
        header("Accept-Ranges: bytes".into()),
        header("Cache-Control: no-store".into()),
        header("X-Content-Type-Options: nosniff".into()),
    ];
    let (code, size) = if let Some(h) = request.headers().iter().find(|h| h.field.equiv("Range")) {
        let Some((a, b)) = range(h.value.as_str(), len) else {
            return request.respond(
                Response::empty(416).with_header(header(format!("Content-Range: bytes */{len}"))),
            );
        };
        headers.push(header(format!("Content-Range: bytes {a}-{b}/{len}")));
        file.seek(SeekFrom::Start(a))?;
        (206, b - a + 1)
    } else {
        (200, len)
    };
    // WebKit needs a known length to seek to MP4 metadata at the end of a file.
    request.respond(
        Response::new(
            code.into(),
            headers,
            file.take(size),
            size.try_into().ok(),
            None,
        )
        .with_chunked_threshold(usize::MAX),
    )
}
#[test]
fn seek_and_revoke() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("test.mp4");
    std::fs::write(&path, b"0123456789")?;
    assert!(grant(dir.path(), path.to_str().unwrap()).is_err());
    let item = imports::import(dir.path(), &path)?;
    let url = grant(dir.path(), item["sourceFile"].as_str().unwrap())?;
    let client = reqwest::blocking::Client::builder().no_proxy().build()?;
    for (bytes, expected) in [("2-4", "234"), ("8-", "89"), ("-2", "89")] {
        let res = client
            .get(&url)
            .header("Range", format!("bytes={bytes}"))
            .send()?;
        assert_eq!(res.status(), 206);
        assert_eq!(res.text()?, expected);
    }
    assert_eq!(
        client
            .get(&url)
            .header("Range", "bytes=10-")
            .send()?
            .status(),
        416
    );
    std::fs::write(item["sourceFile"].as_str().unwrap(), vec![0u8; 65536])?;
    assert_eq!(client.get(&url).send()?.content_length(), Some(65536));
    revoke(&url);
    assert_eq!(client.get(url).send()?.status(), 404);
    Ok(())
}
