// Reorder by ID without changing the active board index.
function childrenOf(parent) {
  return [...state.folders, ...state.boards]
    .filter((o) => (o.parent || null) === parent)
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
}
function moveItem(item, target, side) {
  if (item === target || belongs(target, item, state.folders)) return false;
  const parent = side === "inside" ? target?.id || null : target.parent || null;
  if (parent && !state.folders.some((g) => g.id === parent)) return false;
  const rows = childrenOf(parent).filter((o) => o !== item);
  const index =
    side === "inside"
      ? rows.length
      : rows.indexOf(target) + (side === "after" ? 1 : 0);
  checkpoint();
  item.parent = parent;
  rows.splice(index, 0, item);
  rows.forEach((o, i) => (o.order = i));
  for (const group of parents(item, state.folders)) group.closed = false;
  sidebar();
  save();
  return true;
}
function dragRow(title, item) {
  title.onpointerdown = (e) => {
    if (e.button !== 0) return;
    const row = title.parentNode,
      nav = $("nav");
    let moved = false,
      drop;
    title.setPointerCapture(e.pointerId);
    const clear = () => {
      if (drop) delete drop.el.dataset.drop;
      drop = null;
    };
    title.onpointermove = (ev) => {
      if (
        !moved &&
        Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < 5
      )
        return;
      moved = true;
      row.classList.add("moving");
      clear();
      const hit = document.elementFromPoint(ev.clientX, ev.clientY),
        el = hit?.closest(".treeRow,aside h4");
      const box = nav.getBoundingClientRect();
      if (ev.clientY < box.top + 12) nav.scrollTop -= 10;
      if (ev.clientY > box.bottom - 12) nav.scrollTop += 10;
      if (!el) return;
      const target = [...state.boards, ...state.folders].find(
        (o) => o.id === el.dataset.item,
      );
      if (target === item || belongs(target, item, state.folders)) return;
      const r = el.getBoundingClientRect(),
        f = (ev.clientY - r.top) / r.height;
      const side =
        !target || (state.folders.includes(target) && f > 0.24 && f < 0.76)
          ? "inside"
          : f < 0.5
            ? "before"
            : "after";
      drop = { el, target, side };
      el.dataset.drop = side;
    };
    const finish = (ev) => {
      title.onpointermove =
        title.onpointerup =
        title.onlostpointercapture =
          null;
      row.classList.remove("moving");
      if (moved) {
        const stop = (click) => {
          click.stopImmediatePropagation();
          click.preventDefault();
        };
        title.addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => title.removeEventListener("click", stop, true), 0);
        if (drop && ev.type === "pointerup")
          moveItem(item, drop.target, drop.side);
      }
      clear();
    };
    title.onpointerup = title.onlostpointercapture = finish;
  };
}
window.dropResources = (items, x, y) => {
  if (studying || $("dialog[open]")) return;
  const r = canvas.getBoundingClientRect();
  if (x < r.left || y < r.top || x > r.right || y > r.bottom) return;
  items.forEach((item, i) => {
    const { url } = item;
    const px = x - r.left + 32 * i,
      py = y - r.top + 32 * i;
    if (url) {
      const u = new URL(url);
      const video = youtubeId(u);
      add(px, py, video ? "YouTube video" : u.hostname, "", {
        url: u.href,
        video,
        w: 410,
        h: 410,
      });
    } else importResource(item, px, py);
  });
};
window.addEventListener("dragover", (e) => {
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length) return;
  const body = e.dataTransfer.getData("text/plain").trim();
  if (body)
    dropResources(
      [
        /^https?:\/\/\S+$/i.test(body) && URL.canParse(body)
          ? { url: body }
          : { body },
      ],
      e.clientX,
      e.clientY,
    );
});
function cardTarget(e) {
  if (e.clientX >= drag.sidebarRight && !drag.targetRow) return;
  const el = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest(".treeRow");
  const dest = state.boards.find((b) => b.id === el?.dataset.item);
  if (drag.targetRow) delete drag.targetRow.dataset.drop;
  drag.targetRow = null;
  if (dest && dest !== current()) {
    el.dataset.drop = "inside";
    drag.targetRow = el;
    return dest;
  }
}
function transferCard(card, dest) {
  const source = current();
  source.cards = source.cards.filter((c) => c !== card);
  source.edges = source.edges.filter((pair) => !pair.includes(card.id));
  delete card.parent;
  prune(source);
  card.x = (canvas.clientWidth / 2 - dest.x) / dest.z - (card.w || 292) / 2;
  card.y = (canvas.clientHeight / 2 - dest.y) / dest.z - (card.h || 203) / 2;
  while (
    dest.cards.some(
      (c) => Math.abs(c.x - card.x) < 24 && Math.abs(c.y - card.y) < 24,
    )
  ) {
    card.x += 32;
    card.y += 32;
  }
  dest.cards.push(card);
  activity("Moved node to another board");
  state.index = state.boards.indexOf(dest);
  render();
}
