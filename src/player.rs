// A one-shot player page supplies a real HTTP origin for the YouTube iframe API.
// It only serves an in-memory page, never local files or workspace data.
use crate::Result;
use std::time::Duration;
pub fn page(video: &str) -> Result<String> {
    if video.len() != 11
        || !video
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        return Err("Invalid YouTube video ID".into());
    }
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let path = format!("/{}", uuid::Uuid::new_v4());
    let url = format!("http://{}{path}", server.server_addr());
    let html = include_str!("player.html").replace("__VIDEO_ID__", video);
    std::thread::spawn(move || {
        let deadline = std::time::Instant::now() + Duration::from_secs(12);
        while let Ok(Some(request)) =
            server.recv_timeout(deadline.saturating_duration_since(std::time::Instant::now()))
        {
            if request.url() == path && request.method() == &tiny_http::Method::Get {
                let mut reply = tiny_http::Response::from_string(html);
                reply.add_header(
                    "Content-Type: text/html; charset=utf-8"
                        .parse::<tiny_http::Header>()
                        .unwrap(),
                );
                reply.add_header(
                    "Referrer-Policy: strict-origin-when-cross-origin"
                        .parse::<tiny_http::Header>()
                        .unwrap(),
                );
                let _ = request.respond(reply);
                break;
            }
            let _ = request.respond(tiny_http::Response::empty(404));
            if std::time::Instant::now() > deadline {
                break;
            }
        }
    });
    Ok(url)
}
#[test]
fn single_video_page() {
    assert!(page("oops!").is_err());
    let url = page("test_video1").unwrap();
    let html = reqwest::blocking::get(url).unwrap().text().unwrap();
    assert!(
        html.contains("test_video1")
            && html.contains("YT.PlayerState.ENDED")
            && !html.contains("__VIDEO_ID__")
    );
}
