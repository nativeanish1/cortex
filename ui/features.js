const panel = document.querySelector("#panel"),
  content = document.querySelector("#content");
const md = markdownit({ html: false, linkify: true, breaks: true }).disable(
  "image",
);
const icon = (el, name) => {
  el.style.setProperty("--icon", 'url("icons/' + name + '.svg")');
  el.classList.add("icon");
};
let drawing = false;
function show(title, body = "") {
  panel.className = "";
  content.innerHTML = "<h3></h3>" + body;
  content.querySelector("h3").textContent = title;
  panel.showModal();
}
function button(parent, title, fn) {
  const el = document.createElement("button");
  el.textContent = title;
  el.onclick = fn;
  parent.append(el);
  return el;
}
function preview(el, source) {
  el.innerHTML = md.render(source);
  if (state.tasks !== false)
    for (const li of el.querySelectorAll("li")) {
      const t = li.firstChild;
      if (t?.nodeType === 3)
        t.data = t.data.replace(/^\[ \] /, "☐ ").replace(/^\[x\] /i, "☑ ");
    }
  el.onclick = (e) => {
    const a = e.target.closest("a");
    if (a) {
      e.preventDefault();
      cortex.browse(a.href);
    }
  };
}
function full(c) {
  const plain = c.kind === "text",
    label = plain ? "Plain text" : "Markdown note";
  show(
    label,
    '<input id="heading" placeholder="Title"><div class="split"><textarea id="source" placeholder="Write Markdown…"></textarea><div class="md"></div></div>',
  );
  panel.className = "wide";
  const src = $("#source"),
    out = $("#panel .md");
  bind($("#heading"), c, "title");
  bind(src, c, "body");
  if (plain) src.placeholder = "Write plain text…";
  const refresh = () => {
    notePreview(out, c);
    $("#panel h3").textContent =
      label +
      (state.words
        ? " · " + (c.body.match(/\S+/g) || []).length + " words"
        : "");
  };
  src.addEventListener("input", refresh);
  refresh();
  button(content, plain ? "Copy text" : "Copy Markdown", () =>
    copyText(noteText(c)),
  ).id = "copyNote";
  button(content, plain ? "Export .txt" : "Export .md", async () => {
    if (await cortex.markdown(c.title, noteText(c), plain))
      activity("Exported " + label, "Storage");
  }).id = "exportNote";
  panel.addEventListener("close", render, { once: true });
  src.focus();
}
function decorate(a, c) {
  const area = a.querySelector("textarea"),
    toggle = a.querySelector(".preview"),
    expand = a.querySelector(".expand");
  for (const [cls, name] of Object.entries({
    handle: "grip-vertical",
    link: "link-2",
    remove: "x",
  }))
    icon(a.querySelector("." + cls), name);
  area.placeholder =
    c.kind === "text" ? "Write plain text…" : "Write Markdown…";
  if (c.kind === "text") toggle.title = "Plain text preview";
  icon(toggle, "book-open");
  icon(expand, "maximize-2");
  expand.onclick = () => full(c);
  const out = document.createElement("div");
  out.className = "md";
  a.append(out);
  function mode() {
    area.hidden = !!c.preview;
    out.hidden = !c.preview;
    toggle.classList.toggle("active", !!c.preview);
    if (c.preview) notePreview(out, c);
  }
  toggle.onclick = () => {
    c.preview = !c.preview;
    mode();
    save();
    if (!c.preview) area.focus();
  };
  out.ondblclick = toggle.onclick;
  mode();
  if (!c.url && !c.file && !attachmentKinds.includes(c.kind)) return;
  a.classList.add("media");
  icon(expand, "fullscreen");
  expand.title = "Full screen with notes";
  expand.onclick = () => study(a, c);
  const note = button(a.querySelector(".bar"), "", () => full(c));
  icon(note, "notebook-pen");
  note.title = "Open Markdown note";

  showSummary(a, c);
  a.openReader = () => openReader(a, c);
  a.closeReader = () => showSummary(a, c);
  if (c.url) {
    const open = button(a.querySelector(".bar"), " ", () =>
      cortex.browse(c.url),
    );
    icon(open, "external-link");
    open.title = "Open in browser";
  }
}
function youtubeId(u) {
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  const id =
    host === "youtu.be"
      ? u.pathname.slice(1)
      : ["youtube.com", "youtube-nocookie.com"].includes(host)
        ? u.searchParams.get("v") ||
          u.pathname.match(/^\/(shorts|embed|live)\/([^/]+)/)?.[2]
        : null;
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}
function webCard(video) {
  show(
    video ? "Add YouTube video" : "Add website",
    '<form id="urlForm"><input id="url" placeholder="https://…" required><input id="caption" placeholder="Card title (optional)"><p>Cortex fetches a link summary. Open the reader to load the website or video.</p><button class="primary">Add to board</button></form>',
  );
  $("#url").focus();
  $("#urlForm").onsubmit = (e) => {
    e.preventDefault();
    try {
      const raw = $("#url").value.trim(),
        u = new URL(raw.includes("://") ? raw : "https://" + raw);
      if (!["http:", "https:"].includes(u.protocol) || u.username || u.password)
        throw Error();
      const host = u.hostname.replace(/^(www\.|m\.)/, "");
      const yt = youtubeId(u);
      if (video && !yt) throw Error();
      panel.close();
      add(
        undefined,
        undefined,
        $("#caption").value.trim() || (yt ? "YouTube video" : host),
        "",
        { url: u.href, video: yt, w: 410, h: 410 },
      );
    } catch {
      $("#urlForm p").textContent = video
        ? "Enter a YouTube watch, Shorts or youtu.be link."
        : "Enter a valid web address.";
    }
  };
}
function plugins() {
  show("Plugins", "<p>Markdown extensions</p>");
  for (const [key, name, def] of [
    ["tasks", "Render task lists", true],
    ["words", "Word count in expanded notes", false],
  ]) {
    const row = document.createElement("label"),
      box = document.createElement("input");
    box.type = "checkbox";
    box.checked = state[key] ?? def;
    box.onchange = () => {
      state[key] = box.checked;
      render();
    };
    row.append(box, name);
    content.append(row);
  }
  const h = document.createElement("h4");
  h.textContent = "Template plugins";
  content.append(h);
  const list = (state.templates ??= [
    {
      name: "Reading notes",
      body: "## Summary\n\n## Key ideas\n- \n\n## Questions\n- [ ] ",
    },
  ]);
  for (const t of list) {
    const row = document.createElement("div");
    content.append(row);
    button(row, "＋ " + t.name, () => {
      panel.close();
      add(undefined, undefined, t.name, t.body);
    });
    button(row, "Remove", () => {
      list.splice(list.indexOf(t), 1);
      save();
      plugins();
    });
  }
  button(content, "Import template (.json)", async () => {
    const file = await cortex.template();
    if (!file) return;
    try {
      const { name, body } = JSON.parse(file.body);
      if (typeof name !== "string" || !name.trim() || typeof body !== "string")
        throw Error();
      list.push({ name, body, sourceFile: file.sourceFile });
      activity("Imported template into Attachments", "Storage");
      save();
      plugins();
    } catch {
      $("#panel p").textContent = "Expected JSON with name and body strings.";
    }
  }).className = "primary";
}
window.addEventListener("cortexReady", () => {
  for (const [id, name] of Object.entries({
    ai: "sparkles",
    add: "plus",
    collapse: "panel-left",
    hand: "mouse-pointer-2",
    note: "file-pen-line",
    website: "globe",
    youtube: "video",
    pdf: "file-text",
    pen: "pencil",
    importMD: "file-up",
    library: "library",
    journal: "calendar-days",
    chat: "sparkles",
    plugins: "blocks",
    settings: "settings",
  }))
    icon($("#" + id), name);
  for (const [id, name] of Object.entries({
    undo: "undo-2",
    redo: "redo-2",
    minus: "minus",
    plus: "plus",
  })) {
    const el = $("#" + id);
    el.textContent = "";
    icon(el, name);
    el.title ||= id === "plus" ? "Zoom in" : "Zoom out";
  }
  $("#brand").onclick = () => {
    show(
      "Cortex",
      `<img class="appIcon" width="76" height="76" src="cortex.svg" alt="">
      <p class="version">Version ${cortex.version}</p>
      <p class="byline">Created by <strong>Anish Gupta</strong></p>
      <div class="contacts">
        <button id="authorEmail">hey@guptaanish.com.np</button>
        <button id="authorSite">guptaanish.com.np</button>
      </div>`,
    );
    panel.className = "about";
    workspaceDetails(content);
    if (cortex.workspace.source) {
      const box = document.createElement("div");
      box.className = "workspaceDetails";
      box.innerHTML = "<strong>Cortex source folder</strong><code></code>";
      box.querySelector("code").textContent = cortex.workspace.source;
      icon(
        button(box, "Open source folder", () => cortex.backup("source")),
        "folder-open",
      );
      content.append(box);
    }
    icon($("#authorEmail"), "mail");
    icon($("#authorSite"), "globe");
    $("#authorEmail").onclick = () => cortex.contact();
    $("#authorSite").onclick = () => cortex.browse("https://guptaanish.com.np");
  };
  $(".dismiss").onclick = () => panel.close();
  $("#collapse").onclick = () => $("aside").toggleAttribute("hidden");
  $("#note").onclick = () => add();
  $("#chat").onclick = () => $("#ai").click();
  $("#website").onclick = () => webCard(false);
  $("#youtube").onclick = () => webCard(true);
  $("#plugins").onclick = plugins;
  $("#pdf").onclick = async () => {
    const doc = await cortex.pdf();
    if (doc)
      add(undefined, undefined, doc.title, "", {
        file: doc.file,
        w: 420,
        h: 530,
      });
  };
  $("#plainText").onclick = () =>
    add(undefined, undefined, "", "", { kind: "text" });
  $("#importMD").onclick = async () => {
    for (const item of await cortex.importFiles()) importResource(item);
  };
  $("#library").onclick = () => {
    show("Card library");
    for (const b of state.boards)
      for (const c of b.cards)
        button(content, b.name + "  /  " + (c.title || "Untitled"), () =>
          full(c),
        ).className = "row";
  };
  $("#journal").onclick = () => {
    const today = new Date().toLocaleDateString("sv-SE");
    const existing = state.boards
      .flatMap((b) => b.cards)
      .find((c) => c.journal === today);
    if (existing) return full(existing);
    add(undefined, undefined, today, "", { journal: today });
    full(current().cards.at(-1));
  };
  const tool = (on) => {
    drawing = on;
    canvas.toggleAttribute("data-inking", on);
    boardDrawing(on);
    $("#hand").classList.toggle("active", !on);
    $("#pen").classList.toggle("active", on);
    canvas.style.cursor = on ? "crosshair" : "grab";
  };
  $("#pen").onclick = () => tool(!drawing);
  $("#hand").onclick = () => tool(false);
  tool(false);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") tool(false);
  });
});
function bindFold(article, c) {
  const toggle = article.querySelector(".fold");
  const title = article.querySelector("input");
  const caption = document.createElement("div");
  caption.className = "foldTitle";
  caption.textContent = c.title || "Untitled";
  caption.onclick = () => {
    title.focus();
    title.select();
  };
  title.after(caption);
  title.addEventListener("input", () => {
    caption.textContent = c.title || "Untitled";
    renderTabs();
  });
  title.addEventListener("blur", () => {
    if (c.folded) scheduleLines();
  });
  title.addEventListener("focus", () => {
    if (c.folded) scheduleLines();
  });
  const incoming = button(article.querySelector(".bar"), "", null);
  incoming.hidden = true;
  incoming.className = "incoming";
  incoming.title = "Incoming links";
  function apply() {
    article.classList.toggle("folded", !!c.folded);
    toggle.title = (c.folded ? "Expand block" : "Collapse block") + " (F)";
    toggle.setAttribute("aria-expanded", String(!c.folded));
    icon(toggle, c.folded ? "chevron-right" : "chevron-down");
  }
  apply();
  const grip = document.createElement("div");
  grip.className = "heightGrip";
  grip.title = "Drag up or down to resize";
  article.append(grip);
  grip.onpointerdown = (e) => {
    if (e.button !== 0 || studying || drag || c.folded) return;
    e.preventDefault();
    e.stopPropagation();
    checkpoint();
    drag = {
      resize: article,
      c,
      pointerId: e.pointerId,
      top: e.clientY,
      height: article.offsetHeight,
    };
    grip.setPointerCapture(e.pointerId);
  };
  toggle.onclick = () => {
    checkpoint();
    c.folded = !c.folded;
    apply();
    if (c.folded) article.querySelector("video,audio")?.pause();
    activity(c.folded ? "Collapsed node" : "Expanded node");
    lines();
    updateSites();
    save();
  };
}
