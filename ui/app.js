const $ = (s) => document.querySelector(s),
  uid = () =>
    crypto.randomUUID?.() ||
    Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
const colors = ["#52ae90", "#eeaa4d", "#a992dc", "#eb8177", "#67a1df"];
const card = (x, y, title = "", body = "", color = 0) => ({
  x,
  y,
  title,
  body,
  color,
  id: uid(),
});
const board = (name) => ({ name, cards: [], edges: [], x: 0, y: 0, z: 1 });
const welcome = board("First ideas");
welcome.cards = [
  card(
    60,
    180,
    "Start with a question",
    "What would you like to explore? Click here to edit, or double-click the canvas to add a card.",
  ),
  card(
    440,
    55,
    "Connect two ideas",
    "Drag a blue edge dot to another card, or click the link icon and then the destination card.",
    1,
  ),
  card(
    440,
    310,
    "Explore with AI",
    "Choose Ask board to work with a local Ollama model or your own OpenAI key.",
    2,
  ),
];
welcome.edges = welcome.cards.slice(1).map((c) => [welcome.cards[0].id, c.id]);
let state = {
    boards: [welcome],
    index: 0,
  },
  past = [],
  future = [],
  link = null,
  drag = null,
  timer;
const current = () => state.boards[state.index],
  canvas = $("section"),
  world = $("#world"),
  svg = $("#inkLayer"),
  connectors = $("#connectors");
let revision = 0;
async function save() {
  if (!cortex.ready) return;
  const tick = ++revision;
  const ok = await cortex.save(JSON.stringify(state));
  if (tick !== revision) return;
  activity(
    ok ? "Saved locally" : "Local save failed",
    ok ? "Storage" : "Errors",
  );
  $("#status").textContent = ok
    ? "✓  Saved locally"
    : "Save failed — export now";
  if ($(".studyStatus"))
    $(".studyStatus").textContent = $("#status").textContent;
  $("#undo").disabled = !past.length;
  $("#redo").disabled = !future.length;
}
function checkpoint() {
  past.push(JSON.stringify(state));
  let size = past.reduce((n, x) => n + x.length, 0);
  while (past.length > 1 && (past.length > 60 || size > 6 * 1024 * 1024))
    size -= past.shift().length;
  future = [];
}
function historyMove(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(state));
  const preferences = state.brushes,
    theme = state.theme;
  state = JSON.parse(from.pop());
  activity(from === past ? "Undid change" : "Redid change");
  state.brushes = preferences;
  state.theme = theme;
  render();
}
$("#undo").onclick = () => historyMove(past, future);
$("#redo").onclick = () => historyMove(future, past);
function bind(input, obj, k) {
  input.value = obj[k];
  input.onfocus = () => {
    input.loggedEdit = false;
    input.onbeforeinput = () => {
      checkpoint();
      input.onbeforeinput = null;
    };
  };
  input.oninput = () => {
    if (!input.loggedEdit) {
      activity(
        k === "name"
          ? "Renamed board"
          : k === "title"
            ? "Edited node title"
            : "Edited node text",
      );
      input.loggedEdit = true;
    }
    obj[k] = input.value;
    if (k === "name" || $("#search").value) sidebar();
    clearTimeout(timer);
    timer = setTimeout(save, 180);
  };
}

function sidebar() {
  const nav = $("nav"),
    q = $("#search").value.trim().toLowerCase();
  nav.replaceChildren();
  if (!q) return tree(nav);
  state.boards.forEach((b, i) => {
    for (const c of b.cards.filter((c) =>
      (c.title + " " + c.body + " " + (c.url || "") + " " + (c.tags || ""))
        .toLowerCase()
        .includes(q),
    )) {
      const btn = document.createElement("button");
      btn.textContent = c.title || c.body || "Untitled";
      if (state.index === i) btn.className = "active";
      btn.onclick = () => {
        state.index = i;
        if (c) {
          b.z = 1;
          b.x = canvas.clientWidth / 2 - c.x - (c.w || 292) / 2;
          b.y = canvas.clientHeight / 2 - c.y - (c.h || 203) / 2;
        }
        render();
        if (c)
          document
            .getElementById(c.id)
            .querySelector("input")
            .focus({ preventScroll: true });
      };
      nav.append(btn);
    }
  });
  if (!nav.children.length) nav.textContent = "No matching cards";
}
$("#search").oninput = sidebar;
$("#create").onclick = () => newBoard();
$("#newFolder").onclick = () => newFolder();
icon($("#newFolder"), "folder-plus");
icon($("#create"), "plus");
let painting = 0,
  inkDirty = true;
function scheduleInk() {
  inkDirty = true;
  scheduleLines();
}
function scheduleLines() {
  if (!painting)
    painting = requestAnimationFrame(() => {
      painting = 0;
      lines();
    });
}
function lines() {
  if (current().groups.length) positionGroups();
  paintWires();
  scheduleMap();
  if (displayValue("focus")) dimUnrelated();
  if (!inkDirty) return;
  inkDirty = false;
  let used = 0;
  function path(ink, d) {
    let el = svg.children[used++];
    if (!el) {
      el = document.createElementNS(svg.namespaceURI, "path");
      svg.append(el);
    }
    strokeStyle(el, ink);
    if (el.getAttribute("d") !== d) el.setAttribute("d", d);
  }
  for (const d of current().ink || []) {
    path(d, d.d || d);
  }
  while (svg.children.length > used) svg.lastChild.remove();
}
function render(onlyNew = false, persist = true) {
  normalize();
  resetSelection();
  stopCamera();
  connectMode(false);
  selectWire(null);
  const b = current();
  bind($("#name"), b, "name");
  sidebar();
  if (onlyNew !== true) {
    releasePreviews();
    world.replaceChildren(svg, connectors);
  } else
    world
      .querySelectorAll(".chosen")
      .forEach((a) => a.classList.remove("chosen"));
  for (const c of onlyNew === true ? b.cards.slice(-1) : b.cards) {
    const a = $("template").content.firstElementChild.cloneNode(true);
    a.id = c.id;
    world.append(a);
    Object.assign(a.style, {
      left: c.x + "px",
      top: c.y + "px",
      width: (c.w || 292) + "px",
      height: (c.h || 203) + "px",
    });
    bind(a.querySelector("input"), c, "title");
    bind(a.querySelector("textarea"), c, "body");
    decorate(a, c);
    if (c.tags) {
      const tags = document.createElement("div");
      tags.className = "cardTags";
      tags.textContent = c.tags;
      tags.title = c.tags;
      a.querySelector("input").after(tags);
    }
    bindFold(a, c);
    const dot = a.querySelector(".dot");
    dot.style.background = colors[c.color];
    dot.onclick = () => {
      checkpoint();
      activity("Changed node color");
      c.color = (c.color + 1) % colors.length;
      dot.style.background = colors[c.color];
      save();
    };
    a.querySelector(".remove").onclick = () => {
      checkpoint();
      activity("Deleted node");
      b.cards = b.cards.filter((o) => o !== c);
      b.edges = b.edges.filter((e) => !e.includes(c.id));
      prune(b);
      render();
    };
    addPorts(a);
    a.querySelector(".handle").onpointerdown = (e) => start(e, c, a);
    a.onpointerdown = (e) => {
      if (!studying && !c.folded && e.button === 0 && e.target === a) {
        checkpoint();
        drag = { resize: a, c };
      }
    };
  }
  drawGroups();
  applyDisplay();
  refreshIncoming();
  renderTabs();
  inkDirty = true;
  view();
  lines();
  if (persist) save();
}
function add(
  x = canvas.clientWidth / 2,
  y = canvas.clientHeight / 2,
  title = "",
  body = "",
  extra = {},
) {
  checkpoint();
  const b = current(),
    c = card((x - b.x) / b.z - 146, (y - b.y) / b.z - 100, title, body);
  const w = extra.w || 292,
    h = extra.h || 203;
  c.x += 146 - w / 2;
  c.y += 100 - h / 2;
  if (arguments[0] === undefined) {
    const ox = c.x,
      oy = c.y;
    const free = () =>
      !b.cards.some(
        (o) =>
          c.x < o.x + (o.w || 292) + 16 &&
          c.x + w + 16 > o.x &&
          c.y < o.y + (o.h || 203) + 16 &&
          c.y + h + 16 > o.y,
      );
    if (!free()) {
      let placed = false;
      for (let r = 1; r <= 12 && !placed; r++) {
        for (let [dx, dy] of [
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r],
          [r, r],
          [-r, r],
          [r, -r],
          [-r, -r],
        ]) {
          c.x = ox + dx * (w + 24);
          c.y = oy + dy * (h + 24);
          if (free()) {
            placed = true;
            break;
          }
        }
      }
      if (!placed)
        c.x = Math.max(...b.cards.map((o) => o.x + (o.w || 292))) + 24;
      b.x = Math.min(
        canvas.clientWidth - 24 - (c.x + w) * b.z,
        Math.max(76 - c.x * b.z, b.x),
      );
      b.y = Math.min(
        canvas.clientHeight - 75 - (c.y + h) * b.z,
        Math.max(24 - c.y * b.z, b.y),
      );
    }
  }
  Object.assign(c, extra);
  b.cards.push(c);
  activity(
    "Created node · " +
      (c.kind ||
        (c.file ? "PDF" : c.video ? "Video" : c.url ? "Website" : "Note")),
  );
  if (c.file || c.sourceFile)
    activity("Copied imported file to Attachments", "Storage");
  render(true);
  if (c.url && !c.video) refreshLink(c);
  document
    .getElementById(c.id)
    .querySelector("input")
    .focus({ preventScroll: true });
}
$("#add").onclick = () => add();
canvas.ondblclick = (e) => {
  if (!studying && !drawing && !connecting && e.target === canvas)
    add(e.offsetX, e.offsetY);
};
function start(e, obj, a) {
  if (e.button !== 0) return;
  if (a) checkpoint();
  drag = {
    pointerId: e.pointerId,
    obj,
    a,
    x: e.clientX,
    y: e.clientY,
    sidebarRight: canvas.getBoundingClientRect().left,
  };
  e.target.setPointerCapture(e.pointerId);
  e.preventDefault();
}
canvas.onpointerdown = (e) => {
  if (!studying && e.button === 0 && e.target === canvas) {
    document.activeElement.blur();
    if (drawing) {
      checkpoint();
      const ink = (current().ink ??= []);
      const brush = boardTools.brush;
      brush.width /= current().z;
      drag = { ink: startInk(ink, brush, boardPoint(e), scheduleInk) };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    start(e, current());
  }
};
window.onpointermove = (e) => {
  if (!drag || (drag.pointerId != null && drag.pointerId !== e.pointerId))
    return;
  if (drag.members) return moveGroup(e);
  if (drag.ink) {
    drag.ink(boardPoint(e));
    return;
  }
  if (drag.resize) {
    if (drag.height)
      drag.resize.style.height =
        Math.max(1, drag.height + (e.clientY - drag.top) / current().z) + "px";
    scheduleLines();
    return;
  }
  const { obj, a, x, y } = drag,
    z = a ? current().z : 1;
  if (x !== e.clientX || y !== e.clientY) drag.moved = true;
  obj.x = drag.rawX = (drag.rawX ?? obj.x) + (e.clientX - x) / z;
  obj.y = drag.rawY = (drag.rawY ?? obj.y) + (e.clientY - y) / z;
  if (a && drag.moved) alignCard(obj);
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (a) {
    cardTarget(e);
    a.style.left = obj.x + "px";
    a.style.top = obj.y + "px";
    scheduleLines();
  } else schedulePan();
};
function finishDrag(e) {
  if (!drag || (drag.pointerId != null && drag.pointerId !== e.pointerId))
    return;
  if (drag.a) {
    $("#guidex").hidden = $("#guidey").hidden = true;
    const dest = e.type === "pointerup" && cardTarget(e);
    if (dest) {
      const card = drag.obj;
      drag = null;
      transferCard(card, dest);
      return;
    }
    if (drag.targetRow) delete drag.targetRow.dataset.drop;
  }
  if (drag.resize) {
    if (
      drag.resize.offsetWidth !== (drag.c.w || 292) ||
      drag.resize.offsetHeight !== (drag.c.h || 203)
    )
      activity("Resized node");
    drag.c.w = drag.resize.offsetWidth;
    drag.c.h = drag.resize.offsetHeight;
    lines();
  }
  if (drag.a && drag.moved) activity("Moved node");
  if (drag.members) activity("Moved group");
  if (drag.ink) activity("Updated drawing");
  drag = null;
  flushPan();
  save();
}
window.onpointerup = window.onpointercancel = finishDrag;
canvas.addEventListener("lostpointercapture", (e) => {
  if (drag?.a || drag?.members || drag?.height) finishDrag(e);
});
window.addEventListener("blur", () => {
  if (drag?.a || drag?.members || drag?.height)
    finishDrag({ type: "blur", pointerId: drag.pointerId });
});
$("#settings").onclick = showSettings;
$("#status").onclick = showActivity;
$("#syncStatus").onclick = showBackups;
const modal = $("dialog"),
  provider = $("select"),
  key = $("#key"),
  answer = $("form pre"),
  insert = $("#insert");
let request = 0,
  askTarget = null;
provider.onchange = () => {
  const cloud = provider.selectedIndex === 1;
  key.hidden = !cloud;
  key.required = cloud;
  $("#model").value = cloud ? "gpt-4.1-mini" : "llama3.2";
  $("form p").textContent =
    (askTarget
      ? "Ask sends this block’s title, note text and your question to "
      : "Ask sends all titles and text on this board and your question to ") +
    (cloud
      ? "OpenAI. The key stays in memory for this session."
      : "Ollama on this computer (port 11434).");
};
provider.onchange();
$("#ai").onclick = () => askAbout(null);
function askAbout(c) {
  askTarget = c;
  $("form h3").textContent = c ? "Ask about this note" : "Ask this board";
  $("#prompt").placeholder = c
    ? "Ask about the note on this block…"
    : "Find connections between these cards…";
  $("#prompt").value = "";
  const model = $("#model").value;
  provider.onchange();
  $("#model").value = model;
  answer.textContent = "";
  insert.hidden = true;
  $("#send").disabled = false;
  modal.showModal();
}
$("#close").onclick = () => modal.close();
modal.onclose = () => request++;
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const id = ++request;
  $("#send").disabled = true;
  insert.hidden = true;
  answer.textContent = "Thinking…";
  try {
    const result = await cortex.ask({
      local: !provider.selectedIndex,
      key: key.value,
      model: $("#model").value,
      prompt: $("#prompt").value,
      cards: (askTarget ? [askTarget] : current().cards).map(
        ({ title, body }) => ({ title, body }),
      ),
    });
    if (id === request) {
      answer.textContent = result;
      insert.hidden = false;
    }
  } catch (err) {
    if (id === request) answer.textContent = err.message;
  } finally {
    if (id === request) $("#send").disabled = false;
  }
};
insert.onclick = () => {
  modal.close();
  add(undefined, undefined, "Board insights", answer.textContent);
};
window.onkeydown = (e) => {
  if (modal.open || panel.open) return;

  if ((e.ctrlKey || e.metaKey) && e.key === "k") {
    e.preventDefault();
    $("#search").focus();
  }
  if (
    (e.ctrlKey || e.metaKey) &&
    e.key === "z" &&
    !e.target.matches("input,textarea")
  ) {
    e.preventDefault();
    $(e.shiftKey ? "#redo" : "#undo").click();
  }
};

function themeUI() {
  const light = state.theme !== "dark";
  document.documentElement.classList.toggle("light", light);
  const el = $("#theme");
  if (el) el.setAttribute("aria-checked", String(!light));
}
function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark";
  themeUI();
  activity("Switched to " + state.theme + " theme", "Settings");
  save();
}
// A restarted web process must read the latest commit, never replay a copy
// of the board captured when the native window first opened.
window.addEventListener("DOMContentLoaded", async () => {
  try {
    const data = await cortex.bootstrap();
    if (data.state) state = JSON.parse(data.state);
    const { activity: history, ...options } = data.settings;
    Object.assign(prefs, options);
    eventsLog.push(...history);
    themeUI();
    bindCamera();
    bindDisplay();
    setupConnections();
    render(false, false);
    cortex.ready = true;
    document.body.inert = false;
    if (!data.state) save();
    window.dispatchEvent(new Event("cortexReady"));
  } catch (err) {
    document.body.inert = false;
    document.body.textContent = "Unable to open Cortex. " + err.message;
  }
});
