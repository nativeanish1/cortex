const cortex = (() => {
  const {
    token,
    workspace,
    version,
    smoke,
    shots,
    testVideo,
    testSite,
    testPdf,
    testFiles,
  } = window.boot;
  delete window.boot;
  const requests = new Map();
  let seq = 0;
  const session = crypto.getRandomValues(new Uint32Array(2)).join("-");
  function send(cmd, data) {
    const id = session + "-" + ++seq;
    return new Promise((resolve, reject) => {
      requests.set(id, { resolve, reject });
      window.ipc.postMessage(JSON.stringify({ token, id, cmd, data }));
    });
  }
  window.cortexReply = ({ id, value, error }) => {
    const r = requests.get(id);
    if (!r) return;
    requests.delete(id);
    if (error) r.reject(Error(error));
    else r.resolve(value);
  };
  window.finishCortex = async () => {
    if (!cortex.ready) return send("quit");
    if (studying) leaveStudy();
    try {
      await send("save", JSON.stringify(state));
      try {
        await send("backup", { action: "snapshot" });
      } catch (err) {
        if (
          !confirm(
            "Saved locally, but the backup failed. Close anyway? " +
              err.message,
          )
        )
          return;
      }
      send("quit");
    } catch (e) {
      if (confirm("Save failed. Close without saving? " + e.message))
        send("quit");
    }
  };
  if (smoke) {
    window.onerror = (msg, src, line) => {
      send("smoke", msg + " " + src + ":" + line);
    };
    window.addEventListener("cortexReady", async () => {
      try {
        if (document.querySelectorAll("article").length !== 3)
          throw Error("initial cards");
        document.querySelector("#add").click();
        const note = document.querySelector("article:last-child textarea");
        note.value = "**Rust test**";
        note.dispatchEvent(new Event("input"));
        document.querySelector("article:last-child .preview").click();
        if (
          document.querySelector("article:last-child strong")?.textContent !==
          "Rust test"
        )
          throw Error("Markdown");
        if (!(await cortex.save(JSON.stringify(state)))) throw Error("SQLite");
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const check = (ok, label) => {
          if (!ok) throw Error(label);
        };
        const submit = (name) => {
          $("#itemName").value = name;
          $(".organize").requestSubmit();
        };
        const snapshot = async (name) => {
          if (!shots) return;
          await wait(350);
          send("snapshot", name);
          await wait(250);
        };
        await snapshot("board");
        $("#brand").click();
        await $("#brand img").decode();
        await $("#panel .appIcon").decode();
        check(
          panel.open &&
            panel.innerText.includes("Anish Gupta") &&
            panel.innerText.includes("hey@guptaanish.com.np") &&
            panel.innerText.includes("guptaanish.com.np"),
          "About Cortex",
        );
        check(
          $("#panel code").textContent === cortex.workspace.folder,
          "Active project folder",
        );
        await snapshot("about");
        panel.close();
        $("#settings").click();
        check($("#seconds").value === "4", "Default update interval");
        await snapshot("settings");
        $("#seconds").value = "2";
        await $("#frequency").onsubmit({ preventDefault() {} });
        check(prefs.seconds === 2, "Custom interval");
        for (let i = 0; i < 70 && lastSnapshot === 0; i++) await wait(50);
        check(
          lastSnapshot > 0 && !snapshotError,
          "Automatic timer saves changes",
        );
        $("#activity").click();
        check(
          $("#activityList").innerText.includes("Created node"),
          "Node activity",
        );
        await snapshot("activity");
        $("#shortcutsTab").click();
        check($("#keyList").innerText.includes("Clone"), "Shortcut reference");
        await snapshot("shortcuts");
        $("#backup").click();
        check(
          $("#backupPath").textContent === cortex.workspace.backups,
          "Active backup folder",
        );
        await snapshot("backups");
        await $("#createBackup").onclick();
        check(
          $("#backupResult").textContent.includes(".zip"),
          "Local ZIP backup",
        );
        await cortex.backup("snapshot");
        $("#destinationBackup").value = "drive";
        await $("#destinationBackup").onchange();
        check(
          $("#driveName").length > 0 || $("#createBackup").disabled,
          "Drive fallback",
        );
        $("#restoreBackup").click();
        check(!!$("#chooseRestore"), "Restore dialog");
        $("#backToStorage").click();
        panel.close();
        // Exercise the actual toolbar, pointer handlers, and animation loop on an isolated board.
        const scene = current();
        const anchorX = (260 - scene.x) / scene.z,
          anchorY = (260 - scene.y) / scene.z;
        const rest = async () => {
          for (let i = 0; i < 90 && cameraFrame; i++) await wait(12);
          check(!cameraFrame, "Camera idle");
        };
        const near = (a, b) => Math.abs(a - b) < 0.0001;
        const base = world.querySelector("article");
        const other = world.querySelector("article:last-child");
        const r = canvas.getBoundingClientRect();
        const wheel = (dy) =>
          canvas.dispatchEvent(
            new WheelEvent("wheel", {
              deltaY: dy,
              bubbles: true,
              cancelable: true,
              clientX: r.left + 260,
              clientY: r.top + 260,
            }),
          );
        for (let i = 0; i < 5; i++) wheel(100);
        await rest();
        check(
          scene.z < 0.4 &&
            near((260 - scene.x) / scene.z, anchorX) &&
            near((260 - scene.y) / scene.z, anchorY),
          "Wheel zoom anchors to pointer",
        );
        wheel(-100);
        await rest();
        check(scene.z > 0.4, "Reverse wheel");
        $("#actual").click();
        await rest();
        check(near(scene.z, 1), "Reset zoom");
        Object.assign(scene, { x: 0, y: 0, z: 1 });
        view();
        const tap = (el, type, x, y) =>
          el.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              button: 0,
              pointerId: 90,
              clientX: x,
              clientY: y,
            }),
          );
        const count = scene.edges.length;
        const dragLink = async () => {
          const a = base.getBoundingClientRect(),
            b = other.getBoundingClientRect();
          canvas.setPointerCapture = () => {};
          tap(
            base.querySelector(".port.bottom"),
            "pointerdown",
            a.left + a.width / 2,
            a.bottom - 3,
          );
          tap(canvas, "pointermove", b.left + b.width / 2, b.top + 20);
          check(
            hovered === other && !!draftLayer.getAttribute("d"),
            "Drag preview",
          );
          tap(canvas, "pointerup", b.left + b.width / 2, b.top + 20);
          delete canvas.setPointerCapture;
          await wait(25);
        };
        await dragLink();
        check(
          scene.edges.length === count + 1 &&
            wireLayer.children.length === count + 1,
          "Drag link",
        );
        const path = wireLayer.lastChild.firstChild;
        const p = path.getPointAtLength(path.getTotalLength() / 2);
        const hit = document.elementFromPoint(
          r.left + scene.x + p.x * scene.z,
          r.top + scene.y + p.y * scene.z,
        );
        check(hit === path, "Connector hit area " + hit?.tagName);
        tap(hit, "pointerdown", r.left + p.x, r.top + p.y);
        check(!$("#unlink").hidden, "Select arrow");
        $("#unlink").click();
        check(scene.edges.length === count, "Unlink");
        base.querySelector(".link").click();
        other.querySelector("textarea").click();
        check(scene.edges.length === count + 1, "Link to card body");
        await dragLink();
        check(scene.edges.length === count, "Repeat link removes edge");
        $("#connect").click();
        base.click();
        other.click();
        check(scene.edges.length === count + 1, "Connector tool");
        base.click();
        other.click();
        $("#hand").click();
        check(
          scene.edges.length === count && !connecting && !link,
          "Leave connector mode",
        );
        zoom(0.5, 240, 240);
        await rest();
        await dragLink();
        check(scene.edges.length === count + 1, "Drag at half zoom");
        const arrow = wireLayer.lastChild.firstChild;
        const before = arrow.getAttribute("d");
        const grip = other.querySelector(".handle");
        const move = (dx, dy) => {
          const box = grip.getBoundingClientRect();
          grip.setPointerCapture = () => {};
          tap(grip, "pointerdown", box.left, box.top);
          tap(grip, "pointermove", box.left + dx, box.top + dy);
          tap(grip, "pointerup", box.left + dx, box.top + dy);
          delete grip.setPointerCapture;
        };
        const editor = other.querySelector("textarea");
        const x0 = scene.cards.at(-1).x;
        editor.dispatchEvent(
          new PointerEvent("pointerdown", {
            button: 2,
            bubbles: true,
            pointerId: 95,
          }),
        );
        check(
          !drag && x0 === scene.cards.at(-1).x,
          "Right button does not move cards",
        );
        editor.dispatchEvent(
          new MouseEvent("contextmenu", {
            button: 2,
            bubbles: true,
            cancelable: true,
            clientX: 530,
            clientY: 260,
          }),
        );
        check(
          !menu.hidden && menu.textContent.includes("Clone"),
          "Block actions",
        );
        await snapshot("menu");
        menu.querySelector('[data-action="fold"]').click();
        check(
          other.offsetHeight === 44 &&
            base.offsetHeight === 203 &&
            boardBox(scene.cards.at(-1))[3] === scene.cards.at(-1).y + 44,
          "Independent block collapse",
        );
        other.querySelector(".fold").click();
        check(
          other.offsetHeight === 203 && arrow.getAttribute("d") === before,
          "Restore block size",
        );
        move(50, 0);
        await wait(60);
        check(
          arrow.getAttribute("d") !== before,
          "Connector follows moving card",
        );
        move(-50, 0);
        await wait(60);
        check(
          arrow.getAttribute("d") === before,
          "Connector returns with card",
        );
        await dragLink();
        base.querySelector(".link").click();
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
        check(
          !link && !connecting && scene.edges.length === count,
          "Escape cancels without a new link",
        );
        zoom(2, 240, 240);
        await rest();
        canvas.setPointerCapture = () => {};
        tap(canvas, "pointerdown", r.left + 80, r.top + 70);
        tap(canvas, "pointermove", r.left + 112, r.top + 105);
        tap(canvas, "pointerup", r.left + 112, r.top + 105);
        delete canvas.setPointerCapture;
        check(
          near(scene.x, 32) && near(scene.y, 35) && !panFrame,
          "Finish pan",
        );
        Object.assign(scene, { x: 0, y: 0 });
        view();
        $("#settings").click();
        $("#theme").click();
        panel.close();
        check(
          !document.documentElement.classList.contains("light"),
          "Dark theme",
        );
        await snapshot("night");
        $("#settings").click();
        $("#theme").click();
        panel.close();
        check(
          state.theme === "light" &&
            document.documentElement.classList.contains("light"),
          "White theme",
        );
        $("#plus").click();
        $("#plus").click();
        await rest();
        check(near(scene.z, 1.5625), "Rapid plus presses");
        $("#minus").click();
        await rest();
        check(near(scene.z, 1.25), "Minus");
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "0", bubbles: true }),
        );
        await rest();
        check(near(scene.z, 1), "Keyboard reset");
        Object.assign(scene, { x: 0, y: 0, z: 1 });
        view();
        const stroke = (el, x, y, length = 80) => {
          const r = el.getBoundingClientRect();
          const emit = (type, dx) =>
            el.dispatchEvent(
              new PointerEvent(type, {
                pointerId: 77,
                clientX: r.left + x + dx,
                clientY: r.top + y,
                bubbles: true,
                button: 0,
              }),
            );
          el.setPointerCapture = () => {};
          emit("pointerdown", 0);
          emit("pointermove", length);
          emit("pointerup", length);
          delete el.setPointerCapture;
        };
        $("#pen").click();
        const change = (sel, val) => {
          const input = $(sel);
          input.value = val;
          input.dispatchEvent(new Event("input"));
        };
        change("#boardInk input[type=color]", "#bb3344");
        change('#boardInk input[aria-label="Stroke width"]', "8");
        change('#boardInk input[aria-label="Opacity"]', "80");
        stroke(canvas, 180, 88);
        const mark = current().ink.at(-1);
        check(
          mark.width === 8 && mark.color === "#bb3344" && mark.opacity === 0.8,
          "Pencil intensity",
        );
        $("#boardInk button[title=Highlighter]").click();
        stroke(canvas, 180, 130);
        check(current().ink.length === 2, "Board marker");
        await snapshot("tools");
        $('#boardInk button[title="Stroke eraser"]').click();
        stroke(canvas, 175, 88);
        check(current().ink.length === 1, "Board erase");
        $("#hand").click();

        $("#newFolder").click();
        submit("Research");
        const folder = state.folders[0];
        editTree(folder, true);
        Array.from(content.querySelectorAll(".row"))
          .find((b) => b.textContent.includes("subgroup"))
          .click();
        submit("Reading");
        check(state.folders[1].parent === folder.id, "Subgroup");
        newBoard(state.folders[1]);
        check(current().parent === state.folders[1].id, "Board in subgroup");
        const moved = current();

        const row = $(".treeRow.active .treeName");
        const tr = $("aside h4").getBoundingClientRect(),
          sr = row.getBoundingClientRect();
        row.setPointerCapture = () => {};
        row.onpointerdown({
          button: 0,
          pointerId: 1,
          clientX: sr.x + 10,
          clientY: sr.y + 12,
        });
        row.onpointermove({ clientX: tr.x + 12, clientY: tr.y + 10 });
        row.onpointerup({ type: "pointerup" });
        check(!moved.parent, "Drag sidebar to root");
        editTree(moved, false);
        check($("#itemName").clientWidth > 350, "Name field size");
        submit("A long board name with spaces");
        check(moved.name === "A long board name with spaces", "Board naming");

        check(moveItem(moved, null, "inside") && !moved.parent, "Drag to root");
        check(
          moveItem(moved, folder, "before") && childrenOf(null)[0] === moved,
          "Reorder whiteboards",
        );
        check(
          moveItem(moved, state.folders[1], "inside") &&
            moved.parent === state.folders[1].id,
          "Move board to subgroup",
        );
        check(
          !moveItem(folder, state.folders[1], "inside"),
          "Prevent cyclic groups",
        );
        editTree(folder, true);
        $("#panel .danger").click();
        $("#confirmDelete").click();
        check(
          state.folders.length === 0 && state.boards.length === 1,
          "Tree deletion",
        );
        historyMove(past, future);
        check(
          state.folders.length === 2 && state.boards.length === 2,
          "Restore tree",
        );
        state.index = 0;
        render();
        const cards = current().cards;
        $("#selectCards").click();
        document.getElementById(cards[1].id).click();
        document.getElementById(cards[2].id).click();
        $("#groupCards").click();
        submit("Connections");
        pick(current().groups[0]);
        pick(cards[0]);
        arrangeGroup();
        submit("Writing");
        check(
          current().groups[0].parent === current().groups[1].id,
          "Nested canvas groups",
        );
        $("#fit").click();
        await snapshot("groups");
        removePicked([current().groups[1]]);
        $("#confirmDelete").click();
        check(
          current().cards.length === 1 && !current().edges.length,
          "Group delete",
        );
        historyMove(past, future);
        check(
          current().cards.length === 4 && current().edges.length === 2,
          "Group undo",
        );
        const target = state.boards[1],
          source = current(),
          sample = source.cards[0];
        checkpoint();
        transferCard(sample, target);
        check(
          current() === target &&
            target.cards.includes(sample) &&
            !source.cards.includes(sample),
          "Transfer a card",
        );
        historyMove(past, future);
        newBoard();
        if (testPdf) {
          const box = canvas.getBoundingClientRect();
          dropResources(
            [{ file: testPdf, title: "Document notes" }],
            box.left + 300,
            box.top + 300,
          );
          const a = $("article");
          for (
            let i = 0;
            i < 240 && !a.querySelector(".cover img")?.naturalWidth;
            i++
          )
            await wait(50);
          check(
            a.querySelector(".cover img")?.naturalWidth > 0 &&
              !a.querySelector("canvas,.reading"),
            "PDF cover only " + a.innerText,
          );
          await snapshot("cover");
          a.querySelector(".expand").click();
          const note = a.querySelector("textarea");
          note.value = "## My notes\n\n- A key idea from page one.";
          note.dispatchEvent(new Event("input"));
          for (
            let i = 0;
            i < 80 && !a.querySelector('.pdfbar button[title="Close PDF"]');
            i++
          )
            await wait(100);
          check(
            a.querySelector("canvas")?.width === 1200,
            "Full-screen PDF: " + a.innerText,
          );
          const pageNo = a.querySelector(".pageNumber");
          const expected = Math.min(2, +pageNo.max);
          if (expected > 1) a.querySelector('[title="Next page"]').click();
          for (let i = 0; i < 80 && pageNo.disabled; i++) await wait(50);
          check(+pageNo.value === expected, "PDF page navigation");
          const surface = a.querySelector(".paper svg");
          a.querySelector('[title="Pencil"]').click();
          stroke(surface, 140, 64);
          a.querySelector('[title="Highlighter"]').click();
          stroke(surface, 140, 150, 230);
          await wait(80);
          check(surface.children.length === 2, "PDF pencil and highlight");
          a.querySelector('[title="Stroke eraser"]').click();
          stroke(surface, 130, 64, 120);
          await wait(60);
          check(surface.children.length === 1, "PDF eraser");
          a.querySelector('[title="Undo annotation"]').click();
          check(surface.children.length === 2, "PDF undo");
          await snapshot("annotated");
          a.querySelector('[title="Close PDF"]').click();
          check(
            !studying &&
              !a.querySelector("canvas,.pdfbar") &&
              a.querySelector(".summary"),
            "PDF release",
          );
          a.querySelector(".expand").click();
          for (
            let i = 0;
            i < 80 && !a.querySelector('[title="Close PDF"]');
            i++
          )
            await wait(50);
          check(
            +a.querySelector(".pageNumber").value === expected &&
              a.querySelectorAll(".paper path").length === 2,
            "Resume annotated PDF",
          );
          a.querySelector('[title="Highlighter"]').click();
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", { key: "l", bubbles: true }),
          );
          check(
            a.classList.contains("stacked") &&
              note.getBoundingClientRect().top >
                a.querySelector(".embed").getBoundingClientRect().top,
            "Stacked notes",
          );
          await snapshot("study");
          leaveStudy();
          check(
            current().cards[0].body === note.value,
            "Study note persistence",
          );
          newBoard();
        }
        if (testSite) {
          webCard(false);
          $("#url").value = testSite;
          $("#urlForm").requestSubmit();
          const id = current().cards.at(-1).id;
          const a = document.getElementById(id);
          check(
            !liveSites.size && !a.querySelector(".native-site"),
            "Only metadata on board",
          );
          if (testSite.includes("127.0.0.1")) {
            for (let i = 0; i < 100 && pendingLinks.size; i++) await wait(50);
            check(
              a.innerText.includes("Frame denied test") &&
                a.innerText.includes("Read locally"),
              "Website metadata " + a.innerText,
            );
          }
          await snapshot("web-card");
          a.querySelector(".loadMedia").click();
          const tab = liveSites.get(id);
          if (!tab) throw Error("Website card not started");
          for (let i = 0; i < 200 && !tab.title; i++)
            await new Promise((r) => setTimeout(r, 100));
          if (!tab.title)
            throw Error("No website title: " + tab.status.textContent);
          if (
            testSite.includes("127.0.0.1") &&
            tab.title !== "Frame denied test"
          )
            throw Error("Wrong page " + tab.title);
          await new Promise((r) => setTimeout(r, 250));
          if (!a.querySelector(".native-site").clientHeight)
            throw Error("Missing web surface");
          if (navigator.userAgent.includes("Linux")) {
            const wanted = JSON.parse(previousLayout)[tab.key].bounds.slice(2);
            const actual = (await send("checkBounds", wanted))[tab.key];
            check(
              near(actual[4], 1) &&
                actual
                  .slice(0, 4)
                  .every((v, i) => Math.abs(v - wanted[i % 2]) <= 1),
              "Native reader bounds",
            );
          }
          await snapshot("site");
          leaveStudy();
          await wait(150);
          check(
            !liveSites.size && !a.querySelector(".native-site"),
            "Website release",
          );
          if (navigator.userAgent.includes("Linux"))
            check(
              !Object.keys(await send("checkBounds", [])).length,
              "Native webview destroyed",
            );
          a.querySelector(".expand").click();
          await wait(400);
          check(
            a.classList.contains("studying") &&
              a.querySelector(".native-site").getBoundingClientRect().width >
                440,
            "Website full screen",
          );
          a.querySelector(".siteControls button:last-child").click();
          check(!studying && !liveSites.size, "Site closed");
        }
        {
          newBoard();
          webCard(true);
          $("#url").value = "https://youtu.be/test_video1";
          $("#urlForm").requestSubmit();
          const c = current().cards[0];
          $("article .expand").click();
          window.siteTitle(liveSites.get(c.id).key, "Cortex:YouTubeError:150");
          check(
            $(".watchExternal") &&
              $(".videoProblem").textContent.includes("150") &&
              !liveSites.size,
            "Restricted embed fallback",
          );
          await snapshot("restricted");
          leaveStudy();
        }
        if (testVideo) {
          newBoard();
          webCard(true);
          $("#url").value = "https://www.youtube.com/watch?v=" + testVideo;
          $("#urlForm").requestSubmit();
          $("article .expand").click();
          const tab = liveSites.get(current().cards[0].id);
          for (let i = 0; i < 150 && tab.title !== "YouTube · Playing"; i++)
            await wait(100);
          await wait(1600);
          check(
            tab.title === "YouTube · Playing",
            "Video player: " + tab.title,
          );
          leaveStudy();
          await wait(300);
          check(!liveSites.size, "Video reader closed");
        }
        newBoard();
        add();
        const original = $("article");
        const heightGrip = original.querySelector(".heightGrip");
        heightGrip.setPointerCapture = () => {};
        tap(heightGrip, "pointerdown", 500, 300);
        tap(heightGrip, "pointermove", 500, 340);
        tap(heightGrip, "pointerup", 500, 340);
        check(
          original.offsetHeight === 243 && current().cards[0].h === 243,
          "Vertical resize",
        );
        delete heightGrip.setPointerCapture;
        openMenu(original, 120, 120);
        menu.querySelector('[data-action="clone"]').click();
        check(
          current().cards.length === 2 &&
            current().cards[0].id !== current().cards[1].id,
          "Clone node",
        );
        const keyEvent = (key) =>
          document.body.dispatchEvent(
            new KeyboardEvent("keydown", { key, bubbles: true }),
          );
        keyEvent("l");
        check(link === activeId, "Link shortcut");
        clearConnection();
        keyEvent("f");
        check(
          current().cards[1].folded && !current().cards[0].folded,
          "Fold keyboard shortcut",
        );
        openMenu(activeBlock(), 100, 100);
        menu.querySelector('[data-action="delete"]').click();
        check(current().cards.length === 1, "Delete node");
        $("#undo").click();
        check(current().cards.length === 2, "Undo node delete");
        newBoard();
        $("#plainText").click();
        let testBlock = $("article");
        check(current().cards[0].kind === "text", "Plain text tool");
        cardCommand(testBlock, "resize");
        $("#resizeBlock input").value = "348";
        $("#resizeBlock").requestSubmit();
        check(testBlock.offsetWidth === 348, "Custom width");
        cardCommand(testBlock, "reset");
        check(testBlock.offsetWidth === 292, "Default size");
        cardCommand(testBlock, "tags");
        $("#tagForm input").value = "Study, History";
        $("#tagForm").requestSubmit();
        testBlock = $("article");
        check(
          testBlock.querySelector(".cardTags").textContent === "Study, History",
          "Tag editing",
        );
        cardCommand(testBlock, "rename");
        check(
          document.activeElement === testBlock.querySelector("input"),
          "Rename block",
        );
        const testTitle = testBlock.querySelector("input");
        testTitle.value =
          "A long folded title that wraps on several lines when full folded titles are enabled";
        testTitle.dispatchEvent(new Event("input"));
        testTitle.blur();
        setDisplay("titles", true);
        cardCommand(testBlock, "fold");
        check(
          testBlock.offsetHeight > 44 &&
            boardBox(current().cards[0])[3] ===
              current().cards[0].y + testBlock.offsetHeight,
          "Folded title and wire bounds",
        );
        cardCommand(testBlock, "fold");
        setDisplay("titles", false);
        cardCommand(testBlock, "clone");
        focusBlock(testBlock);
        setDisplay("focus", true);
        check(
          $("article:last-child").classList.contains("dimmed"),
          "Dim unrelated cards",
        );
        $("#boardOptions").click();
        await snapshot("display");
        toggleDisplay(false);
        setDisplay("links", true);
        chooseSource(testBlock.id);
        finishConnection($("article:last-child").id);
        check(
          !$("article:last-child").classList.contains("dimmed") &&
            !$("article:last-child .incoming").hidden,
          "Incoming links and connected focus",
        );
        setDisplay("links", false);
        setDisplay("focus", false);
        setDisplay("snap", true);
        const testPosition = { x: 32, y: 35 };
        alignCard(testPosition);
        check(
          near(testPosition.x, 33) && near(testPosition.y, 33),
          "Grid snapping",
        );
        setDisplay("snap", false);
        keyEvent("g");
        check(!$("#displayMenu").hidden, "Display shortcut");
        toggleDisplay(false);
        await wait(60);
        check(mapGeometry?.scale > 0, "Minimap rendered");
        for (const mode of ["side", "popup", "tab"]) {
          cardCommand(testBlock, mode);
          check(
            studying === testBlock &&
              testBlock.querySelector("textarea").offsetHeight > 80,
            "Open " + mode,
          );
          leaveStudy();
          check(
            testBlock.parentElement === world && !$("main").inert,
            "Return from " + mode,
          );
        }
        check(!$("#cardTabs").hidden, "Tab retained");
        $("#cardTabs button").click();
        studying.querySelector('[title="Close tab"]').click();
        check($("#cardTabs").hidden && !studying, "Tab close");
        newBoard();
        for (const item of testFiles) {
          importResource(item);
          const a = $("article:last-child");
          const kind = item.kind;
          if (attachmentKinds.includes(kind)) {
            check(
              !a.querySelector("video,audio,.wordPage,.resourcePage"),
              "No active resource on board",
            );
            cardCommand(a, "side");
          }
          if (kind === "docx") {
            for (
              let i = 0;
              i < 60 && !a.querySelector(".wordPage")?.childElementCount;
              i++
            )
              await wait(50);
            check(
              a.querySelector(".wordPage")?.childElementCount > 0,
              "Word preview",
            );
            if (item.title === "cortex-test.docx") {
              await a.querySelector(".wordPage img").decode();
              check(
                a.querySelector(".wordPage table") &&
                  a.innerText.includes("Field notes"),
                "Word headings, table and image",
              );
            }
          } else if (kind === "image") {
            for (
              let i = 0;
              i < 60 && !a.querySelector(".resourcePage img")?.naturalWidth;
              i++
            )
              await wait(50);
            check(
              a.querySelector(".resourcePage img")?.naturalWidth > 0,
              kind + " image " + a.innerText,
            );
          } else if (kind === "text") {
            a.querySelector(".preview").click();
            check(
              a.querySelector(".md").textContent === "# Literal **text**" &&
                !a.querySelector(".md strong"),
              "Plain text",
            );
          } else if (kind === "markdown") {
            check(
              a.querySelector(".md strong")?.textContent === "bold",
              "Markdown import",
            );
          } else {
            for (
              let i = 0;
              i < 100 &&
              !a.querySelector(kind)?.duration &&
              !a.querySelector(".resourceError");
              i++
            )
              await wait(50);
            const player = a.querySelector(kind);
            await snapshot(kind);
            check(
              player?.duration > 0,
              kind + " playback metadata " + a.innerText,
            );
            player.muted = true;
            await togglePlayback(a);
            await wait(300);
            await togglePlayback(a);
            check(player.currentTime > 0 && player.paused, kind + " playing");
          }
          if (kind === "docx" || kind === "image") {
            await snapshot(kind);
            check(
              a.querySelector(".resourcePage").clientHeight > 80,
              "Side panel media",
            );
            if (kind === "docx") {
              await snapshot("side");
              a.querySelector('[title="Zoom in"]').click();
            }
          }
          if (attachmentKinds.includes(kind)) {
            leaveStudy();
            check(
              !a.querySelector("audio,video,.resourcePage,.wordPage"),
              "Reader cleanup",
            );
            if (kind === "docx") {
              cardCommand(a, "side");
              await a.querySelector(".embed").previewReady;
              check(
                a.querySelector(".resourceBar").textContent.includes("125%"),
                "Word zoom restored",
              );
              leaveStudy();
            }
          }
        }
        await save();
        const archive = await cortex.backup("create", { target: "local" });
        check(archive.included >= testFiles.length, "Portable file archive");
        await showTrackedFiles();
        check(
          $("#fileList").innerText.includes("Cortex.png") &&
            $("#fileList code").textContent.includes("Attachments"),
          "Tracked files",
        );
        await snapshot("files");
        panel.close();
        newBoard();
        const restored = JSON.parse(JSON.stringify(state));
        restored.boards[0].name = "Recovered";
        await restoreWorkspace(restored);
        check(
          state.boards[0].name === "Recovered" && !past.length,
          "Restore workspace",
        );
        let refused = false;
        try {
          await restoreWorkspace({ boards: [], index: 0 });
        } catch {
          refused = true;
        }
        check(refused && state === restored, "Reject invalid workspace");
        send("smoke", "passed");
      } catch (e) {
        send("smoke", String(e));
      }
    });
  }
  return {
    version,
    workspace,
    settings: { activity: [] },
    configure: (action, data = {}) => send("settings", { action, ...data }),
    template: () => send("template"),
    importFiles: () => send("importFiles"),
    readImage: (file) => send("readImage", file),
    playMedia: (file) => send("playMedia", file),
    releaseMedia: (url) => send("releaseMedia", url),
    word: (file) => send("word", file),
    saveOriginal: (file) => send("saveOriginal", file),
    backup: (action, options = {}) => send("backup", { ...options, action }),
    contact: () => send("contact"),
    bootstrap: () => send("bootstrap"),
    save: (data) =>
      send("save", data).then(
        () => true,
        () => false,
      ),
    export: (text) => send("export", { text }),
    markdown: (title, text, plain = false) =>
      send("markdown", { title, text, plain }),
    fullscreen: (enabled) => send("fullscreen", enabled),
    sites: (data) => send("sites", data),
    browse: (url) => send("browse", url),
    pdf: () => send("pdf"),
    pdfData: (file, action, options = {}) =>
      send("pdfData", { file, action, ...options }),
    cancelPDF: () => send("cancelPDF"),
    linkMetadata: (url) => send("linkMetadata", url),
    fileDetails: () => send("fileDetails"),
    ask: (d) => send("ask", d),
  };
})();
window.addEventListener("unhandledrejection", (e) =>
  alert(e.reason?.message || String(e.reason)),
);
