// Remote documents run in separate webviews with no Cortex initialization script
// or IPC handler. Only the active reader can own a native webview.
use crate::{Msg, Result, V};
#[cfg(target_os = "linux")]
pub fn accelerate(view: &WebView, board: bool) {
    use webkit2gtk::{CacheModel, SettingsExt, WebContextExt, WebViewExt};
    use wry::WebViewExtUnix;
    if let Some(context) = WebViewExt::context(&view.webview()) {
        context.set_cache_model(CacheModel::DocumentViewer)
    }
    if let Some(settings) = WebViewExt::settings(&view.webview()) {
        settings.set_enable_page_cache(false);
        if board {
            settings.set_enable_webgl(false);
            // Let WebKit choose the compositor for this display and GPU.
            // Forcing software compositing can leave the native window black.
        }
    }
}
#[cfg(target_os = "linux")]
use gtk::prelude::*;
use std::collections::HashMap;
use tao::event_loop::EventLoopProxy;
use wry::{WebView, WebViewBuilder};

#[cfg(target_os = "linux")]
pub type Parent = gtk::Overlay;
#[cfg(not(target_os = "linux"))]
pub type Parent = tao::window::Window;

fn allowed(s: &str) -> bool {
    reqwest::Url::parse(s).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.has_host()
            && u.username().is_empty()
            && u.password().is_none()
    })
}

pub struct Site {
    pub view: WebView,
    zoom: f64,
    #[cfg(target_os = "linux")]
    pub clip: gtk::Layout,
}
#[cfg(target_os = "linux")]
impl Drop for Site {
    fn drop(&mut self) {
        if let Some(parent) = self
            .clip
            .parent()
            .and_then(|v| v.downcast::<gtk::Overlay>().ok())
        {
            parent.remove(&self.clip)
        }
    }
}
impl Site {
    fn visible(&self, enabled: bool) -> Result<()> {
        #[cfg(target_os = "linux")]
        self.clip.set_visible(enabled);
        self.view.set_visible(enabled)?;
        Ok(())
    }
}
fn build(parent: &Parent, id: &str, url: &str, tx: EventLoopProxy<Msg>) -> Result<Site> {
    if !allowed(url) {
        return Err("Enter an HTTP or HTTPS website address.".into());
    }
    let key = id.to_owned();
    #[cfg(target_os = "linux")]
    let errors = tx.clone();
    let builder = WebViewBuilder::new()
        .with_url(url)
        .with_incognito(true)
        .with_focused(false)
        .with_navigation_handler(|dest| allowed(&dest))
        .with_new_window_req_handler(|_, _| wry::NewWindowResponse::Deny)
        .with_document_title_changed_handler(move |title| {
            let _ = tx.send_event(Msg::SiteTitle(
                key.clone(),
                title.chars().take(180).collect(),
            ));
        });
    #[cfg(target_os = "linux")]
    {
        use wry::WebViewBuilderExtUnix;
        // An overlay uses WebKit's natural page dimensions as a lower bound.
        // A windowed layout clips the child and measures independently of its contents.
        let clip = gtk::Layout::new(None::<&gtk::Adjustment>, None::<&gtk::Adjustment>);
        clip.set_halign(gtk::Align::Start);
        clip.set_valign(gtk::Align::Start);
        parent.add_overlay(&clip);
        let view = builder.build_gtk(&clip)?;
        accelerate(&view, false);
        use webkit2gtk::WebViewExt;
        use wry::WebViewExtUnix;
        let handle = id.to_owned();
        view.webview().connect_web_process_terminated(move |_, _| {
            let _ = errors.send_event(Msg::SiteTitle(
                handle.clone(),
                "Cortex:ProcessTerminated".into(),
            ));
        });
        Ok(Site {
            view,
            clip,
            zoom: 1.0,
        })
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(Site {
            view: builder.build_as_child(parent)?,
            zoom: 1.0,
        })
    }
}

pub fn sync(
    views: &mut HashMap<String, Site>,
    parent: &Parent,
    layout: &V,
    tx: &EventLoopProxy<Msg>,
) -> Result<()> {
    let items = layout.as_object().ok_or("Invalid website layout")?;
    if items.len() > 1 {
        return Err("Only one active reader is allowed".into());
    }
    views.retain(|key, _| items.contains_key(key));
    for (id, card) in items {
        let Some(rect) = card["bounds"].as_array().filter(|a| a.len() == 4) else {
            if let Some(view) = views.get(id) {
                view.visible(false)?
            }
            continue;
        };
        let [x, y, w, h] =
            [0, 1, 2, 3].map(|i| rect[i].as_i64().unwrap_or(0).clamp(0, 65535) as i32);
        if w < 1 || h < 1 {
            continue;
        }
        let view = match views.entry(id.clone()) {
            std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::hash_map::Entry::Vacant(entry) => entry.insert(build(
                parent,
                id,
                &match card["video"].as_str() {
                    Some(id) => {
                        let mut page = crate::player::page(id)?;
                        if std::env::args().any(|x| x == "--smoke-test") {
                            page.push_str("#playback-test")
                        }
                        page
                    }
                    None => card["url"].as_str().ok_or("Missing address")?.to_owned(),
                },
                tx.clone(),
            )?),
        };
        let scale = card["scale"].as_f64().unwrap_or(1.0).clamp(0.1, 5.0);
        if (view.zoom - scale).abs() > 0.001 && view.view.zoom(scale).is_ok() {
            view.zoom = scale
        }
        #[cfg(target_os = "linux")]
        {
            use wry::WebViewExtUnix;
            let widget = view.view.webview();
            view.clip.set_margin_start(x);
            view.clip.set_margin_top(y);
            view.clip.set_size_request(w, h);
            widget.set_size_request(w, h);
            widget.size_allocate(&gtk::Allocation::new(0, 0, w, h));
        }
        #[cfg(not(target_os = "linux"))]
        view.view.set_bounds(wry::Rect {
            position: wry::dpi::LogicalPosition::new(x, y).into(),
            size: wry::dpi::LogicalSize::new(w as u32, h as u32).into(),
        })?;
        view.visible(true)?;
    }
    Ok(())
}

#[test]
fn only_web_pages() {
    assert!(allowed("https://example.com/a"));
    assert!(!allowed("file:///tmp/test"));
    assert!(!allowed("cortex://localhost/"));
    assert!(!allowed("javascript:alert(1)"));
}

// Only the head of the document is needed for link cards. No scripts, images,
// cookies or embedded resources are loaded by this request.
pub fn metadata(url: &str) -> Result<V> {
    use std::io::Read;
    if !allowed(url) {
        return Err("Invalid website address".into());
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .redirect(reqwest::redirect::Policy::limited(4))
        .user_agent("Cortex link preview")
        .build()?;
    let mut res = client
        .get(url)
        .header("Accept", "text/html,application/xhtml+xml")
        .send()?
        .error_for_status()?;
    if let Some(mime) = res
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        && !mime.starts_with("text/html")
        && !mime.starts_with("application/xhtml+xml")
    {
        return Err("No website metadata".into());
    }
    let mut buf = Vec::new();
    let mut part = [0; 8192];
    while buf.len() < 192 * 1024 {
        let n = res.read(&mut part)?;
        if n == 0 {
            break;
        }
        let start = buf.len().saturating_sub(7);
        buf.extend_from_slice(&part[..n]);
        if buf[start..]
            .windows(7)
            .any(|s| s.eq_ignore_ascii_case(b"</head>"))
        {
            break;
        }
    }
    Ok(extract(&String::from_utf8_lossy(&buf)))
}
fn extract(html: &str) -> V {
    use scraper::{Html, Selector};
    let doc = Html::parse_document(html);
    let value = |sel: &str, attr: bool, max: usize| {
        let selector = Selector::parse(sel).unwrap();
        doc.select(&selector).find_map(|el| {
            let raw = if attr {
                el.attr("content")?.to_string()
            } else {
                el.text().collect()
            };
            let text = raw.split_whitespace().collect::<Vec<_>>().join(" ");
            (!text.is_empty()).then(|| text.chars().take(max).collect::<String>())
        })
    };
    let title = value("head meta[property='og:title' i]", true, 180)
        .or_else(|| value("head title", false, 180));
    let description = value(
        "head meta[name='description' i], head meta[property='og:description' i]",
        true,
        360,
    );
    crate::json!({"title":title,"description":description})
}
#[test]
fn website_card_metadata() {
    let meta = extract(
        r#"<head><title>Page &amp; title</title><meta content="Text &amp; more" name="description"><script>throw false</script></head>"#,
    );
    assert_eq!(meta["title"], "Page & title");
    assert_eq!(meta["description"], "Text & more");
    assert!(metadata("file:///tmp/document").is_err());
}
