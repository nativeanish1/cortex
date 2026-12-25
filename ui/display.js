let activeId = null,
  mapFrame = 0,
  mapGeometry,
  mapDrag;
const displayOptions = [
  ["tags", "Show tags", true],
  ["titles", "Full titles on folded cards", false],
  ["links", "Show incoming links", false],
  ["large", "Large titles at low zoom", true],
  ["grid", "Dotted grid", true],
  ["snap", "Snap to grid", false],
  ["guides", "Alignment guides", false],
  ["map", "Minimap", true],
  ["focus", "Focus on connected cards", false],
];
function displayValue(key) {
  return state.display?.[key] ?? displayOptions.find((o) => o[0] === key)?.[2];
}
function setDisplay(key, value) {
  (state.display ??= {})[key] = value;
  applyDisplay();
  view();
  if (key === "titles" || key === "links") lines();
  save();
}
function dimUnrelated() {
  const focus =
    displayValue("focus") && activeId && document.getElementById(activeId);
  const related = new Set([activeId]);
  if (focus)
    for (const edge of current().edges)
      if (edge.includes(activeId)) edge.forEach((id) => related.add(id));
  for (const a of world.querySelectorAll("article"))
    a.classList.toggle("dimmed", !!focus && !related.has(a.id));
  for (const g of wireLayer.children)
    g.classList.toggle("dimmed", !!focus && !g.pair.includes(activeId));
}
function applyDisplay() {
  canvas.classList.toggle("fullTitles", displayValue("titles"));
  canvas.classList.toggle("showLinks", displayValue("links"));
  canvas.classList.toggle("noGrid", !displayValue("grid"));
  canvas.classList.toggle("noTags", !displayValue("tags"));
  canvas.style.setProperty("--dim", 1 - (displayValue("fade") ?? 65) / 100);
  canvas.style.setProperty("--wire-width", displayValue("width") ?? 2);
  $("#minimap").hidden = !displayValue("map");
  dimUnrelated();
  scheduleMap();
  updateSites();
}
function toggleDisplay(open = $("#displayMenu").hidden) {
  const menu = $("#displayMenu");
  menu.hidden = !open;
  $("#boardOptions").setAttribute("aria-expanded", String(open));
  updateSites();
  if (!open) return;
  menu.innerHTML = "<strong>Board display</strong>";
  for (const [key, title] of displayOptions) {
    const row = document.createElement("label"),
      box = document.createElement("input");
    box.type = "checkbox";
    box.checked = displayValue(key);
    box.onchange = () => setDisplay(key, box.checked);
    row.append(title, box);
    menu.append(row);
  }
  for (const [key, title, min, max, step, initial, unit] of [
    ["width", "Arrow width", 1, 5, 0.5, 2, " px"],
    ["fade", "Dim unrelated cards", 10, 90, 5, 65, "%"],
  ]) {
    const row = document.createElement("label"),
      slider = document.createElement("input"),
      out = document.createElement("output");
    Object.assign(slider, {
      type: "range",
      min,
      max,
      step,
      value: displayValue(key) ?? initial,
    });
    out.value = slider.value + unit;
    slider.oninput = () => {
      out.value = slider.value + unit;
      setDisplay(key, +slider.value);
    };
    row.append(title, out, slider);
    menu.append(row);
  }
}
function scheduleMap() {
  if (!mapFrame && !$("#minimap").hidden)
    mapFrame = requestAnimationFrame(drawMap);
}
function drawMap() {
  mapFrame = 0;
  const map = $("#minimap"),
    ctx = map.getContext("2d"),
    b = current(),
    { x, y, z } = b;
  const viewport = [
    -x / z,
    -y / z,
    (canvas.clientWidth - x) / z,
    (canvas.clientHeight - y) / z,
  ];
  const bounds = viewport.slice(),
    boxes = new Map();
  for (const c of b.cards) {
    const box = boardBox(c);
    boxes.set(c.id, box);
    box.forEach(
      (n, i) =>
        (bounds[i] = i < 2 ? Math.min(bounds[i], n) : Math.max(bounds[i], n)),
    );
  }
  const w = bounds[2] - bounds[0],
    h = bounds[3] - bounds[1];
  const scale = Math.min((map.width - 32) / w, (map.height - 32) / h);
  mapGeometry = mapDrag || {
    scale,
    x: (map.width - w * scale) / 2 - bounds[0] * scale,
    y: (map.height - h * scale) / 2 - bounds[1] * scale,
  };
  const m = mapGeometry;
  ctx.resetTransform();
  ctx.clearRect(0, 0, map.width, map.height);
  ctx.setTransform(m.scale, 0, 0, m.scale, m.x, m.y);
  ctx.strokeStyle = "#8995a6";
  ctx.lineWidth = 2 / m.scale;
  ctx.beginPath();
  for (const [from, to] of b.edges) {
    const a = boxes.get(from),
      d = boxes.get(to);
    if (!a || !d) continue;
    ctx.moveTo((a[0] + a[2]) / 2, (a[1] + a[3]) / 2);
    ctx.lineTo((d[0] + d[2]) / 2, (d[1] + d[3]) / 2);
  }
  ctx.stroke();
  for (const c of b.cards) {
    const [l, t, r, bottom] = boxes.get(c.id);
    ctx.fillStyle = colors[c.color] || colors[0];
    ctx.fillRect(
      l,
      t,
      Math.max(3 / m.scale, r - l),
      Math.max(3 / m.scale, bottom - t),
    );
  }
  ctx.strokeStyle = "#368be7";
  ctx.fillStyle = "#368be714";
  ctx.lineWidth = 3 / m.scale;
  ctx.beginPath();
  ctx.rect(
    viewport[0],
    viewport[1],
    viewport[2] - viewport[0],
    viewport[3] - viewport[1],
  );
  ctx.fill();
  ctx.stroke();
}
function bindDisplay() {
  const map = $("#minimap");
  icon($("#boardOptions"), "settings");
  $("#boardOptions").onclick = () => toggleDisplay();
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (
        !$("#displayMenu").hidden &&
        !e.target.closest("#displayMenu,#boardOptions")
      )
        toggleDisplay(false);
    },
    true,
  );
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") toggleDisplay(false);
  });
  new ResizeObserver(scheduleMap).observe(canvas);
  const move = (e) => {
    if (!mapDrag) return;
    const r = map.getBoundingClientRect(),
      b = current(),
      m = mapDrag;
    b.x =
      m.offsetX +
      canvas.clientWidth / 2 -
      ((((e.clientX - r.left) * map.width) / r.width - m.x) * b.z) / m.scale;
    b.y =
      m.offsetY +
      canvas.clientHeight / 2 -
      ((((e.clientY - r.top) * map.height) / r.height - m.y) * b.z) / m.scale;
    view();
  };
  map.onpointerdown = (e) => {
    if (e.button !== 0 || !mapGeometry) return;
    const b = current(),
      { x, y } = b;
    mapDrag = { ...mapGeometry, offsetX: 0, offsetY: 0 };
    map.setPointerCapture(e.pointerId);
    move(e);
    if (
      Math.abs(b.x - x) <= canvas.clientWidth / 2 &&
      Math.abs(b.y - y) <= canvas.clientHeight / 2
    ) {
      mapDrag.offsetX = x - b.x;
      mapDrag.offsetY = y - b.y;
      move(e);
    }
  };
  map.onpointermove = move;
  map.onlostpointercapture = () => {
    mapDrag = null;
    scheduleMap();
    save();
  };
}
function alignCard(c) {
  const b = current();
  for (const key of ["x", "y"]) {
    const guide = $("#guide" + key);
    guide.hidden = true;
    if (displayValue("snap")) {
      const step = parseFloat(canvas.style.backgroundSize) / b.z;
      c[key] = Math.round(c[key] / step - 0.5) * step + step / 2;
    }
    if (!displayValue("guides")) continue;
    const index = key === "x" ? 0 : 1;
    const positions = (card) => {
      const box = boardBox(card);
      return [box[index], box[index + 2], (box[index] + box[index + 2]) / 2];
    };
    const start = positions(c);
    let best = displayValue("snap") ? 0.01 : 5 / b.z,
      delta = 0;
    for (const other of b.cards)
      if (other !== c) {
        for (const target of positions(other))
          for (const p of start) {
            if (Math.abs(target - p) < best) {
              best = Math.abs(target - p);
              delta = target - p;
              guide.hidden = false;
              guide.style[key === "x" ? "left" : "top"] =
                b[key] + target * b.z + "px";
            }
          }
      }
    c[key] += delta;
  }
}

function refreshIncoming() {
  const incoming = new Map();
  for (const [from, to] of current().edges) {
    if (!incoming.has(to)) incoming.set(to, []);
    incoming.get(to).push(from);
  }
  for (const c of current().cards) {
    const a = document.getElementById(c.id);
    const badge = a?.querySelector(".incoming");
    if (!badge) continue;
    const sources = incoming.get(c.id) || [];
    badge.hidden = !sources.length;
    badge.textContent = "↗ " + sources.length;
    badge.onclick = () => {
      show("Incoming links");
      for (const card of current().cards)
        if (sources.includes(card.id))
          option(card.title || "Untitled", () => {
            panel.close();
            const [left, top, right, bottom] = boardBox(card);
            navigate(
              canvas.clientWidth / 2 - (left + right) / 2,
              canvas.clientHeight / 2 - (top + bottom) / 2,
              1,
            );
            focusBlock(document.getElementById(card.id));
          });
    };
  }
}
