// The sidebar and each canvas have independent trees, linked by stable parent IDs.
function parents(item, groups) {
  const path = [];
  while (item?.parent) {
    item = groups.find((g) => g.id === item.parent);
    if (!item || path.includes(item)) break;
    path.unshift(item);
  }
  return path;
}
function belongs(item, group, groups) {
  return item === group || parents(item, groups).includes(group);
}
function formFor(title, name, action, commit) {
  show(
    title,
    '<form class="organize"><label>Name<input required maxlength="120" id="itemName" /></label></form>',
  );
  const form = $(".organize"),
    input = $("#itemName");
  input.value = name;
  const submit = button(form, action, null);
  submit.className = "primary";
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!input.value.trim()) return input.focus();
    panel.close();
    checkpoint();
    commit(input.value.trim());
    render();
  };
  input.select();
  return form;
}
function chooseParent(form, item, groups, label) {
  const field = document.createElement("label");
  field.textContent = "Move to";
  const select = document.createElement("select");
  select.id = "destination";
  select.add(new Option(label, ""));
  for (const g of groups) {
    if (belongs(g, item, groups)) continue;
    select.add(
      new Option(
        [...parents(g, groups), g].map((o) => o.name).join(" / "),
        g.id,
      ),
    );
  }
  select.value = item.parent || "";
  field.append(select);
  form.insertBefore(field, form.querySelector(".primary"));
  return select;
}
function option(text, fn, cls = "") {
  const el = button(content, text, fn);
  el.type = "button";
  el.className = "row " + cls;
  return el;
}
function confirmRemove(title, description, commit) {
  show(title, "<p></p>");
  $("#panel p").textContent = description;
  button(content, "Cancel", () => panel.close());
  const yes = button(content, "Delete", () => {
    panel.close();
    checkpoint();
    commit();
    activity("Deleted selection");
    render();
  });
  yes.className = "danger";
  yes.id = "confirmDelete";
}
function newBoard(parent = null) {
  panel.close();
  checkpoint();
  $("#search").value = "";
  const b = board("New board");
  b.parent = parent?.id;
  for (const g of parents(b, state.folders)) g.closed = false;
  state.index = state.boards.push(b) - 1;
  activity("Created whiteboard");
  render();
  $("#name").select();
}
function newFolder(parent) {
  formFor(parent ? "New subgroup" : "New group", "", "Create group", (name) => {
    const g = { name, id: uid(), parent: parent?.id };
    state.folders.push(g);
    activity("Created folder");
    for (const p of parents(g, state.folders)) p.closed = false;
    $("#search").value = "";
  });
}
function editTree(item, folder) {
  const groups = state.folders;
  const form = formFor(
    folder ? "Manage group" : "Manage whiteboard",
    item.name || "Untitled",
    "Save",
    (name) => {
      item.name = name;
      if ((item.parent || "") !== dest.value) delete item.order;
      item.parent = dest.value || null;
      for (const p of parents(item, groups)) p.closed = false;
    },
  );
  const dest = chooseParent(form, item, groups, "Whiteboards");
  if (folder) {
    option("+  New whiteboard here", () => newBoard(item));
    option("+  New subgroup", () => newFolder(item));
    option("Ungroup and keep contents", () => {
      panel.close();
      checkpoint();
      for (const child of [...groups, ...state.boards])
        if (child.parent === item.id) child.parent = item.parent;
      state.folders = groups.filter((g) => g !== item);
      render();
    });
  }
  option(
    folder ? "Delete group and contents…" : "Delete whiteboard…",
    () => {
      const targets = state.boards.filter((b) => belongs(b, item, groups));
      const cards = targets.reduce((n, b) => n + b.cards.length, 0);
      confirmRemove(
        "Delete “" + (item.name || "Untitled") + "”?",
        targets.length +
          " whiteboard(s) and " +
          cards +
          " card(s) will be removed." +
          (folder ? " This includes all subgroups." : ""),
        () => {
          const active = current();
          state.boards = state.boards.filter((b) => !targets.includes(b));
          state.folders = groups.filter((g) => !belongs(g, item, groups));
          if (!state.boards.length) state.boards.push(board("New board"));
          state.index = Math.max(0, state.boards.indexOf(active));
          $("#search").value = "";
        },
      );
    },
    "danger",
  );
}
function tree(nav, parent = null, depth = 0) {
  function row(item, folder) {
    const line = document.createElement("div");
    line.className = "treeRow" + (current() === item ? " active" : "");
    line.style.paddingLeft = Math.min(depth * 12, 96) + "px";
    line.dataset.item = item.id;
    const title = button(line, item.name || "Untitled", () => {
      if (folder) {
        item.closed = !item.closed;
        sidebar();
        save();
      } else {
        state.index = state.boards.indexOf(item);
        render();
      }
    });
    dragRow(title, item);
    title.title = item.name;
    title.className = "treeName";
    icon(
      title,
      folder ? (item.closed ? "folder" : "folder-open") : "panels-top-left",
    );
    if (folder) title.setAttribute("aria-expanded", String(!item.closed));
    const more = button(line, "", () => editTree(item, folder));
    more.className = "manage";
    more.title = "Manage " + (item.name || "Untitled");
    icon(more, "ellipsis");
    line.oncontextmenu = (e) => {
      e.preventDefault();
      editTree(item, folder);
    };
    nav.append(line);
    if (folder && !item.closed) tree(nav, item.id, depth + 1);
  }
  for (const item of childrenOf(parent))
    row(item, state.folders.includes(item));
}
function normalize() {
  state.folders ??= [];
  for (const b of state.boards) {
    b.id ??= uid();
    b.groups ??= [];
  }
}
const picked = new Set();
let selecting = false;
function resetSelection() {
  picked.clear();
  selecting = false;
  selectionUI();
}
function selectionUI() {
  const bar = $("#selection");
  bar.hidden = !selecting && !picked.size;
  $("#selectCards").classList.toggle("active", selecting);
  $("#hint").hidden = !bar.hidden;
  $("#selection span").textContent = picked.size
    ? picked.size + " selected"
    : "Click cards or group labels";
  $("#groupCards").disabled = picked.size < 2;
  $("#deleteSelected").disabled = !picked.size;
  $("#ungroup").hidden =
    picked.size !== 1 || !current().groups.includes([...picked][0]);
  for (const el of world.querySelectorAll("article,.canvasGroup")) {
    el.classList.toggle(
      "picked",
      [...picked].some((item) => item.id === el.id),
    );
  }
}
function pick(item) {
  const gs = current().groups;
  if (picked.has(item)) picked.delete(item);
  else {
    for (const old of picked)
      if (belongs(item, old, gs) || belongs(old, item, gs)) picked.delete(old);
    picked.add(item);
  }
  selectionUI();
}
function arrangeGroup() {
  if (picked.size < 2) return;
  const b = current(),
    items = [...picked];
  const common = parents(items[0], b.groups)
    .filter((g) => items.every((o) => belongs(o, g, b.groups)))
    .at(-1);
  formFor(
    "Group " + items.length + " items",
    "Group " + (b.groups.length + 1),
    "Create group",
    (name) => {
      const group = { id: uid(), parent: common?.id, name };
      b.groups.push(group);
      activity("Grouped nodes");
      for (const item of items) item.parent = group.id;
      prune(b);
    },
  );
}
function prune(b) {
  b.groups = b.groups.filter((g) =>
    b.cards.some((c) => belongs(c, g, b.groups)),
  );
}
function dissolve(group) {
  const b = current();
  checkpoint();
  for (const item of [...b.cards, ...b.groups])
    if (item.parent === group.id) item.parent = group.parent;
  b.groups = b.groups.filter((g) => g !== group);
  activity("Ungrouped nodes");
  render();
}
function removePicked(items = [...picked]) {
  if (!items.length) return;
  const b = current();
  const targets = b.cards.filter((c) =>
    items.some((g) => belongs(c, g, b.groups)),
  );
  confirmRemove(
    "Delete selected items?",
    targets.length +
      " card(s) and their connections will be removed from this board.",
    () => {
      const ids = new Set(targets.map((c) => c.id));
      b.cards = b.cards.filter((c) => !ids.has(c.id));
      b.edges = b.edges.filter((edge) => !edge.some((id) => ids.has(id)));
      prune(b);
    },
  );
}
function editCanvas(group) {
  const b = current();
  const form = formFor("Manage card group", group.name, "Save", (name) => {
    group.name = name;
    group.parent = dest.value || null;
    prune(b);
  });
  const dest = chooseParent(form, group, b.groups, "Canvas");
  option("Ungroup and keep contents", () => {
    panel.close();
    dissolve(group);
  });
  option("Delete group and cards…", () => removePicked([group]), "danger");
}
function drawGroups() {
  world.querySelectorAll(".canvasGroup").forEach((el) => el.remove());
  const b = current();
  for (const g of b.groups) {
    const el = document.createElement("div");
    el.className = "canvasGroup";
    el.id = g.id;
    const label = button(el, g.name, () => {});
    label.title = "Drag to move group · Shift-click to select";
    label.className = "groupLabel";
    label.oncontextmenu = (e) => {
      e.preventDefault();
      editCanvas(g);
    };
    label.onpointerdown = (e) => {
      if (e.button !== 0) return;
      if (e.shiftKey || selecting) {
        pick(g);
        return;
      }
      checkpoint();
      drag = {
        pointerId: e.pointerId,
        members: b.cards.filter((c) => belongs(c, g, b.groups)),
        x: e.clientX,
        y: e.clientY,
      };
      label.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    const more = button(el, "", () => editCanvas(g));
    more.title = "Manage card group";
    icon(more, "ellipsis");
    world.insertBefore(el, svg);
  }
  positionGroups();
}
function positionGroups() {
  const b = current(),
    boxes = new Map();
  for (const c of b.cards) boxes.set(c.id, boardBox(c));
  const depth = (g) => parents(g, b.groups).length;
  for (const g of [...b.groups].sort((a, b) => depth(b) - depth(a))) {
    const parts = [...b.groups, ...b.cards]
      .filter((o) => o.parent === g.id)
      .map((o) => boxes.get(o.id))
      .filter(Boolean);
    if (!parts.length) continue;
    const x = Math.min(...parts.map((p) => p[0])) - 12,
      y = Math.min(...parts.map((p) => p[1])) - 42;
    const r = Math.max(...parts.map((p) => p[2])) + 12,
      bottom = Math.max(...parts.map((p) => p[3])) + 12;
    boxes.set(g.id, [x, y, r, bottom]);
    Object.assign(document.getElementById(g.id).style, {
      left: x + "px",
      top: y + "px",
      width: r - x + "px",
      height: bottom - y + "px",
    });
  }
  return boxes;
}
function moveGroup(e) {
  const z = current().z;
  for (const c of drag.members) {
    c.x += (e.clientX - drag.x) / z;
    c.y += (e.clientY - drag.y) / z;
    const el = document.getElementById(c.id);
    el.style.left = c.x + "px";
    el.style.top = c.y + "px";
  }
  drag.x = e.clientX;
  drag.y = e.clientY;
  scheduleLines();
}
window.addEventListener("cortexReady", () => {
  icon($("#selectCards"), "mouse-pointer-square-dashed");
  $("#selectCards").onclick = () => {
    if (selecting) return resetSelection();
    $("#hand").click();
    selecting = true;
    selectionUI();
  };
  for (const id of ["hand", "pen"])
    $("#" + id).addEventListener("click", resetSelection);
  $("#cancelSelect").onclick = resetSelection;
  $("#deleteSelected").onclick = () => removePicked();
  $("#groupCards").onclick = arrangeGroup;
  $("#ungroup").onclick = () => dissolve([...picked][0]);
  world.addEventListener(
    "click",
    (e) => {
      const a = e.target.closest("article");
      if (!a || !(e.shiftKey || selecting)) return;
      e.preventDefault();
      e.stopPropagation();
      document.activeElement.blur();
      pick(current().cards.find((c) => c.id === a.id));
    },
    true,
  );
  world.addEventListener(
    "pointerdown",
    (e) => {
      if (e.target.closest("article") && (selecting || e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  window.addEventListener("keydown", (e) => {
    if (panel.open || modal.open) return;
    if (e.key === "Escape") resetSelection();
    if (e.target.matches("input,textarea,select") || !picked.size) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      removePicked();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
      e.preventDefault();
      if (e.shiftKey && !$("#ungroup").hidden) dissolve([...picked][0]);
      else arrangeGroup();
    }
  });
});
