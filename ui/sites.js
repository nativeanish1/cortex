// Link cards use cached text. One native view belongs to the active reader.
const liveSites = new Map();
let sitesFrame = 0,
  previousLayout = "";
const linkQueue = [],
  pendingLinks = new Set();
let requestsRunning = 0;
function refreshLink(c) {
  if (!c.url || c.video || pendingLinks.has(c)) return;
  pendingLinks.add(c);
  linkQueue.push(c);
  pumpLinks();
}
async function pumpLinks() {
  if (!linkQueue.length || requestsRunning >= 2) return;
  requestsRunning++;
  const c = linkQueue.shift();
  const button = document.getElementById(c.id)?.querySelector(".refreshMeta");
  if (button) button.disabled = true;
  try {
    if (!state.boards.some((b) => b.cards.includes(c))) return;
    const result = await cortex.linkMetadata(c.url);
    if (
      (result.title || result.description) &&
      state.boards.some((b) => b.cards.includes(c))
    ) {
      c.webMeta = result;
      document.getElementById(c.id)?.querySelector(".summary")?.updateDetails();
      save();
    }
  } catch {
    if (button) button.title = "Summary unavailable · Retry";
  } finally {
    if (button) button.disabled = false;
    pendingLinks.delete(c);
    requestsRunning--;
    pumpLinks();
  }
}
function updateSites() {
  if (!sitesFrame && liveSites.size)
    sitesFrame = requestAnimationFrame(layoutSites);
}
function layoutSites() {
  sitesFrame = 0;
  const tab = liveSites.values().next().value;
  if (!tab || !tab.slot.isConnected) return;
  const r = tab.slot.getBoundingClientRect();
  const x = Math.max(0, Math.ceil(r.left)),
    y = Math.max(0, Math.ceil(r.top));
  const w = Math.floor(Math.min(innerWidth, r.right) - x),
    h = Math.floor(Math.min(innerHeight, r.bottom) - y);
  const visible = !document.hidden && w > 40 && h > 25;
  const layout = {
    [tab.key]: {
      url: tab.url,
      video: tab.video,
      scale: 1,
      bounds: visible ? [x, y, w, h] : null,
    },
  };
  const signature = JSON.stringify(layout);
  if (signature === previousLayout) return;
  previousLayout = signature;
  cortex.sites(layout).catch((err) => {
    if (liveSites.has(tab.id) && liveSites.get(tab.id) === tab)
      tab.wrap.showError(err);
  });
}
window.siteTitle = (key, title) => {
  const tab = liveSites.values().next().value;
  if (!tab || tab.key !== key) return;
  if (title === "Cortex:ProcessTerminated") {
    tab.wrap.showError(
      Error(
        "The webpage stopped responding. Retry or open it in your browser.",
      ),
    );
    return;
  }
  if (tab.video && title.startsWith("Cortex:YouTubeError:")) {
    tab.failure(title.slice("Cortex:YouTubeError:".length));
    return;
  }
  if (title) {
    tab.title = title;
    tab.status.textContent = title;
    tab.status.title = title;
    if (!tab.video && !tab.card.webMeta?.title)
      tab.card.webMeta = { ...tab.card.webMeta, title };
  }
};
function loadSite(wrap, c) {
  if (!studying || studying.id !== c.id) return;
  wrap.release?.();
  const controls = document.createElement("div"),
    slot = document.createElement("div");
  controls.className = "siteControls";
  slot.className = "native-site";
  const tab = {
    key: uid(),
    id: c.id,
    url: c.url,
    video: c.video,
    card: c,
    slot,
    wrap,
    status: document.createElement("span"),
  };
  liveSites.set(c.id, tab);
  const timeout = setTimeout(() => {
    if (!tab.title)
      tab.status.textContent = "Still loading · retry or open in browser";
  }, 12000);
  const observer = new ResizeObserver(updateSites);
  wrap.release = () => {
    clearTimeout(timeout);
    observer.disconnect();
    cancelAnimationFrame(sitesFrame);
    sitesFrame = 0;
    if (liveSites.get(c.id) !== tab) return;
    liveSites.delete(c.id);
    previousLayout = "";
    cortex.sites({}).catch((err) => activity(err.message, "Errors"));
  };
  tab.failure = (code) => {
    wrap.release();
    const restricted = ["101", "150"].includes(code);
    const message = document.createElement("div");
    message.className = "videoProblem";
    message.textContent =
      (restricted
        ? "The owner only allows playback outside embedded players."
        : "YouTube could not play this video.") +
      " (" +
      code +
      ")";
    wrap.replaceChildren(message);
    button(wrap, "Open on YouTube", () => cortex.browse(c.url)).className =
      "watchExternal";
    if (!restricted) button(wrap, "Retry", () => loadSite(wrap, c));
  };
  tab.status.textContent = "Loading " + new URL(c.url).hostname + "…";
  controls.append(tab.status);
  for (const [name, title, run] of [
    ["refresh-cw", "Reload website", () => loadSite(wrap, c)],
    ["external-link", "Open in browser", () => cortex.browse(c.url)],
    ["x", "Close website", leaveStudy],
  ]) {
    const btn = button(controls, "", run);
    icon(btn, name);
    btn.title = title;
  }
  wrap.replaceChildren(controls, slot);
  observer.observe(slot);
  updateSites();
}
window.addEventListener("resize", updateSites);
document.addEventListener("visibilitychange", updateSites);
