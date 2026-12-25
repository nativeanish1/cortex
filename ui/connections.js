// Keep the connectors independent of the editor, PDF canvas and freehand strokes.
let wireLayer,
  draftLayer,
  connecting = false,
  wireDrag = null,
  hovered = null,
  lastPointer = null,
  selectedWire = null;
const wireNS = "http://www.w3.org/2000/svg";
function boardBox(c) {
  let w = c.w || 292,
    h = c.folded ? 44 : c.h || 203;
  if (c.folded && displayValue("titles"))
    h = document.getElementById(c.id)?.offsetHeight || 44;
  if (drag?.resize && drag.c === c) {
    w = drag.resize.offsetWidth;
    h = drag.resize.offsetHeight;
  }
  return [c.x, c.y, c.x + w, c.y + h];
}
function endPoint(box, side) {
  const [l, t, r, b] = box,
    x = (l + r) / 2,
    y = (t + b) / 2;
  return {
    left: [l, y, -1, 0],
    right: [r, y, 1, 0],
    top: [x, t, 0, -1],
    bottom: [x, b, 0, 1],
  }[side];
}
function curve(a, b) {
  const dx = (b[0] + b[2] - a[0] - a[2]) / 2,
    dy = (b[1] + b[3] - a[1] - a[3]) / 2;
  const gapX = Math.max(b[0] - a[2], a[0] - b[2]),
    gapY = Math.max(b[1] - a[3], a[1] - b[3]);
  const across =
    gapX >= 0 && gapY >= 0 ? Math.abs(dx) > Math.abs(dy) : gapX >= gapY;
  const start = across
    ? dx >= 0
      ? "right"
      : "left"
    : dy >= 0
      ? "bottom"
      : "top";
  const end = { right: "left", left: "right", bottom: "top", top: "bottom" }[
    start
  ];
  const [x, y, sx, sy] = endPoint(a, start),
    [u, v, tx, ty] = endPoint(b, end);
  const k = Math.min(270, Math.max(16, Math.hypot(u - x, v - y) * 0.46));
  return (
    "M" +
    x +
    " " +
    y +
    " C" +
    (x + sx * k) +
    " " +
    (y + sy * k) +
    " " +
    (u + tx * k) +
    " " +
    (v + ty * k) +
    " " +
    (u + tx * 1.5) +
    " " +
    (v + ty * 1.5)
  );
}
function paintWires() {
  const boxes = new Map(current().cards.map((c) => [c.id, boardBox(c)]));
  let i = 0;
  for (const [from, to] of current().edges) {
    if (!boxes.has(from) || !boxes.has(to)) continue;
    let g = wireLayer.children[i++];
    if (!g) {
      g = document.createElementNS(wireNS, "g");
      g.innerHTML =
        '<path class="wireHit"/><path class="wireLine" marker-end="url(#arrowhead)"/>';
      wireLayer.append(g);
      g.onpointerdown = (e) => {
        if (drawing || panKey || connecting || link || e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        document.activeElement.blur();
        selectWire(g, e);
      };
    }
    g.pair = [from, to];
    const d = curve(boxes.get(from), boxes.get(to));
    if (g.firstChild.getAttribute("d") !== d)
      for (const p of g.children) p.setAttribute("d", d);
  }
  while (wireLayer.children.length > i) wireLayer.lastChild.remove();
  if (link) paintPreview();
}
function selectWire(g, e) {
  selectedWire?.classList.remove("selectedWire");
  selectedWire = g;
  const control = $("#unlink");
  control.hidden = !g;
  if (!g) return;
  if (selecting || picked.size) resetSelection();
  g.classList.add("selectedWire");
  control.style.left =
    Math.min(innerWidth - 160, Math.max(8, e.clientX - 70)) + "px";
  control.style.top = Math.max(8, e.clientY - 48) + "px";
}
function clearConnection() {
  link = null;
  wireDrag = null;
  lastPointer = null;
  hovered = null;
  draftLayer?.removeAttribute("d");
  world
    .querySelectorAll(".chosen,.linkTarget")
    .forEach((el) => el.classList.remove("chosen", "linkTarget"));
  canvas.classList.remove("linking");
  $("#wireHint").hidden = !connecting;
  $("#wireHint").textContent = "Choose the first card · Esc to cancel";
  updateSites();
}
function connectMode(on) {
  connecting = on;
  $("#hand").classList.toggle("active", !on && !drawing);
  $("#connect").classList.toggle("active", on);
  canvas.classList.toggle("connectMode", on);
  clearConnection();
}
function chooseSource(id) {
  selectWire(null);
  if (selecting) resetSelection();
  if (drawing) $("#hand").click();
  link = id;
  document.getElementById(id).classList.add("chosen");
  canvas.classList.add("linking");
  $("#wireHint").hidden = false;
  $("#wireHint").textContent = "Choose a second card · Esc to cancel";
  updateSites();
}
function finishConnection(id) {
  const from = link;
  clearConnection();
  if (!id || from === id) return;
  const b = current();
  checkpoint();
  const i = b.edges.findIndex((e) => e.includes(from) && e.includes(id));
  if (i < 0) b.edges.push([from, id]);
  else b.edges.splice(i, 1);
  activity(i < 0 ? "Connected nodes" : "Removed connection");
  refreshIncoming();
  lines();
  save();
}
function paintPreview() {
  if (!link || !lastPointer) return;
  const b = current(),
    r = canvas.getBoundingClientRect();
  const x = (lastPointer.x - r.left - b.x) / b.z,
    y = (lastPointer.y - r.top - b.y) / b.z;
  const c = b.cards.find((c) => c.id === link);
  if (!c) return;
  const target = b.cards.find((c) => c.id === hovered?.id);
  draftLayer.setAttribute(
    "d",
    curve(boardBox(c), target ? boardBox(target) : [x, y, x, y]),
  );
}
function cardAt(x, y) {
  const el = document.elementFromPoint(x, y)?.closest("article");
  return el?.id !== link ? el : null;
}
function showTarget(e) {
  const target = cardAt(e.clientX, e.clientY);
  if (target !== hovered) {
    hovered?.classList.remove("linkTarget");
    hovered = target;
    target?.classList.add("linkTarget");
    const remove =
      target &&
      current().edges.some(
        (edge) => edge.includes(link) && edge.includes(target.id),
      );
    $("#wireHint").textContent = target
      ? remove
        ? "Remove connection"
        : "Connect cards"
      : "Choose a second card · Esc to cancel";
  }
  lastPointer = { x: e.clientX, y: e.clientY };
  paintPreview();
}
function addPorts(a) {
  for (const side of ["left", "right", "top", "bottom"]) {
    const p = document.createElement("button");
    p.tabIndex = -1;
    p.className = "port " + side;
    p.title = "Drag to another card to connect";
    a.append(p);
  }
}
function setupConnections() {
  wireLayer = $("#wireLayer");
  draftLayer = $("#previewLine");
  icon($("#connect"), "connect");
  $("#connect").onclick = () => {
    const on = !connecting;
    $("#hand").click();
    connectMode(on);
  };
  for (const id of ["hand", "pen", "selectCards"])
    $("#" + id).addEventListener("click", () => connectMode(false));
  $("#unlink").onclick = () => {
    if (!selectedWire) return;
    const [from, to] = selectedWire.pair;
    selectWire(null);
    link = from;
    finishConnection(to);
  };
  window.addEventListener("keydown", (e) => {
    if (studying || document.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      connectMode(false);
      selectWire(null);
    }
    if (
      selectedWire &&
      ["Delete", "Backspace"].includes(e.key) &&
      !e.target.matches("input,textarea")
    ) {
      e.preventDefault();
      $("#unlink").click();
    }
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.target.closest("#unlink")) selectWire(null);
      if (link && !canvas.contains(e.target) && !e.target.closest("#zoom"))
        clearConnection();
    },
    true,
  );
  let swallow = false;
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (
        studying ||
        e.button !== 0 ||
        panKey ||
        drag ||
        e.shiftKey ||
        selecting
      )
        return;
      const a = e.target.closest("article");
      const handle = e.target.closest(".link,.port");
      if (!a) {
        if (link) {
          clearConnection();
          e.stopPropagation();
          e.preventDefault();
        }
        return;
      }
      if (!handle && !link && !connecting) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      document.activeElement.blur();
      swallow = true;
      if (link) {
        finishConnection(a.id);
        return;
      }
      chooseSource(a.id);
      wireDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
      canvas.setPointerCapture(e.pointerId);
    },
    true,
  );
  canvas.addEventListener(
    "click",
    (e) => {
      if (swallow) {
        swallow = false;
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (studying || e.shiftKey || selecting) return;
      const a = e.target.closest("article");
      if (a && (e.target.closest(".link,.port") || link || connecting)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        if (link) finishConnection(a.id);
        else chooseSource(a.id);
      }
    },
    true,
  );
  window.addEventListener("pointermove", (e) => {
    if (!link) return;
    if (wireDrag && !wireDrag.moved) {
      if (Math.hypot(e.clientX - wireDrag.x, e.clientY - wireDrag.y) < 4)
        return;
      wireDrag.moved = true;
    }
    showTarget(e);
  });
  window.addEventListener("pointerup", (e) => {
    if (swallow) setTimeout(() => (swallow = false), 0);
    if (!wireDrag || e.pointerId !== wireDrag.id) return;
    const moved = wireDrag.moved;
    wireDrag = null;
    if (moved) finishConnection(cardAt(e.clientX, e.clientY)?.id);
  });
  window.addEventListener("pointercancel", () => {
    swallow = false;
    clearConnection();
  });
}
