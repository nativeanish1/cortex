// Board coordinates are always the currently painted view. Wheel events accumulate
// into a target so rapid inputs are not lost between animation frames.
let cameraTarget,
  cameraFrame = 0,
  lastPaint = 0,
  panKey = false,
  pinchScale = 1;
const limitZoom = (z) => Math.max(0.05, Math.min(6, z));
let panFrame = 0;
function schedulePan() {
  if (!panFrame)
    panFrame = requestAnimationFrame(() => {
      panFrame = 0;
      view();
    });
}
function flushPan() {
  if (panFrame) {
    cancelAnimationFrame(panFrame);
    panFrame = 0;
    view();
  }
}
function view() {
  if (selectedWire) selectWire(null);
  const { x, y, z } = current();
  scheduleMap();
  canvas.classList.toggle("largeTitles", displayValue("large") && z < 0.65);
  world.style.transform =
    "translate3d(" + x + "px," + y + "px,0) scale(" + z + ")";
  let step = 22 * z;
  while (step < 14) step *= 2;
  while (step > 32) step /= 2;
  canvas.style.backgroundSize = step + "px " + step + "px";
  canvas.style.backgroundPosition = (x % step) + "px " + (y % step) + "px";
  const percent = Math.round(z * 100) + "%";
  if ($("#zoom span").textContent !== percent)
    $("#zoom span").textContent = percent;
  const portScale = Math.min(6, Math.max(0.45, 1 / z));
  if (world.style.getPropertyValue("--port-scale") !== String(portScale)) {
    world.style.setProperty("--port-scale", portScale);
    const size = String(11 * Math.min(4, Math.max(0.65, 0.7 / z)));
    const arrow = $("#arrowhead");
    arrow.setAttribute("markerWidth", size);
    arrow.setAttribute("markerHeight", size);
  }
  $("#minus").disabled = z <= 0.05001;
  $("#plus").disabled = z >= 5.9999;
  if (link) paintPreview();
  if (liveSites.size) {
    cancelAnimationFrame(sitesFrame);
    layoutSites();
  }
}
function stopCamera() {
  cancelAnimationFrame(cameraFrame);
  cameraFrame = 0;
  cameraTarget = null;
  canvas.classList.remove("navigating");
}
function animateView(t) {
  const goal = cameraTarget,
    b = current();
  if (!goal || goal.board !== b) return stopCamera();
  const elapsed = Math.min(50, Math.max(1, t - lastPaint));
  const fraction = 1 - Math.exp(-elapsed / 34);
  lastPaint = t;
  const done =
    t - goal.last > 166 ||
    Math.max(
      Math.abs(b.x - goal.x),
      Math.abs(b.y - goal.y),
      Math.abs(b.z - goal.z) * 900,
    ) < 0.12;
  for (const k of ["x", "y", "z"])
    b[k] = done ? goal[k] : b[k] + (goal[k] - b[k]) * fraction;
  view();
  if (done) stopCamera();
  else cameraFrame = requestAnimationFrame(animateView);
}
function navigate(x, y, z) {
  const b = current();
  if (![x, y, z].every(Number.isFinite)) return;
  const now = performance.now();
  cameraTarget = { x, y, z, last: now, board: b };
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    stopCamera();
    Object.assign(b, { x, y, z });
    view();
  } else if (!cameraFrame) {
    canvas.classList.add("navigating");
    lastPaint = now - 8;
    cameraFrame = requestAnimationFrame(animateView);
  }
  clearTimeout(timer);
  timer = setTimeout(save, 260);
}
function zoom(f, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  if (studying || drag) return;
  const b = cameraTarget || current(),
    z = limitZoom(b.z * f);
  navigate(x - ((x - b.x) * z) / b.z, y - ((y - b.y) * z) / b.z, z);
}
function fitBoard() {
  const boxes = [...positionGroups().values()];
  for (const mark of current().ink || []) {
    const points =
      (mark.d || mark).match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)?.map(Number) ||
      [];
    if (!points.length) continue;
    let l = Infinity,
      r = -Infinity,
      t = Infinity,
      b = -Infinity;
    for (let i = 0; i + 1 < points.length; i += 2) {
      l = Math.min(l, points[i]);
      r = Math.max(r, points[i]);
      t = Math.min(t, points[i + 1]);
      b = Math.max(b, points[i + 1]);
    }
    boxes.push([l, t, r, b]);
  }
  if (!boxes.length) return navigate(0, 0, 1);
  const x = Math.min(...boxes.map((p) => p[0])),
    y = Math.min(...boxes.map((p) => p[1]));
  const w = Math.max(...boxes.map((p) => p[2])) - x,
    h = Math.max(...boxes.map((p) => p[3])) - y;
  const z = Math.max(
    0.01,
    Math.min(
      1.35,
      (canvas.clientWidth - 134) / Math.max(w, 1),
      (canvas.clientHeight - 132) / Math.max(h, 1),
    ),
  );
  navigate(
    (canvas.clientWidth - w * z) / 2 + 24 - x * z,
    (canvas.clientHeight - h * z) / 2 - 12 - y * z,
    z,
  );
}
function bindCamera() {
  $("#plus").onclick = () => zoom(1.25);
  $("#minus").onclick = () => zoom(0.8);
  $("#fit").onclick = fitBoard;
  $("#actual").onclick = () => zoom(1 / (cameraTarget || current()).z);
  canvas.addEventListener(
    "wheel",
    (e) => {
      if (studying || e.target.closest(".pdfpage,.inkTools")) return;
      const scroll = e.target.closest("textarea,.md,.resourcePage");
      if (
        scroll &&
        !e.ctrlKey &&
        !e.metaKey &&
        scroll.scrollHeight > scroll.clientHeight + 1
      )
        return;
      e.preventDefault();
      if (drag) return;
      const r = canvas.getBoundingClientRect();
      const unit =
        e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1;
      const d = e.deltaY * unit;
      if (
        e.shiftKey ||
        (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY))
      ) {
        const b = cameraTarget || current();
        navigate(b.x - (e.deltaX * unit || d), b.y - (e.shiftKey ? 0 : d), b.z);
        return;
      }
      const rate = e.ctrlKey && Math.abs(d) < 35 ? 0.012 : 0.002;
      zoom(
        Math.exp(-Math.sign(d) * Math.min(0.38, Math.abs(d) * rate)),
        e.clientX - r.left,
        e.clientY - r.top,
      );
    },
    { passive: false },
  );
  canvas.addEventListener("gesturestart", (e) => {
    if (!studying) {
      e.preventDefault();
      pinchScale = 1;
    }
  });
  canvas.addEventListener("gesturechange", (e) => {
    if (studying || !e.scale) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    zoom(
      e.scale / pinchScale,
      (e.clientX || r.left + r.width / 2) - r.left,
      (e.clientY || r.top + r.height / 2) - r.top,
    );
    pinchScale = e.scale;
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.target.closest("#zoom")) stopCamera();
    },
    true,
  );
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (studying || drag || (!panKey && e.button !== 1)) return;
      e.preventDefault();
      e.stopPropagation();
      drag = { obj: current(), x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (studying || document.querySelector("dialog[open]")) return;
      const editing = e.target.matches(
        "input,textarea,select,audio,video,[contenteditable]",
      );
      if (
        e.code === "Space" &&
        !editing &&
        !e.target.matches("button:focus-visible")
      ) {
        panKey = true;
        e.preventDefault();
        canvas.classList.add("handPan");
        return;
      }
      if (editing && !(e.ctrlKey || e.metaKey)) return;
      if (e.altKey) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "1") return;
      const action = {
        "+": "plus",
        "=": "plus",
        "-": "minus",
        _: "minus",
        0: "actual",
        1: "fit",
      }[e.key];
      if (action) {
        e.preventDefault();
        $("#" + action).click();
      }
    },
    true,
  );
  const clear = () => {
    panKey = false;
    canvas.classList.remove("handPan");
  };
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") clear();
  });
  window.addEventListener("blur", clear);
}
