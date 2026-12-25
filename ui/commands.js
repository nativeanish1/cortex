// Board commands and the shortcuts reference use the same definitions.
const mac = /Mac/.test(navigator.platform);
const menu = $("#cardMenu");

function activeBlock() {
  const a = document.getElementById(activeId);
  return a && world.contains(a) && a.matches("article") ? a : null;
}
function focusBlock(a) {
  activeBlock()?.classList.remove("currentBlock");
  activeId = a?.id || null;
  a?.classList.add("currentBlock");
  if (displayValue("focus")) dimUnrelated();
}
function closeMenu() {
  menu.hidden = true;
  updateSites();
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    (document.querySelector("dialog[open]") || document.body).append(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    if (!ok)
      throw Error("Clipboard unavailable. Select the text and use Copy.");
  }
  activity("Copied note");
}
function sizeBlock(a, c, size) {
  checkpoint();
  Object.assign(c, size);
  a.style.width = c.w + "px";
  a.style.height = c.h + "px";
  lines();
  updateSites();
  save();
  activity("Resized node");
}
function resizeDialog(a, c) {
  const media = a.classList.contains("media");
  show(
    "Custom size",
    '<form id="resizeBlock"><label>Width <input required type="number" max="10000"></label><label>Height <input required type="number" max="10000"></label><button class="primary">Apply</button></form>',
  );
  const [width, height] = $("#resizeBlock").querySelectorAll("input");
  width.min = media ? 290 : 210;
  height.min = media ? 285 : 155;
  width.value = c.w || 292;
  height.value = c.h || 203;
  $("#resizeBlock").onsubmit = (e) => {
    e.preventDefault();
    panel.close();
    sizeBlock(a, c, { w: +width.value, h: +height.value });
  };
  width.select();
}
function manageTags(c) {
  show(
    "Manage tags",
    '<form id="tagForm"><label>Tags separated by commas</label><input maxlength="200" placeholder="Research, Lecture, Review"><button class="primary">Save</button></form>',
  );
  const input = $("#tagForm input");
  input.value = c.tags || "";
  $("#tagForm").onsubmit = (e) => {
    e.preventDefault();
    panel.close();
    checkpoint();
    c.tags = [
      ...new Set(
        input.value
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ].join(", ");
    activity("Updated tags");
    render();
  };
  input.select();
}
function moveDialog(c) {
  show(
    "Move to whiteboard",
    "<p>Moving removes this block’s connections on the current board.</p>",
  );
  for (const b of state.boards)
    if (b !== current())
      option(b.name, () => {
        panel.close();
        checkpoint();
        transferCard(c, b);
      });
  option("Move to a new board", () => {
    panel.close();
    checkpoint();
    const b = board("New board");
    state.boards.push(b);
    transferCard(c, b);
  });
}
function cardCommand(a, action) {
  closeMenu();
  const c = current().cards.find((item) => item.id === a?.id);
  if (!c) return;
  if (action === "rename") {
    const input = a.querySelector("input");
    input.focus({ preventScroll: true });
    input.select();
    return;
  }
  if (action === "copy") return copyText(noteText(c));
  if (action === "ask") return askAbout(c);
  if (action === "original") return (c.file || c.sourceFile) && saveOriginal(c);
  if (action === "reset") return sizeBlock(a, c, defaultSize(c));
  if (action === "resize") return resizeDialog(a, c);
  if (action === "tags") return manageTags(c);
  if (action === "move") return moveDialog(c);
  if (["side", "popup", "tab"].includes(action)) {
    if (c.folded) a.querySelector(".fold").click();
    return study(a, c, action);
  }
  if (action === "play") {
    if (!["video", "audio"].includes(c.kind)) return;
    if (c.folded) a.querySelector(".fold").click();
    study(a, c, "side");
    return togglePlayback(a);
  }
  if (action === "clone") {
    checkpoint();
    const clone = { ...c, id: uid(), x: c.x + 32, y: c.y + 32 };
    delete clone.journal;
    while (
      current().cards.some((item) => item.x === clone.x && item.y === clone.y)
    ) {
      clone.x += 32;
      clone.y += 32;
    }
    current().cards.push(clone);
    activity("Cloned node");
    render(true);
    focusBlock(document.getElementById(clone.id));
  } else if (action === "delete") {
    a.querySelector(".remove").onclick();
    focusBlock(null);
  } else if (action === "edit") {
    if (c.folded) a.querySelector(".fold").onclick();
    if (c.preview) a.querySelector(".preview").onclick();
    a.querySelector("textarea").focus({ preventScroll: true });
  } else if (action === "expand" && a.classList.contains("media") && c.folded) {
    a.querySelector(".fold").onclick();
    a.querySelector(".expand").onclick();
  } else if (action === "link") a.querySelector(".link").click();
  else a.querySelector("." + action).onclick();
}
function openMenu(a, x, y) {
  focusBlock(a);
  menu.replaceChildren();
  const folded = a.classList.contains("folded");
  const c = current().cards.find((item) => item.id === a.id);
  for (const [action, title, symbol] of [
    ["ask", "Ask AI about note", "sparkles"],
    ["rename", "Rename", "square-pen"],
    ["edit", "Edit note", "pencil"],
    [
      "fold",
      folded ? "Expand block" : "Collapse block",
      folded ? "chevron-right" : "chevron-down",
    ],
    ["copy", c.kind === "text" ? "Copy text" : "Copy as Markdown", "file-text"],
    ["reset", "Default size", "scan"],
    ["resize", "Custom size…", "expand"],
    ["link", "Draw connection", "link-2"],
    ["tags", "Manage tags…", "notebook-tabs"],
    ["side", "Open in side panel", "panel-right"],
    ["popup", "Open in popup", "maximize-2"],
    ["tab", "Open in new tab", "panels-top-left"],
    ...(["audio", "video"].includes(c.kind)
      ? [["play", "Play or pause", "play"]]
      : []),
    ...(c.sourceFile || c.file
      ? [["original", "Save original as…", "download"]]
      : []),
    ["move", "Move to…", "folder-tree"],
    ["clone", "Clone", "layers"],
    ["delete", "Delete", "trash-2"],
  ]) {
    const item = button(menu, title, () => cardCommand(a, action));
    item.setAttribute("role", "menuitem");
    item.dataset.action = action;
    icon(item, symbol);
    const key = document.createElement("span");
    key.textContent =
      action === "delete"
        ? "Del"
        : blockKeys[action].replace("Mod", mac ? "⌘" : "Ctrl");
    item.append(key);
    if (action === "link") {
      const row = document.createElement("div");
      row.className = "menuColors";
      colors.forEach((color, i) => {
        const swatch = button(row, "", () => {
          closeMenu();
          checkpoint();
          c.color = i;
          a.querySelector(".dot").style.background = color;
          save();
          activity("Changed node color");
        });
        swatch.title = ["Green", "Orange", "Purple", "Red", "Blue"][i];
        swatch.style.background = color;
        swatch.setAttribute("aria-pressed", String(c.color === i));
      });
      menu.append(row);
    }
  }
  menu.hidden = false;
  menu.style.left =
    Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 6)) + "px";
  menu.style.top =
    Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 6)) + "px";
  menu.firstChild.focus({ preventScroll: true });
  updateSites();
}
document.addEventListener(
  "pointerdown",
  (e) => {
    if (!menu.contains(e.target)) closeMenu();
    if (canvas.contains(e.target)) focusBlock(e.target.closest("article"));
    else if (
      !menu.contains(e.target) &&
      !panel.open &&
      !e.target.closest("#zoom,#displayMenu,#minimap")
    )
      focusBlock(null);
  },
  true,
);
world.addEventListener("focusin", (e) =>
  focusBlock(e.target.closest("article")),
);
canvas.addEventListener(
  "contextmenu",
  (e) => {
    const a = e.target.closest("article");
    if (studying || !a || e.shiftKey) return;
    e.preventDefault();
    openMenu(a, e.clientX, e.clientY);
  },
  true,
);
window.addEventListener("blur", closeMenu);
window.addEventListener("resize", closeMenu);
window.addEventListener(
  "wheel",
  (e) => {
    if (!menu.contains(e.target)) closeMenu();
  },
  true,
);
const blockKeys = {
  rename: "Shift+R",
  copy: "Mod+Shift+C",
  ask: "Shift+A",
  resize: "Shift+Z",
  reset: "Shift+0",
  tags: "Shift+T",
  move: "Shift+V",
  side: "Alt+Enter",
  popup: "Mod+Enter",
  tab: "Mod+Shift+Enter",
  original: "Mod+Shift+X",
  play: "Q",
  edit: "F2",
  fold: "F",
  clone: "Mod+D",
  delete: "Delete",
  expand: "Enter",
  preview: "M",
  dot: "C",
  link: "L",
};
function changeBoard(direction) {
  state.index =
    (state.index + state.boards.length + direction) % state.boards.length;
  render();
}
function driveShortcut(browse) {
  showBackups();
  const target = $("#destinationBackup");
  target.value = "drive";
  target.onchange().then(() => {
    if (!target.isConnected) return;
    $("#driveName").focus();
    if (browse) $("#browseDrive").click();
  });
}
const studyKeys = [
  ["Q", "Play or pause local media"],
  ["N", "Show or hide notes", ".studyBar button:nth-of-type(3)"],
  ["L", "Switch notes layout", ".studyBar button:nth-of-type(2)"],
  ["M", "Preview Markdown", ".studyHeading button"],
  ["PageUp", "Previous page"],
  ["PageDown", "Next page"],
  ["+", "Zoom in"],
  ["-", "Zoom out"],
  ["0", "Reset zoom"],
  ["P", "Pencil"],
  ["H", "Highlighter"],
  ["E", "Stroke eraser"],
  ["V", "Read and scroll"],
  ["Mod+Z", "Undo annotation"],
  ["Mod+Shift+Z", "Redo annotation"],
  ["X", "Close PDF"],
];
const actions = [
  ["Workspace", "Mod+,", "Settings", showSettings],
  ["Workspace", "Mod+/", "Keyboard shortcuts", showShortcuts],
  [
    "Workspace",
    "Mod+Shift+I",
    "Workspace files and progress",
    showTrackedFiles,
  ],
  ["Workspace", "Mod+Shift+B", "Backups & storage", showBackups],
  ["Workspace", "Mod+Shift+L", "Activity log", showActivity],
  ["Workspace", "Mod+Shift+D", "Toggle dark theme", toggleTheme],
  ["Workspace", "Mod+S", "Save and snapshot", () => backupTick(true)],
  [
    "Workspace",
    "Mod+Shift+S",
    "Create local ZIP",
    () => {
      showBackups();
      $("#destinationBackup").value = "local";
      $("#destinationBackup").onchange();
      $("#createBackup").click();
    },
  ],
  [
    "Workspace",
    "Mod+Shift+U",
    "Choose a Drive upload",
    () => driveShortcut(false),
  ],
  [
    "Workspace",
    "Mod+Shift+J",
    "Browse Drive downloads",
    () => driveShortcut(true),
  ],
  [
    "Workspace",
    "Mod+Shift+O",
    "Open project folder",
    () => cortex.backup("workspace"),
  ],
  [
    "Workspace",
    "Mod+Shift+F",
    "Open imported files",
    () => cortex.backup("attachments"),
  ],
  [
    "Workspace",
    "Mod+Shift+K",
    "Open local backups",
    () => cortex.backup("open"),
  ],
  ["Workspace", "Mod+[", "Previous whiteboard", () => changeBoard(-1)],
  ["Workspace", "Mod+]", "Next whiteboard", () => changeBoard(1)],
  [
    "Workspace",
    "Mod+Shift+E",
    "Export JSON",
    () => {
      showBackups();
      $("#exportWorkspace").click();
    },
  ],
  [
    "Workspace",
    "Mod+Shift+R",
    "Restore backup",
    () => {
      showBackups();
      $("#restoreBackup").click();
    },
  ],
  [
    "Workspace",
    "Mod+K",
    "Search cards",
    () => {
      $("aside").hidden = false;
      $("#search").focus();
    },
  ],
  ["Workspace", "Mod+\\", "Toggle sidebar", "collapse"],
  ["Workspace", "Mod+N", "New whiteboard", "create"],
  ["Workspace", "Mod+Shift+N", "New folder", "newFolder"],
  ["Workspace", "Mod+Z", "Undo", "undo"],
  ["Workspace", "Mod+Shift+Z", "Redo", "redo"],
  ["Board", "R", "Rename whiteboard", () => $("#name").select()],
  [
    "Board",
    "H",
    "Highlighter",
    () => {
      if (!drawing) $("#pen").click();
      boardTools.choose("highlighter");
    },
  ],
  [
    "Board",
    "E",
    "Stroke eraser",
    () => {
      if (!drawing) $("#pen").click();
      boardTools.choose("eraser");
    },
  ],
  ["Board", "N", "New node", "add"],
  ["Board", "S", "Select nodes", "selectCards"],
  ["Board", "V", "Pointer", "hand"],
  ["Board", "P", "Draw", "pen"],
  ["Board", "K", "Connect nodes", "connect"],
  ["Board", "W", "Add website", "website"],
  ["Board", "Y", "Add YouTube video", "youtube"],
  ["Board", "D", "Import PDF", "pdf"],
  ["Board", "I", "Import documents, images, video or audio", "importMD"],
  ["Board", "Shift+N", "New plain text field", "plainText"],
  ["Board", "G", "Board display", "boardOptions"],
  [
    "Board",
    "Shift+I",
    "Show incoming links",
    () => setDisplay("links", !displayValue("links")),
  ],
  [
    "Board",
    "Shift+U",
    "Show full folded titles",
    () => setDisplay("titles", !displayValue("titles")),
  ],
  [
    "Board",
    "Shift+B",
    "Show tags",
    () => setDisplay("tags", !displayValue("tags")),
  ],
  [
    "Board",
    "Shift+D",
    "Toggle dotted grid",
    () => setDisplay("grid", !displayValue("grid")),
  ],
  [
    "Board",
    "Shift+M",
    "Toggle minimap",
    () => setDisplay("map", !displayValue("map")),
  ],
  [
    "Board",
    "Shift+G",
    "Toggle snap to grid",
    () => setDisplay("snap", !displayValue("snap")),
  ],
  [
    "Board",
    "Shift+H",
    "Toggle alignment guides",
    () => setDisplay("guides", !displayValue("guides")),
  ],
  [
    "Board",
    "Shift+F",
    "Toggle focus mode",
    () => setDisplay("focus", !displayValue("focus")),
  ],
  ["Board", "A", "Ask board", "ai"],
  ["Board", "J", "Journal", "journal"],
  ["Board", "B", "Card library", "library"],
  ["Board", "T", "Plugins", "plugins"],
  ...Object.entries(blockKeys).map(([name, key]) => [
    "Active block",
    key,
    {
      rename: "Rename",
      copy: "Copy text or Markdown",
      ask: "Ask AI about note",
      resize: "Custom size",
      reset: "Default size",
      tags: "Manage tags",
      move: "Move to whiteboard",
      side: "Open in side panel",
      popup: "Open in popup",
      tab: "Open in new tab",
      original: "Save original attachment",
      play: "Play or pause local media",
      edit: "Edit note",
      fold: "Collapse or expand",
      clone: "Clone",
      delete: "Delete",
      expand: "Open full view",
      preview: "Toggle Markdown preview",
      dot: "Cycle color",
      link: "Start a connection",
    }[name],
    () => cardCommand(activeBlock(), name),
  ]),
  [
    "Active block",
    "Shift+F10",
    "Open block menu",
    () => {
      const a = activeBlock(),
        r = a.getBoundingClientRect();
      openMenu(a, r.left + 20, r.top + 20);
    },
  ],
  [
    "Active block",
    "Mod+Alt+Enter",
    "Collapse or expand",
    () => cardCommand(activeBlock(), "fold"),
  ],
  ["Active block", "Arrow keys", "Move by 1 unit · Shift moves 10"],
  ["Active block", "Mod+Arrow keys", "Resize by 10 units"],
  ["Active block", "Shift+right-click", "System context menu"],
  ["Active block", "Right-click", "Open block menu"],
  ["Selection", "Shift+click", "Select multiple nodes"],
  ["Selection", "Mod+G", "Group selection"],
  ["Selection", "Mod+Shift+G", "Ungroup selection"],
  ["Selection", "Delete", "Remove selection or connection"],
  ["View", "Space + drag", "Pan"],
  ["View", "+ / −", "Zoom"],
  ["View", "0", "Reset zoom"],
  ["View", "1", "Fit board"],
  ["View", "Esc", "Close or cancel"],
  ["Note editor", "Mod+Shift+C", "Copy Markdown or text"],
  ["Note editor", "Mod+Shift+E", "Export Markdown or text"],
  ...studyKeys.map(([key, title]) => ["Study mode", key, title]),
];
function showShortcuts() {
  settingsPage(
    "shortcutsTab",
    '<input type="search" id="findShortcut" placeholder="Search actions or keys" aria-label="Find shortcut"><p>Click a block to target it. Press Esc to leave text editing. Letter shortcuts are paused while typing.</p><div id="keyList"></div>',
  );
  const input = $("#findShortcut"),
    list = $("#keyList");
  input.oninput = () => {
    list.replaceChildren();
    let section = "";
    for (const [group, key, label] of actions) {
      const shown = key.replace("Mod", mac ? "Cmd" : "Ctrl");
      if (
        !(group + " " + shown + " " + label)
          .toLowerCase()
          .includes(input.value.trim().toLowerCase())
      )
        continue;
      if (group !== section) {
        const h = document.createElement("strong");
        h.textContent = section = group;
        list.append(h);
      }
      const row = document.createElement("div"),
        keys = document.createElement("kbd");
      keys.textContent = shown;
      row.append(label, keys);
      list.append(row);
    }
    if (!list.children.length) list.textContent = "No matching shortcuts.";
  };
  input.oninput();
  input.focus();
}
window.addEventListener(
  "keydown",
  (e) => {
    if (studying) {
      e.stopImmediatePropagation();
      if (e.key === "Escape") {
        leaveStudy();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        backupTick(true);
        return;
      }
    }
    if (e.isComposing || (e.altKey && e.key !== "Enter") || modal.open) return;
    if (panel.open) {
      if (
        panel.classList.contains("wide") &&
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey
      ) {
        const id = { C: "copyNote", E: "exportNote" }[e.key.toUpperCase()];
        if (id) {
          e.preventDefault();
          $("#" + id).click();
        }
      }
      return;
    }
    const editing = e.target.matches("input,textarea,select,[contenteditable]");
    if (
      !menu.hidden &&
      ["ArrowUp", "ArrowDown", "Escape", "Enter", " "].includes(e.key)
    ) {
      if (e.key === "Enter" || e.key === " ") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") closeMenu();
      else {
        const items = [...menu.querySelectorAll("button")];
        items[
          (items.indexOf(document.activeElement) +
            (e.key === "ArrowDown" ? 1 : -1) +
            items.length) %
            items.length
        ].focus();
      }
      return;
    }
    if (e.key === "Escape") {
      closeMenu();
      if (editing) e.target.blur();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    const key =
      mac && !editing && !mod && e.key === "Backspace"
        ? "Delete"
        : (mod ? "Mod+" : "") +
          (e.altKey ? "Alt+" : "") +
          (e.shiftKey ? "Shift+" : "") +
          (e.code === "Digit0" && e.shiftKey
            ? "0"
            : e.key.length === 1
              ? e.key.toUpperCase()
              : e.key);
    if (studying) {
      if (editing) return;
      if (key === "Q") {
        return togglePlayback(studying);
      }
      const cmd = studyKeys.find(
        ([binding]) => binding === (e.key === "+" || e.key === "=" ? "+" : key),
      );
      if (cmd) {
        const control = studying.querySelector(
          cmd[2] || '[title="' + cmd[1] + '"]',
        );
        if (control) {
          e.preventDefault();
          e.stopImmediatePropagation();
          control.click();
        }
      }
      return;
    }
    if (e.target.matches("video,audio") && !mod && e.key.toLowerCase() !== "q")
      return;
    if (editing && (!mod || ["Mod+Z", "Mod+Shift+Z"].includes(key))) return;
    const a = activeBlock();
    if (a && !editing && e.key.startsWith("Arrow") && !picked.size && !drag) {
      e.preventDefault();
      const c = current().cards.find((card) => card.id === a.id),
        step = e.shiftKey ? 10 : 1;
      if (mod && c.folded) return;
      if (!e.repeat) checkpoint();
      if (mod) {
        a.style.width =
          a.offsetWidth +
          10 * ((e.key === "ArrowRight") - (e.key === "ArrowLeft")) +
          "px";
        a.style.height =
          a.offsetHeight +
          10 * ((e.key === "ArrowDown") - (e.key === "ArrowUp")) +
          "px";
        c.w = a.offsetWidth;
        c.h = a.offsetHeight;
        if (!e.repeat) activity("Resized node");
        scheduleLines();
        save();
        return;
      }
      c.x += step * ((e.key === "ArrowRight") - (e.key === "ArrowLeft"));
      c.y += step * ((e.key === "ArrowDown") - (e.key === "ArrowUp"));
      a.style.left = c.x + "px";
      a.style.top = c.y + "px";
      scheduleLines();
      save();
      if (!e.repeat) activity("Moved node");
      return;
    }
    const cmd = actions.find(([, binding, , run]) => run && binding === key);
    if (
      !cmd ||
      drag ||
      (cmd[0] === "Active block" && (!a || picked.size || selectedWire))
    )
      return;
    if (!mod && !e.altKey && e.key === "Enter" && e.target.matches("button"))
      return;
    if (cmd[0] === "Active block" && editing && key !== "Mod+D") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    closeMenu();
    if (e.repeat) return;
    if (typeof cmd[3] === "string") $("#" + cmd[3]).click();
    else cmd[3]();
  },
  true,
);
