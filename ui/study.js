const readingTabs = new Set();
let studyMode, originalSlot;
function renderTabs() {
  const tabs = $("#cardTabs");
  tabs.replaceChildren();
  for (const id of readingTabs) {
    const c = current().cards.find((item) => item.id === id);
    if (!c) continue;
    const row = document.createElement("div");
    tabs.append(row);
    button(row, c.title || "Untitled", () =>
      cardCommand(document.getElementById(id), "tab"),
    );
    button(row, "×", () => {
      readingTabs.delete(id);
      renderTabs();
    }).title = "Close tab";
  }
  tabs.hidden = !tabs.children.length;
}
let studying = null;
function study(a, c, mode = "full") {
  if (studying) return leaveStudy();
  resetSelection();
  studying = a;
  studyMode = mode;
  if (mode === "side" || mode === "popup") {
    const pane = $("#readerPane");
    originalSlot = document.createComment("Open card");
    a.before(originalSlot);
    pane.className = mode;
    pane.hidden = false;
    pane.append(a);
    $("main").inert = $("aside").inert = true;
    pane.onclick = (e) => {
      if (e.target === pane) leaveStudy();
    };
    if (mode === "side") a.classList.add("stacked");
  } else document.body.classList.add("studyMode");
  if (!a.classList.contains("media")) a.classList.add("noteOnly");
  a.classList.add("studying");
  const bar = document.createElement("div");
  bar.className = "studyBar";
  const back = button(bar, " Board", leaveStudy);
  icon(back, "arrow-left");
  back.title = "Back to the board (Esc)";
  const title = document.createElement("strong");
  title.textContent = c.title || "Untitled";
  bar.append(title);
  if (mode === "tab") {
    readingTabs.add(c.id);
    renderTabs();
    const select = document.createElement("select");
    select.title = "Switch tab";
    for (const other of current().cards)
      if (readingTabs.has(other.id))
        select.add(new Option(other.title || "Untitled", other.id));
    select.value = c.id;
    select.onchange = () => {
      leaveStudy();
      cardCommand(document.getElementById(select.value), "tab");
    };
    if (select.options.length > 1) bar.append(select);
  }
  const layout = button(bar, "", () => {
    const below = a.classList.toggle("stacked");
    icon(layout, below ? "columns-2" : "rows-2");
    layout.title = below
      ? "Place notes beside media"
      : "Place notes below media";
  });
  icon(layout, "rows-2");
  layout.title = "Place notes below media";
  if (mode === "side") layout.hidden = true;
  const hide = button(bar, " Hide notes", () => {
    const hidden = a.classList.toggle("noNotes");
    hide.textContent = hidden ? " Show notes" : " Hide notes";
    layout.disabled = hidden;
  });
  icon(hide, "notebook-pen");
  const exit = button(bar, "", leaveStudy);
  exit.title = mode === "full" ? "Exit full screen" : "Close view";
  if (mode === "tab") {
    exit.title = "Close tab";
    exit.onclick = () => {
      readingTabs.delete(c.id);
      leaveStudy();
    };
  }
  icon(exit, "minimize-2");
  const heading = document.createElement("div");
  heading.className = "studyHeading";
  heading.textContent = "Notes";
  const n = a.querySelector("textarea"),
    toggle = a.querySelector(".preview");
  if (n.hidden) toggle.click();
  const previewBtn = button(heading, "Preview", () => {
    toggle.click();
    previewBtn.textContent = n.hidden ? "Edit" : "Preview";
  });
  const saveStatus = document.createElement("span");
  saveStatus.className = "studyStatus";
  saveStatus.textContent = $("#status").textContent;
  heading.append(saveStatus);
  a.append(bar, heading);
  if (c.sourceFile || c.file) c.lastOpened = Date.now();
  a.openReader?.();
  if (mode === "full") cortex.fullscreen(true);
  updateSites();
}
function leaveStudy() {
  if (!studying) return;
  const a = studying;
  studying = null;
  a.closeReader?.();
  a.querySelector(".studyHeading").remove();
  a.querySelector(".studyBar").remove();
  a.classList.remove("studying", "stacked", "noNotes", "noteOnly");
  if (originalSlot) {
    originalSlot.replaceWith(a);
    originalSlot = null;
    $("#readerPane").hidden = true;
    $("main").inert = $("aside").inert = false;
  }
  renderTabs();
  document.body.classList.remove("studyMode");
  if (studyMode === "full") cortex.fullscreen(false);
  updateSites();
  save();
}
