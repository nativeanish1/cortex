// Strokes use board coordinates or the PDF page's fixed rendering coordinates.
const svgNS = "http://www.w3.org/2000/svg";
function strokeStyle(el, stroke) {
  const ink = stroke && typeof stroke !== "string" ? stroke : null;
  el.classList.toggle("ink", !!stroke);
  el.style.stroke = ink?.color || "";
  el.style.strokeWidth = ink ? String(ink.width) : "";
  el.style.opacity = ink ? String(ink.opacity) : "";
  el.classList.toggle("highlight", ink?.tool === "highlighter");
}
function inkTools(container, mode, onMode, history) {
  const pdf = !!history;
  const settings = (state.brushes ??= {});
  const brushes = (settings[pdf ? "pdf" : "board"] ??= {
    pencil: {
      color: pdf ? "#192647" : state.theme === "dark" ? "#86d9ff" : "#1967bc",
      width: pdf ? 4 : 3,
      opacity: 1,
    },
    highlighter: { color: "#ffd43b", width: pdf ? 30 : 18, opacity: 0.42 },
    eraser: { width: 24 },
  });
  const controls = new Map();
  container.classList.add("inkTools");
  const addButton = (name, label, fn) => {
    const el = button(container, "", fn);
    icon(el, name);
    el.title = label;
    el.setAttribute("aria-label", label);
    return el;
  };
  if (pdf)
    controls.set(
      "hand",
      addButton("mouse-pointer-2", "Read and scroll", () => choose("hand")),
    );
  for (const [name, label] of [
    ["pencil", "Pencil"],
    ["highlighter", "Highlighter"],
    ["eraser", "Stroke eraser"],
  ]) {
    controls.set(
      name,
      addButton(name, label, () => choose(name)),
    );
  }
  const options = document.createElement("div");
  options.className = "brushOptions";
  options.innerHTML =
    '<input type="color" aria-label="Ink color" title="Ink color"><label>Size<input type="range" min="1" max="60" aria-label="Stroke width"><output></output></label><label>Opacity<input type="range" min="5" max="100" step="5" aria-label="Opacity"><output></output></label>';
  container.append(options);
  const [color, width, alpha] = options.querySelectorAll("input");
  const [size, opacity] = options.querySelectorAll("output");
  const swatches = document.createElement("div");
  swatches.className = "swatches";
  for (const [label, value] of [
    ["Black", "#121621"],
    ["White", "#fafafa"],
    ["Blue", "#348bff"],
    ["Green", "#28c984"],
    ["Yellow", "#ffd43b"],
    ["Red", "#ff566b"],
  ]) {
    const swatch = button(swatches, "", () => {
      color.value = value;
      update();
      save();
    });
    swatch.style.background = value;
    swatch.title = label;
  }
  color.after(swatches);
  function update() {
    const brush = brushes[mode];
    brush.width = +width.value;
    size.value = width.value;
    if (mode !== "eraser") {
      brush.color = color.value;
      brush.opacity = alpha.value / 100;
      opacity.value = alpha.value + "%";
    }
  }
  for (const el of [color, width, alpha]) {
    el.oninput = update;
    el.onchange = () => {
      update();
      save();
    };
  }
  function choose(next) {
    mode = next;
    for (const [name, el] of controls) {
      el.classList.toggle("active", name === mode);
      el.setAttribute("aria-pressed", String(name === mode));
    }
    const brush = brushes[mode];
    options.hidden = !brush;
    if (brush) {
      width.value = brush.width;
      size.value = width.value;
      swatches.hidden =
        color.hidden =
        alpha.parentElement.hidden =
          mode === "eraser";
      if (mode !== "eraser") {
        color.value = brush.color;
        alpha.value = Math.round(brush.opacity * 100);
        opacity.value = alpha.value + "%";
      }
    }
    onMode(mode);
  }
  if (history) {
    history.back = addButton("undo-2", "Undo annotation", () =>
      history.move(-1),
    );
    history.forward = addButton("redo-2", "Redo annotation", () =>
      history.move(1),
    );
  } else addButton("x", "Finish drawing", () => $("#hand").click());
  choose(mode);
  return {
    choose,
    get mode() {
      return mode;
    },
    get brush() {
      return { tool: mode, ...brushes[mode] };
    },
  };
}
function distance2(p, a, b) {
  const x = b[0] - a[0],
    y = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)),
  );
  return (p[0] - a[0] - t * x) ** 2 + (p[1] - a[1] - t * y) ** 2;
}
function hitsStroke(mark, p, q, width) {
  const pts =
    (mark.d || mark).match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number) ||
    [];
  const r2 = ((width + (mark.width || 2)) / 2) ** 2;
  let a = [pts[0], pts[1]];
  for (let i = 0; i < pts.length; i += 2) {
    const b = [pts[i], pts[i + 1]];
    if (
      distance2(p, a, b) <= r2 ||
      distance2(q, a, b) <= r2 ||
      distance2(a, p, q) <= r2 ||
      distance2(b, p, q) <= r2
    )
      return true;
    const cross = (u, v, w) =>
      (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    if (
      cross(a, b, p) * cross(a, b, q) < 0 &&
      cross(p, q, a) * cross(p, q, b) < 0
    )
      return true;
    a = b;
  }
  return false;
}
function startInk(marks, brush, first, refresh) {
  let last = first;
  const mark = { ...brush };
  if (brush.tool !== "eraser") {
    mark.d = "M" + first.join(" ") + " L" + (first[0] + 0.01) + " " + first[1];
    marks.push(mark);
  }
  function move(pt) {
    if (brush.tool === "eraser") {
      for (let i = marks.length - 1; i >= 0; i--)
        if (hitsStroke(marks[i], last, pt, brush.width)) marks.splice(i, 1);
    } else if (Math.hypot(pt[0] - last[0], pt[1] - last[1]) > 0.2)
      mark.d += " L" + pt.join(" ");
    last = pt;
    refresh();
  }
  move(first);
  return move;
}
const roundPoint = (values) => values.map((v) => Math.round(v * 10) / 10);
function boardPoint(e) {
  const r = canvas.getBoundingClientRect(),
    b = current();
  return roundPoint([
    (e.clientX - r.left - b.x) / b.z,
    (e.clientY - r.top - b.y) / b.z,
  ]);
}
let boardTools;
function boardDrawing(on) {
  if (!boardTools)
    boardTools = inkTools($("#boardInk"), "pencil", (mode) => {
      canvas.dataset.tool = mode;
    });
  $("#boardInk").hidden = !on;
  if (on && boardTools.mode === "eraser") boardTools.choose("pencil");
}
function pdfInk(wrap, stage, docState) {
  const pane = document.createElement("div");
  wrap.prepend(pane);
  const overlay = document.createElementNS(svgNS, "svg");
  stage.append(overlay);
  let page,
    marks,
    pen,
    frame,
    ready = false;
  const undo = [],
    redo = [];
  function paint() {
    frame = 0;
    if (!marks) return;
    while (overlay.children.length > marks.length) overlay.lastChild.remove();
    marks.forEach((mark, i) => {
      let path = overlay.children[i];
      if (!path) {
        path = document.createElementNS(svgNS, "path");
        overlay.append(path);
      }
      if (path.getAttribute("d") !== mark.d) path.setAttribute("d", mark.d);
      strokeStyle(path, mark);
    });
  }
  function sync() {
    history.back.disabled = !undo.length;
    history.forward.disabled = !redo.length;
  }
  const history = {
    move(direction) {
      if (!ready || pen) return;
      const [from, to] = direction === -1 ? [undo, redo] : [redo, undo];
      if (!from.length) return;
      to.push(marks.slice());
      marks = docState.marks[page] = from.pop();
      paint();
      sync();
      save();
    },
  };
  const tools = inkTools(
    pane,
    "hand",
    (mode) => {
      overlay.classList.toggle("write", mode !== "hand");
    },
    history,
  );
  const coords = (e) => {
    const r = overlay.getBoundingClientRect();
    return roundPoint([
      ((e.clientX - r.left) * overlay.viewBox.baseVal.width) / r.width,
      ((e.clientY - r.top) * overlay.viewBox.baseVal.height) / r.height,
    ]);
  };
  overlay.onpointerdown = (e) => {
    if (!ready || pen || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    undo.push(marks.slice());
    if (undo.length > 32) undo.shift();
    redo.length = 0;
    pen = {
      id: e.pointerId,
      move: startInk(marks, tools.brush, coords(e), () => {
        if (!frame) frame = requestAnimationFrame(paint);
      }),
    };
  };
  overlay.onpointermove = (e) => {
    if (pen?.id === e.pointerId) pen.move(coords(e));
  };
  overlay.onpointerup =
    overlay.onlostpointercapture =
    overlay.onpointercancel =
      (e) => {
        if (pen?.id !== e.pointerId) return;
        pen = null;
        activity("Updated PDF annotations");
        sync();
        save();
      };
  return {
    loading() {
      ready = false;
      overlay.style.visibility = "hidden";
    },
    display(n, w, h) {
      page = n;
      marks = docState.marks[n] ??= [];
      undo.length = redo.length = 0;
      sync();
      overlay.setAttribute("viewBox", "0 0 " + w + " " + h);
      overlay.style.visibility = "";
      ready = true;
      paint();
    },
  };
}
