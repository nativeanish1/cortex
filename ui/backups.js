// Storage settings and upload jobs are local to this installation. Neither
// is imported from a backup or rolled back with board undo.
function workspaceDetails(parent) {
  const box = document.createElement("div");
  box.className = "workspaceDetails";
  box.innerHTML = "<strong>Project folder</strong><code></code><span></span>";
  box.querySelector("code").textContent = cortex.workspace.folder;
  box.querySelector("span").textContent =
    "Database · " + cortex.workspace.file.split(/[\\/]/).pop();
  icon(
    button(box, "Open project folder", () => cortex.backup("workspace")),
    "folder-open",
  );
  parent.append(box);
}

let uploading = false,
  queue = [],
  transferStatus = "",
  snapshotError = "";
function displayQueue() {
  const footer = $("#syncStatus");
  footer.textContent = snapshotError
    ? "Check backup error"
    : downloading
      ? "Downloading…"
      : uploading
        ? "Uploading ZIP…"
        : queue.length
          ? queue.length + " pending uploads"
          : prefs.remote
            ? autoMessage || "Drive enabled"
            : "";
  footer.hidden = !footer.textContent;
  if ($("#driveLive")) $("#driveLive").textContent = footer.textContent;
  const box = $("#driveQueue");
  if (!box) return;
  box.replaceChildren();
  box.hidden = !queue.length && !transferStatus;
  if (box.hidden) return;
  const status = document.createElement("p");
  status.textContent = transferStatus;
  box.append(status);
  for (const [name, remote] of queue) {
    const row = document.createElement("div");
    row.textContent = remote + " · " + name;
    button(row, "Cancel upload", async () => {
      await cortex.backup("cancel", { name });
      activity("Canceled Drive upload", "Drive");
      queue = await cortex.backup("pending");
      if (!queue.length)
        transferStatus = "Upload canceled. The local ZIP is still available.";
      displayQueue();
    }).disabled = uploading;
    box.append(row);
  }
  if (queue.length && !uploading) button(box, "Retry now", retryUploads);
}

async function retryUploads() {
  if (uploading) return;
  uploading = true;
  try {
    queue = await cortex.backup("pending");
    if (!queue.length) return;
    transferStatus = "Uploading to Google Drive…";
    activity("Uploading ZIP to Google Drive", "Drive");
    displayQueue();
    const errors = await cortex.backup("retry");
    queue = await cortex.backup("pending");
    transferStatus = queue.length
      ? "Saved locally. Will retry automatically. " + (errors[0] || "")
      : "Uploaded to Google Drive · Cortex Backups";
    activity(transferStatus, errors.length ? "Errors" : "Drive");
  } catch (err) {
    transferStatus = "Could not check Drive backups. " + err.message;
  } finally {
    uploading = false;
    displayQueue();
  }
}

let intervalTimer,
  snapshotBusy = false,
  lastSnapshot = 0,
  autoBusy = false,
  failedAt = 0,
  autoMessage = "",
  downloading = false;
function scheduleBackups() {
  clearInterval(intervalTimer);
  intervalTimer = setInterval(() => backupTick(), prefs.seconds * 1000);
}
async function backupTick(force = false) {
  if (force) {
    clearTimeout(timer);
    if (!(await cortex.save(JSON.stringify(state)))) {
      activity("Save failed", "Errors");
      return;
    }
    revision++;
    activity("Saved locally", "Storage");
  }
  if (snapshotBusy) return;
  if (lastSnapshot !== revision || force) {
    snapshotBusy = true;
    const saved = revision;
    try {
      const changed = await cortex.backup("snapshot");
      lastSnapshot = saved;
      if (changed) activity("Created local backup", "Storage");
      if (changed || force) prefs.pending = true;
      snapshotError = "";
    } catch (err) {
      snapshotError = "Automatic backup failed. " + err.message;
      activity(snapshotError, "Errors");
    } finally {
      snapshotBusy = false;
    }
    if ($("#snapshotError")) $("#snapshotError").textContent = snapshotError;
    displayQueue();
  }
  if (
    prefs.remote &&
    prefs.pending &&
    !autoBusy &&
    (force || Date.now() - failedAt >= 30000)
  ) {
    autoBusy = true;
    prefs.pending = false;
    const remote = prefs.remote;
    autoMessage = "Uploading changes…";
    activity("Uploading workspace to Google Drive", "Drive");
    displayQueue();
    try {
      const sent = await cortex.backup("latest");
      autoMessage = "Drive up to date";
      if (sent?.missing) {
        autoMessage = sent.missing + " files unavailable";
        activity("Uploaded workspace · " + autoMessage, "Errors");
      } else
        activity(
          sent ? "Uploaded workspace and linked files" : "Drive up to date",
          "Drive",
        );
      failedAt = 0;
    } catch (err) {
      prefs.pending = true;
      failedAt = Date.now();
      autoMessage = "Drive pending · Will retry";
      activity("Upload pending · " + err.message, "Errors");
    } finally {
      autoBusy = false;
      if (remote !== prefs.remote) autoMessage = "";
      displayQueue();
    }
  }
}
window.addEventListener("cortexReady", () => {
  retryUploads();
  scheduleBackups();
  window.addEventListener("online", () => {
    failedAt = 0;
    retryUploads();
    backupTick();
  });
  setInterval(() => {
    if (queue.length) retryUploads();
  }, 60000);
});

function driveControls() {
  const remote = $("#driveName"),
    toggle = $("#autoToggle"),
    status = $("#autoState"),
    list = $("#driveFiles"),
    result = $("#driveResult");
  function update() {
    toggle.textContent = prefs.remote
      ? "Turn off automatic uploads"
      : "Enable automatic uploads";
    toggle.disabled = !prefs.remote && !remote.value;
    status.textContent = prefs.remote
      ? "Automatic uploads · " +
        prefs.remote +
        " · every " +
        prefs.seconds +
        " s"
      : "Automatic uploads are off";
    $("#browseDrive").disabled = !remote.value;
  }
  remote.onchange = () => {
    list.replaceChildren();
    update();
  };
  toggle.onclick = async () => {
    const name = prefs.remote ? "" : remote.value;
    toggle.disabled = true;
    try {
      await cortex.configure("drive", { remote: name });
      prefs.remote = name;
      prefs.pending = !!name;
      failedAt = 0;
      autoMessage = "";
      activity(
        name
          ? "Enabled automatic Drive backups"
          : "Disabled automatic Drive backups",
        "Settings",
      );
      displayQueue();
      if (name) backupTick(true);
    } finally {
      update();
    }
  };
  $("#browseDrive").onclick = async () => {
    const name = remote.value;
    list.replaceChildren();
    result.textContent = "Looking for Drive backups…";
    try {
      const files = await cortex.backup("list", { remote: name });
      if (remote.value !== name) return;
      result.textContent = files.length
        ? "Download a copy to Backups, then use Restore."
        : "No backups found.";
      for (const file of files) {
        const row = button(list, file, async () => {
          if (downloading) return;
          downloading = true;
          activity("Downloading backup from Drive", "Drive");
          displayQueue();
          result.textContent = "Downloading…";
          try {
            const path = await cortex.backup("download", {
              remote: name,
              name: file,
            });
            result.textContent = "Downloaded to " + path;
            activity("Downloaded backup to Backups", "Drive");
          } catch (err) {
            result.textContent = err.message;
            activity("Download failed · " + err.message, "Errors");
          } finally {
            downloading = false;
            displayQueue();
          }
        });
        row.className = "row";
        icon(row, "download");
      }
    } catch (err) {
      result.textContent = err.message;
      activity("Drive list failed · " + err.message, "Errors");
    }
  };
  update();
  return update;
}

function validateWorkspace(value) {
  const invalid = () => {
    throw Error("This file is not a valid Cortex workspace.");
  };
  if (
    !Array.isArray(value?.boards) ||
    !Number.isInteger(value.index) ||
    !value.boards[value.index] ||
    !Array.isArray(value.folders ?? [])
  )
    invalid();
  const ids = new Set();
  const register = (item) => {
    const existing = document.getElementById(item?.id);
    if (
      typeof item?.id !== "string" ||
      !item.id ||
      ids.has(item.id) ||
      (existing && !existing.matches("#world article, #world .canvasGroup"))
    )
      invalid();
    ids.add(item.id);
  };
  for (const folder of value.folders ?? []) register(folder);
  for (const b of value.boards) {
    if (b?.id != null) register(b);
    if (
      typeof b?.name !== "string" ||
      !Array.isArray(b.cards) ||
      !Array.isArray(b.edges) ||
      !b.edges.every(Array.isArray) ||
      !Array.isArray(b.groups ?? []) ||
      !Array.isArray(b.ink ?? []) ||
      ![b.x, b.y, b.z].every(Number.isFinite) ||
      b.z < 0.000001 ||
      b.z > 100
    )
      invalid();
    for (const group of b.groups ?? []) register(group);
    for (const c of b.cards) {
      register(c);
      if (
        ![c.x, c.y].every(Number.isFinite) ||
        typeof c.title !== "string" ||
        typeof c.body !== "string" ||
        (c.file != null && typeof c.file !== "string") ||
        (c.sourceFile != null && typeof c.sourceFile !== "string") ||
        (attachmentKinds.includes(c.kind) && !c.sourceFile) ||
        (c.url && !/^https?:\/\//i.test(c.url))
      )
        invalid();
      if (c.url) new URL(c.url);
    }
    if (b.ink && !b.ink.every((mark) => typeof (mark?.d ?? mark) === "string"))
      invalid();
  }
}

async function restoreWorkspace(next) {
  validateWorkspace(next);
  clearTimeout(timer);
  if (!(await cortex.save(JSON.stringify(state))))
    throw Error("Could not save current workspace.");
  await cortex.backup("recovery");
  const previous = state;
  function display(workspace) {
    state = workspace;
    liveSites.clear();
    $("#search").value = "";
    boardTools = null;
    $("#boardInk").replaceChildren();
    $("#hand").click();
    themeUI();
    render(false, false);
  }
  try {
    display(next);
    if (!(await cortex.save(JSON.stringify(state))))
      throw Error("Could not save restored workspace.");
  } catch (err) {
    display(previous);
    throw err;
  }
  past = [];
  future = [];
  $("#undo").disabled = $("#redo").disabled = true;
  revision++;
  prefs.pending = true;
  activity("Restored workspace", "Storage");
  $("#status").textContent = "Restored locally";
  panel.close();
}

function showBackups() {
  settingsPage(
    "backup",
    `
    <div id="storageLocation"></div>
    <p>New imports are copied to the Attachments folder in your project.</p>
    <button id="trackedFiles">Workspace files</button>
    <button id="openAttachments">Open imported files</button>
    <div class="storageSection">
      <strong>Local backups</strong>
      <code id="backupPath"></code>
      <p>Snapshot interval · ${prefs.seconds} seconds. The last 10 snapshots link to your local files. Change the interval in General.</p>
      <p id="snapshotError" role="alert"></p>
      <button id="openBackups">Open backups</button>
      <button id="exportWorkspace">Export JSON</button>
      <button id="restoreBackup">Restore…</button>
    </div>
    <div class="storageSection">
      <strong>Portable backup</strong>
      <p>Save an unencrypted ZIP with your boards and imported files.</p>
      <div class="backupActions">
        <select id="destinationBackup" aria-label="Backup destination">
          <option value="local">Local backups folder</option>
          <option value="folder">Choose another folder…</option>
          <option value="drive">Google Drive</option>
        </select>
        <button class="primary" id="createBackup">Back up now</button>
      </div>
      <div id="driveSettings" hidden>
        <select id="driveName" aria-label="Google Drive connection"></select>
        <p id="driveHelp"></p>
        <strong id="autoState"></strong><p id="driveLive"></p>
        <p>Automatic backup updates one JSON per device and uploads a ZIP when the set of imported files changes.</p>
        <button id="autoToggle"></button><button id="browseDrive">Download from Drive</button>
        <p id="driveResult"></p><div id="driveFiles"></div>
        <button id="setupDrive">Setup guide</button>
        <button id="refreshDrives">Refresh connections</button>
      </div>
      <p id="backupResult" role="status"></p>
      <div id="driveQueue" role="status" hidden></div>
    </div>`,
  );

  workspaceDetails($("#storageLocation"));
  $("#backupPath").textContent = cortex.workspace.backups;
  $("#snapshotError").textContent = snapshotError;
  $("#trackedFiles").onclick = showTrackedFiles;
  $("#openAttachments").onclick = () => cortex.backup("attachments");
  $("#openBackups").onclick = () => cortex.backup("open");
  $("#exportWorkspace").onclick = async () => {
    if (await cortex.export(JSON.stringify(state, null, 2)))
      activity("Exported workspace JSON", "Storage");
  };
  const target = $("#destinationBackup"),
    remote = $("#driveName"),
    create = $("#createBackup"),
    result = $("#backupResult"),
    help = $("#driveHelp");
  $("#setupDrive").onclick = () => cortex.browse("https://rclone.org/drive/");
  const updateDrive = driveControls();
  async function refresh() {
    remote.replaceChildren();
    remote.hidden = true;
    create.disabled = true;
    help.textContent = "Looking for Google Drive connections…";
    const names = await cortex.backup("drives").catch(() => []);
    if (!remote.isConnected) return;
    for (const name of names) remote.add(new Option(name, name));
    if (names.includes(prefs.remote)) remote.value = prefs.remote;
    remote.hidden = !names.length;
    updateDrive();
    create.disabled = target.value === "drive" && !names.length;
    help.textContent = names.length
      ? "Uploads a copy to Cortex Backups on this Drive. Offline uploads wait on this computer and retry while Cortex is open."
      : "Install rclone and run rclone config in a terminal to connect Google Drive. Then refresh, or choose a synced folder above.";
  }
  $("#refreshDrives").onclick = refresh;
  target.onchange = () => {
    $("#driveSettings").hidden = target.value !== "drive";
    create.disabled = false;
    create.textContent =
      target.value === "drive" ? "Back up to Drive" : "Back up now";
    if (target.value === "drive") return refresh();
  };
  create.onclick = async () => {
    const refreshButton = $("#refreshDrives");
    create.disabled =
      target.disabled =
      remote.disabled =
      refreshButton.disabled =
        true;
    result.textContent = "Preparing backup…";
    activity("Preparing ZIP backup", "Storage");
    try {
      if (!(await cortex.save(JSON.stringify(state))))
        throw Error("Local save failed.");
      const backup = await cortex.backup("create", {
        target: target.value,
        remote: remote.value,
      });
      if (!backup) {
        result.textContent = "";
        return;
      }
      result.textContent =
        "Saved " +
        backup.file +
        " · " +
        backup.included +
        " files included" +
        (backup.missing
          ? " · " + backup.missing + " missing or unreadable"
          : "");
      activity(
        "Saved ZIP · " +
          backup.included +
          " files included · " +
          backup.missing +
          " missing",
        "Storage",
      );
      if (target.value === "drive") {
        queue = await cortex.backup("pending");
        await retryUploads();
      }
    } catch (err) {
      result.textContent = "Backup failed. " + err.message;
      activity(result.textContent, "Errors");
    } finally {
      create.disabled =
        target.disabled =
        remote.disabled =
        refreshButton.disabled =
          false;
    }
  };
  if (prefs.remote) {
    target.value = "drive";
    target.onchange();
  }
  $("#restoreBackup").onclick = () => {
    show(
      "Restore workspace",
      `<p>Choose a trusted Cortex ZIP or JSON file to replace all boards. Cortex saves a recovery copy of the current workspace first.</p>
      <p>Use Download from Drive first to include linked files in your latest backup. Local JSON snapshots need the files at their saved paths.</p>
      <button id="backToStorage">Cancel</button>
      <button class="primary" id="chooseRestore">Choose backup…</button>
      <p role="alert" id="restoreError"></p>`,
    );
    $("#backToStorage").onclick = showBackups;
    const choose = $("#chooseRestore"),
      error = $("#restoreError");
    choose.onclick = async () => {
      choose.disabled = true;
      error.textContent = "";
      try {
        const next = await cortex.backup("restore");
        if (next && choose.isConnected && panel.open)
          await restoreWorkspace(next);
      } catch (err) {
        error.textContent = "Restore failed. " + err.message;
        activity(error.textContent, "Errors");
      } finally {
        choose.disabled = false;
      }
    };
  };
  displayQueue();
}

async function showTrackedFiles() {
  settingsPage(
    "backup",
    `<button id="storageBack">Back to storage</button>
    <h4>Workspace files</h4><p id="fileStats">Checking local copies…</p>
    <input id="findFile" type="search" placeholder="Search by title, board or path" aria-label="Search files">
    <div id="fileList"></div>`,
  );
  $("#storageBack").onclick = showBackups;
  const search = $("#findFile"),
    list = $("#fileList"),
    stats = $("#fileStats");
  const records = state.boards.flatMap((b) =>
    b.cards
      .filter((c) => c.file || c.sourceFile)
      .map((c) => ({ b, c, file: c.file || c.sourceFile })),
  );
  records.sort((x, y) => (y.c.lastOpened || 0) - (x.c.lastOpened || 0));
  let sizes = {};
  const formatSize = (n) =>
    n >= 1048576
      ? (n / 1048576).toFixed(1) + " MiB"
      : Math.ceil(n / 1024) + " KiB";
  search.oninput = () => {
    const query = search.value.toLowerCase().trim();
    list.replaceChildren();
    for (const { b, c, file } of records) {
      if (![c.title, b.name, file].join(" ").toLowerCase().includes(query))
        continue;
      const item = document.createElement("div");
      item.className = "workspaceDetails";
      const title = document.createElement("strong"),
        path = document.createElement("code"),
        meta = document.createElement("span");
      title.textContent = c.title || file.split(/[\\/]/).pop();
      path.textContent = file;
      const size = sizes[file];
      meta.textContent = [
        b.name,
        file.split(".").pop().toUpperCase(),
        size === null
          ? "Missing file"
          : Number.isFinite(size)
            ? formatSize(size)
            : "",
        progressLabel(c),
        c.lastOpened ? "Opened " + new Date(c.lastOpened).toLocaleString() : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (size === null) meta.className = "danger";
      item.append(title, meta, path);
      button(item, "Go to card", () => {
        panel.close();
        state.index = state.boards.indexOf(b);
        b.z = 1;
        b.x = canvas.clientWidth / 2 - c.x - (c.w || 292) / 2;
        b.y = canvas.clientHeight / 2 - c.y - (c.folded ? 44 : c.h || 203) / 2;
        render();
        focusBlock(document.getElementById(c.id));
      });
      list.append(item);
    }
    if (!list.children.length)
      list.textContent = query
        ? "No matching files."
        : "Import a file to track it here.";
  };
  search.focus();
  try {
    await save();
    sizes = await cortex.fileDetails();
    if (!list.isConnected) return;
    const unique = [...new Set(records.map((r) => r.file))],
      available = unique.filter((file) => Number.isFinite(sizes[file]));
    stats.textContent =
      unique.length +
      " files on " +
      records.length +
      " cards · " +
      formatSize(available.reduce((sum, file) => sum + sizes[file], 0)) +
      " available · " +
      (unique.length - available.length) +
      " missing";
  } catch {
    stats.textContent = "Could not check local files.";
  }
  search.oninput();
}
