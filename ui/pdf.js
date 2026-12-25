// PDF.js runs only when native rasterization is unavailable. The transport
// reads requested byte ranges instead of copying an entire book through IPC.
async function portablePdf(file, size, session) {
  const pdf = await import("./pdf.min.mjs");
  if (session.closed) throw Error("Closed");
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    "./pdf.worker.min.mjs",
    location.href,
  ).href;
  class Chunks extends pdf.PDFDataRangeTransport {
    async requestDataRange(begin, end) {
      try {
        const chunks = [];
        for (let i = begin; i < end; i += 262144) {
          if (session.closed) return;
          const b64 = await cortex.pdfData(file, "range", {
            begin: i,
            end: Math.min(end, i + 262144),
          });
          const raw = atob(b64),
            bytes = new Uint8Array(raw.length);
          for (let j = 0; j < raw.length; j++) bytes[j] = raw.charCodeAt(j);
          chunks.push(bytes);
        }
        if (session.closed) return;
        if (chunks.length === 1) this.onDataRange(begin, chunks[0]);
        else {
          const combined = new Uint8Array(end - begin);
          let offset = 0;
          for (const part of chunks) {
            combined.set(part, offset);
            offset += part.length;
          }
          this.onDataRange(begin, combined);
        }
      } catch (err) {
        session.failure?.(err);
        session.loading?.destroy().catch(() => {});
      }
    }
  }
  session.loading = pdf.getDocument({
    range: new Chunks(size, new Uint8Array(0)),
    length: size,
    rangeChunkSize: 131072,
    disableStream: true,
    disableAutoFetch: true,
    isEvalSupported: false,
    maxImageSize: 24000000,
    canvasMaxAreaInBytes: 32000000,
  });
  return session.loading.promise;
}
function pdfSession() {
  return {
    closed: false,
    close() {
      if (this.closed) return;
      this.closed = true;
      this.task?.cancel();
      this.loading?.destroy().catch(() => {});
      this.task = this.loading = this.doc = null;
    },
  };
}
function pageScale(width, height, thumb) {
  return thumb
    ? 384 / Math.max(width, height)
    : Math.min(1200 / width, 3000 / height);
}
async function renderPortable(session, n, canvas, thumb) {
  const page = await session.doc.getPage(n);
  if (session.closed) return;
  try {
    const { width, height } = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: pageScale(width, height, thumb),
    });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    session.task = page.render({
      canvasContext: canvas.getContext("2d"),
      viewport,
    });
    await session.task.promise;
  } finally {
    session.task = null;
    page.cleanup();
  }
}
// One visible thumbnail at a time. The cache lives in SQLite, outside undo
// history and backup JSON. Each card retains only a small static JPEG.
let previewQueue = Promise.resolve();
function queueCover(el, file) {
  previewQueue = previewQueue
    .then(async () => {
      if (!el.isConnected || !el.getClientRects().length) return;
      let result = await cortex.pdfData(file, "thumbnail");
      if (!el.isConnected) return;
      if (!result.image) {
        const session = pdfSession(),
          canvas = document.createElement("canvas");
        el.releaseCover = () => session.close();
        try {
          session.doc = await portablePdf(file, result.size, session);
          if (session.closed) return;
          await renderPortable(session, 1, canvas, true);
          if (session.closed) return;
          result = await cortex.pdfData(file, "cache", {
            image: canvas.toDataURL("image/jpeg", 0.8),
            pages: session.doc.numPages,
            stamp: result.stamp,
          });
        } finally {
          session.close();
          canvas.width = canvas.height = 0;
          el.releaseCover = null;
        }
      }
      if (!el.isConnected) return;
      const cover = new Image();
      cover.alt = "First page";
      cover.src = result.image;
      el.replaceChildren(cover);
      el.closest(".summary").querySelector(".fileType").textContent =
        "PDF · " + result.pages + " pages";
    })
    .catch(() => {
      if (el.isConnected) el.textContent = "First page unavailable";
    });
  return previewQueue;
}
async function drawPDF(wrap, file) {
  const session = pdfSession();
  let disposed = false,
    scrollTimer,
    canvas;
  wrap.release = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(scrollTimer);
    session.close();
    if (canvas) canvas.width = canvas.height = 0;
    cortex.cancelPDF();
  };
  const meta = await cortex.pdfData(file, "info");
  if (disposed) return;
  const fallback = async () => {
    session.doc = await portablePdf(file, meta.size, session);
    return session.doc.numPages;
  };
  const count = meta.pages || (await fallback());
  if (disposed) return;
  const docs = (state.documents ??= {});
  const info = (docs[file] ??= { page: 1, zoom: 1, marks: {}, offset: 0 });
  info.pages = count;
  info.marks ??= {};
  info.zoom = +info.zoom || 1;
  wrap.classList.add("reading");
  wrap.innerHTML =
    '<div class="pdfpage"><div class="paper"><canvas></canvas></div></div><div class="pdfbar"><button title="Previous page">‹</button><input class="pageNumber" type="number" min="1" aria-label="Page"><span></span><button title="Next page">›</button></div>';
  const stage = wrap.querySelector(".paper"),
    scroller = stage.parentNode,
    [prev, next] = wrap.querySelectorAll("button"),
    bar = wrap.querySelector(".pdfbar"),
    number = bar.querySelector("input");
  canvas = stage.querySelector("canvas");
  const ink = pdfInk(wrap, stage, info);
  number.max = count;
  bar.querySelector("span").textContent = "/ " + count;
  let busy = false,
    pageNo = 0;
  const changeZoom = (by) => {
    info.zoom = Math.min(3, Math.max(0.5, info.zoom + by));
    stage.style.width = 100 * info.zoom + "%";
    stage.style.maxWidth = 1200 * info.zoom + "px";
    scale.textContent = Math.round(info.zoom * 100) + "%";
    if (by) save();
  };
  const smaller = button(bar, "", () => changeZoom(-0.25));
  icon(smaller, "minus");
  smaller.title = "Zoom out";
  const scale = button(bar, "100%", () => changeZoom(1 - info.zoom));
  scale.title = "Reset zoom";
  const larger = button(bar, "", () => changeZoom(0.25));
  icon(larger, "plus");
  larger.title = "Zoom in";
  changeZoom(0);
  scroller.onscroll = () => {
    if (busy || disposed || !stage.clientHeight) return;
    info.offset = scroller.scrollTop / stage.clientHeight;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(save, 320);
  };
  async function display(page, restore = false) {
    if (disposed || busy) return;
    const n = Math.min(count, Math.max(1, Math.round(+page || pageNo || 1)));
    if (n === pageNo) {
      number.value = n;
      return;
    }
    busy = true;
    prev.disabled = next.disabled = number.disabled = true;
    ink.loading();
    try {
      if (!session.doc) {
        try {
          const url = await cortex.pdfData(file, "page", { page: n });
          if (disposed) return;
          const img = new Image();
          img.src = url;
          await img.decode();
          if (disposed) return;
          const factor = pageScale(img.naturalWidth, img.naturalHeight, false);
          canvas.width = Math.max(1, Math.round(img.naturalWidth * factor));
          canvas.height = Math.max(1, Math.round(img.naturalHeight * factor));
          canvas
            .getContext("2d")
            .drawImage(img, 0, 0, canvas.width, canvas.height);
        } catch (error) {
          if (disposed) return;
          await fallback();
        }
      }
      if (disposed) return;
      if (session.doc) await renderPortable(session, n, canvas, false);
      if (disposed) return;
      pageNo = info.page = n;
      number.value = n;
      ink.display(n, canvas.width, canvas.height);
      scroller.scrollTop = restore
        ? Math.round(info.offset * stage.clientHeight)
        : 0;
      if (!restore) info.offset = 0;
      save();
    } catch (err) {
      if (!disposed) wrap.showError(err);
    } finally {
      busy = false;
      number.disabled = false;
      prev.disabled = pageNo === 1;
      next.disabled = pageNo === count;
    }
  }
  prev.onclick = () => display(pageNo - 1);
  next.onclick = () => display(pageNo + 1);
  number.onchange = () => display(number.value);
  number.onkeydown = (e) => {
    if (e.key === "Enter") number.blur();
  };
  const close = button(bar, "", leaveStudy);
  icon(close, "x");
  await display(info.page, true);
  close.title = "Close PDF";
}
