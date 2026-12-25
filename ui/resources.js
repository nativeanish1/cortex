const attachmentKinds = ["docx", "image", "audio", "video"];
function defaultSize(c) {
  if (c.file || c.kind === "docx") return { w: 420, h: 530 };
  if (c.kind === "audio") return { w: 390, h: 285 };
  if (c.kind === "video" || c.kind === "image") return { w: 460, h: 420 };
  if (c.url) return { w: 410, h: 410 };
  return { w: 292, h: 203 };
}
function importResource(item, x, y) {
  const { error, kind, sourceFile, file, title, body = "" } = item;
  if (error) {
    activity("Import failed · " + error, "Errors");
    alert(error);
    return;
  }
  if (file || attachmentKinds.includes(kind)) {
    add(x, y, title, "", { file, kind, sourceFile, ...defaultSize(item) });
    return;
  }
  const heading = kind === "markdown" && body.match(/^# (.+)\r?\n/);
  add(
    x,
    y,
    heading?.[1]?.trim() || title || "Note",
    heading ? body.slice(heading[0].length).replace(/^\r?\n/, "") : body,
    { kind, sourceFile, preview: kind !== "text" },
  );
}
function noteText(c) {
  return c.kind === "text"
    ? c.body
    : [c.title ? "# " + c.title : "", c.url, c.body]
        .filter(Boolean)
        .join("\n\n");
}
function notePreview(out, c) {
  out.classList.toggle("literal", c.kind === "text");
  if (c.kind === "text") out.textContent = c.body;
  else preview(out, c.body);
}
// Only translate known WordprocessingML elements. Never insert package markup,
// fetch external relationships or execute field codes.
function renderWord(page, doc) {
  function parse(xml) {
    if (/<!DOCTYPE/i.test(xml)) throw Error("Unsupported XML declaration");
    const result = new DOMParser().parseFromString(xml, "application/xml");
    if (result.getElementsByTagName("parsererror").length)
      throw Error("Invalid Word document");
    return result;
  }
  const images = new Map();
  if (doc.rels)
    for (const rel of parse(doc.rels).getElementsByTagNameNS(
      "*",
      "Relationship",
    )) {
      const path = rel.getAttribute("Target")?.replace(/^\/word\//, "");
      if (
        rel.getAttribute("TargetMode") !== "External" &&
        Object.hasOwn(doc.images, path)
      )
        images.set(rel.getAttribute("Id"), doc.images[path]);
    }
  const attr = (node, name) =>
    Array.from(node?.attributes || []).find((a) => a.localName === name)?.value;
  const child = (node, name) =>
    Array.from(node?.children || []).find((x) => x.localName === name);
  function visit(node, parent, depth = 0) {
    if (depth > 80) return;
    const tag = node.localName;
    if (tag === "t") {
      parent.append(node.textContent);
      return;
    }
    if (tag === "tab") {
      parent.append("\t");
      return;
    }
    if (tag === "blip") {
      const url = images.get(attr(node, "embed"));
      if (url) {
        const img = new Image();
        img.src = url;
        img.alt = "Embedded image";
        parent.append(img);
      }
      return;
    }
    if (
      ["del", "instrText", "fallback", "Fallback", "pPr", "rPr"].includes(tag)
    )
      return;
    let el;
    if (tag === "p") {
      const props = child(node, "pPr");
      const style = attr(child(props, "pStyle"), "val") || "";
      const level = style.match(/^Heading([1-6])$/i)?.[1];
      el = document.createElement(
        level ? "h" + level : style === "Title" ? "h1" : "p",
      );
      if (child(props, "numPr") || /^List(Bullet|Number)/.test(style))
        el.append("• ");
    } else if (tag === "r") {
      const props = child(node, "rPr");
      el = document.createElement("span");
      const on = (name) =>
        child(props, name) &&
        !["false", "0", "none", "off"].includes(
          attr(child(props, name), "val"),
        );
      if (on("b")) el.style.fontWeight = "bold";
      if (on("i")) el.style.fontStyle = "italic";
      if (on("u")) el.style.textDecoration = "underline";
    } else {
      const tags = { tbl: "table", tr: "tr", tc: "td", br: "br", cr: "br" };
      if (Object.hasOwn(tags, tag)) el = document.createElement(tags[tag]);
    }
    if (el) parent.append(el);
    for (const n of node.children) visit(n, el || parent, depth + 1);
  }
  const body = parse(doc.body).getElementsByTagNameNS("*", "body")[0];
  if (!body) throw Error("Missing document body");
  visit(body, page);
}
const visiblePreviews = new IntersectionObserver((entries) => {
  for (const entry of entries)
    if (entry.isIntersecting) {
      const el = entry.target;
      visiblePreviews.unobserve(el);
      if (el.isConnected) el.loadPreview?.();
    }
});
function previewWhenVisible(wrap, fn) {
  wrap.loadPreview = () => {
    wrap.loadPreview = null;
    visiblePreviews.unobserve(wrap);
    wrap.previewReady = fn();
  };
  visiblePreviews.observe(wrap);
}
function releasePreviews() {
  for (const wrap of world.querySelectorAll(".embed")) {
    releaseEmbed(wrap);
  }
}
async function saveOriginal(c) {
  if (await cortex.saveOriginal(c.sourceFile || c.file))
    activity("Saved a copy of the original file", "Storage");
}
async function mountResource(wrap, c) {
  const page = document.createElement("div");
  page.className = "resourcePage";
  const controls = document.createElement("div");
  controls.className = "resourceBar";
  wrap.classList.add("resource");
  wrap.append(page, controls);
  const type = document.createElement("span");
  type.textContent = c.sourceFile?.split(".").pop().toUpperCase() || "File";
  controls.append(type);
  const tool = (name, title, fn) => {
    const el = button(controls, "", fn);
    icon(el, name);
    el.title = title;
    return el;
  };
  const playable = ["audio", "video"].includes(c.kind);
  const sheet = document.createElement("div");
  if (!playable) {
    sheet.className = c.kind === "docx" ? "wordPage" : "imagePage";
    page.append(sheet);
    let scale = 1;
    const reading =
      c.kind === "docx" ? (c.reading ??= { scroll: 0, zoom: 1 }) : null;
    let scrollTimer;
    if (reading) {
      wrap.release = () => {
        clearTimeout(scrollTimer);
        page.onscroll = null;
      };
      wrap.resume = async () => {
        reading.heading =
          sheet.querySelector("h1,h2")?.textContent.slice(0, 150) || "";
        reading.excerpt =
          sheet.querySelector("p")?.textContent.slice(0, 200) || "";
        scale = Math.max(0.5, Math.min(4, +reading.zoom || 1));
        zoom(null);
        await Promise.all(
          [...sheet.querySelectorAll("img")].map((img) =>
            img.decode().catch(() => {}),
          ),
        );
        if (!wrap.isConnected) return;
        page.scrollTop =
          (reading.scroll || 0) * (page.scrollHeight - page.clientHeight);
        page.onscroll = () => {
          const distance = page.scrollHeight - page.clientHeight;
          if (distance <= 0) return;
          reading.scroll = Math.min(1, Math.max(0, page.scrollTop / distance));
          clearTimeout(scrollTimer);
          scrollTimer = setTimeout(save, 400);
        };
      };
    }
    const zoom = (delta) => {
      if (delta !== null)
        scale = delta ? Math.max(0.5, Math.min(4, scale + delta)) : 1;
      if (reading && delta !== null) {
        reading.zoom = scale;
        save();
      }
      sheet.style.width = scale * 100 + "%";
      if (c.kind === "image") sheet.style.height = scale * 100 + "%";
      else sheet.style.fontSize = scale * 100 + "%";
      reset.textContent = Math.round(scale * 100) + "%";
    };
    tool("minus", "Zoom out", () => zoom(-0.25));
    const reset = button(controls, "100%", () => zoom(0));
    reset.title = "Reset zoom";
    tool("plus", "Zoom in", () => zoom(0.25));
  }
  tool("download", "Save original as…", () => saveOriginal(c));
  function fail(message) {
    if (!wrap.isConnected) return;
    page.textContent = message;
    page.classList.add("resourceError");
    activity("Preview failed · " + message, "Errors");
  }
  try {
    if (playable) {
      const url = await cortex.playMedia(c.sourceFile);
      if (!wrap.isConnected) {
        cortex.releaseMedia(url);
        return;
      }
      const player = document.createElement(c.kind);
      player.controls = true;
      player.preload = "metadata";
      player.playsInline = true;
      player.onerror = () =>
        fail(
          "Playback unavailable. Check your system codecs or save a copy to play externally.",
        );
      player.onloadedmetadata = () => {
        if (c.position > 0 && c.position < player.duration)
          player.currentTime = c.position;
      };
      player.onpause = () => {
        if (!wrap.isConnected) return;
        c.position = player.ended ? 0 : player.currentTime;
        save();
      };
      page.classList.add("playerPage");
      page.append(player);
      player.src = url;
      wrap.release = () => {
        if (player.readyState)
          c.position = player.ended ? 0 : player.currentTime;
        player.onerror = player.onpause = null;
        player.pause();
        player.removeAttribute("src");
        player.load();
        cortex.releaseMedia(url);
      };
    } else if (c.kind === "image") {
      const img = new Image();
      img.alt = c.title;
      img.onerror = () =>
        fail(
          "Cannot display this image. Save the original to open it externally.",
        );
      img.src = await cortex.readImage(c.sourceFile);
      sheet.append(img);
    } else {
      const doc = await cortex.word(c.sourceFile);
      if (wrap.isConnected) {
        renderWord(sheet, doc);
        await wrap.resume();
      }
    }
  } catch (err) {
    fail(err.message);
  }
}

async function togglePlayback(a) {
  const wrap = a.querySelector(".embed");
  if (!wrap) return;
  wrap.loadPreview?.();
  if (!wrap.querySelector("video,audio")) await wrap.previewReady;
  const player = wrap.querySelector("video,audio");
  if (!player || !player.isConnected) return;
  if (!player.paused) return player.pause();
  try {
    await player.play();
  } catch (err) {
    if (err.name !== "AbortError" && player.isConnected)
      activity("Playback failed · " + err.message, "Errors");
  }
}

function progressLabel(c) {
  if (c.file) {
    const info = state.documents?.[c.file];
    return info?.page
      ? "Page " + info.page + (info.pages ? " of " + info.pages : "")
      : "";
  }
  if (c.kind === "docx" && c.reading)
    return Math.round(c.reading.scroll * 100) + "% read";
  if (["audio", "video"].includes(c.kind) && c.position > 0)
    return (
      Math.floor(c.position / 60) +
      ":" +
      String(Math.floor(c.position % 60)).padStart(2, "0")
    );
  return "";
}
function releaseEmbed(wrap) {
  if (!wrap) return;
  visiblePreviews.unobserve(wrap);
  wrap.querySelector(".cover")?.releaseCover?.();
  wrap.release?.();
  wrap.release = null;
  wrap.replaceChildren();
}
function showSummary(a, c) {
  const prev = a.querySelector(".embed");
  releaseEmbed(prev);
  const wrap = document.createElement("div");
  wrap.className = "embed summary";
  if (prev) prev.replaceWith(wrap);
  else a.querySelector("textarea").before(wrap);
  const kind = c.file
    ? "PDF"
    : c.video
      ? "YouTube"
      : c.url
        ? new URL(c.url).hostname
        : c.sourceFile?.split(".").pop().toUpperCase() || "File";
  const type = document.createElement("div");
  type.className = "fileType";
  type.textContent = kind;
  icon(
    type,
    c.file || c.kind === "docx"
      ? "file-text"
      : c.video || c.kind === "video"
        ? "monitor-play"
        : c.url
          ? "globe"
          : c.kind === "audio"
            ? "play"
            : "file-text",
  );
  wrap.append(type);
  const open = () => study(a, c, "side");
  if (c.file || c.kind === "image") {
    const cover = button(wrap, "", open);
    cover.className = "cover";
    cover.title = "Read in side panel";
    previewWhenVisible(wrap, async () => {
      if (c.file) return queueCover(cover, c.file);
      try {
        const img = new Image();
        img.alt = c.title;
        img.src = await cortex.readImage(c.sourceFile);
        await img.decode();
        if (cover.isConnected) cover.replaceChildren(img);
      } catch {
        cover.textContent = "Image unavailable";
      }
    });
  } else {
    const info = document.createElement("div");
    info.className = "summaryText";
    const title = document.createElement("strong"),
      description = document.createElement("div");
    info.append(title, description);
    wrap.append(info);
    wrap.updateDetails = () => {
      title.textContent =
        c.webMeta?.title || c.reading?.heading || c.title || kind;
      description.textContent = c.url
        ? c.webMeta?.description || c.url
        : c.reading?.excerpt || c.sourceFile?.split(/[\\/]/).pop() || "";
    };
    wrap.updateDetails();
    if (c.url && !c.video) {
      const refresh = button(wrap, "", () => refreshLink(c));
      refresh.className = "refreshMeta";
      refresh.title = "Refresh webpage metadata";
      icon(refresh, "refresh-cw");
    }
  }
  const controls = document.createElement("div");
  controls.className = "openActions";
  wrap.append(controls);
  const progress = progressLabel(c);
  const side = button(
    controls,
    progress ? "Resume · " + progress : "Open in side panel",
    open,
  );
  side.className = "loadMedia";
  icon(side, "panel-right");
  const fullView = button(controls, "", () => study(a, c));
  fullView.title = "Open full screen";
  icon(fullView, "fullscreen");
}
function openReader(a, c) {
  const previous = a.querySelector(".embed");
  if (!previous) return;
  releaseEmbed(previous);
  const wrap = document.createElement("div");
  wrap.className = "embed";
  previous.replaceWith(wrap);
  wrap.showError = (err) => {
    if (!wrap.isConnected) return;
    releaseEmbed(wrap);
    wrap.className = "embed resourceError";
    const message = document.createElement("span");
    message.textContent = err?.message || "Unable to open this resource.";
    wrap.append(message);
    button(wrap, "Retry", () => openReader(a, c));
    if (c.url) button(wrap, "Open in browser", () => cortex.browse(c.url));
    activity("Reader error · " + message.textContent, "Errors");
  };
  if (c.file) {
    wrap.textContent = "Opening PDF…";
    wrap.previewReady = drawPDF(wrap, c.file).catch(wrap.showError);
  } else if (c.url) loadSite(wrap, c);
  else wrap.previewReady = mountResource(wrap, c);
}
