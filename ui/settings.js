const prefs = cortex.settings,
  eventsLog = prefs.activity;
function activity(message, category = "Edits") {
  const at = Date.now(),
    first = eventsLog[0];
  if (
    first?.message === message &&
    at - first.at < 3000 &&
    category !== "Edits"
  )
    return;
  const event = { at, category, message: message.slice(0, 300) };
  eventsLog.unshift(event);
  if (eventsLog.length > 300) eventsLog.pop();
  cortex.configure("log", { event }).catch(() => {
    $("#status").textContent = "Activity log unavailable";
  });
  renderLog();
}
function settingsPage(tab, html) {
  show(
    "Settings",
    `<div class="settingsTabs">
    <button id="general">General</button><button id="backup">Backups &amp; storage</button>
    <button id="activity">Activity log</button><button id="shortcutsTab">Shortcuts</button>
    </div><div class="settingsPage">${html}</div>`,
  );
  panel.className = "storage";
  $("#general").onclick = showSettings;
  $("#backup").onclick = showBackups;
  $("#activity").onclick = showActivity;
  $("#shortcutsTab").onclick = showShortcuts;
  $("#" + tab).setAttribute("aria-current", "page");
  panel.scrollTop = 0;
}
function showSettings() {
  settingsPage(
    "general",
    `
    <div class="settingLine"><div><strong>Dark theme</strong><p>Use a dark background across Cortex.</p></div>
      <button id="theme" type="button" role="switch" aria-label="Dark theme"></button></div>
    <form id="frequency"><label for="seconds"><strong>How often should Cortex back up changes?</strong></label>
      <p>Applies to local snapshots and automatic Google Drive updates when enabled. Edits save locally as you work.</p>
      <div class="inlineControls"><input id="seconds" type="number" required min="1" max="86400" step="1">
      <span>seconds</span><button class="primary">Apply</button><span role="status" id="applied"></span></div>
    </form>
    <div class="settingLine"><div><strong>Google Drive</strong><p id="autoSummary"></p></div><button id="manage">Manage backups</button></div>
    <div id="generalLocation"></div>`,
  );
  themeUI();
  $("#theme").onclick = toggleTheme;
  $("#seconds").value = prefs.seconds;
  $("#autoSummary").textContent = prefs.remote
    ? "Automatic updates · " + prefs.remote
    : "Automatic updates are off.";
  $("#manage").onclick = showBackups;
  workspaceDetails($("#generalLocation"));
  const form = $("#frequency"),
    input = $("#seconds"),
    output = $("#applied");
  input.oninput = () => (output.textContent = "");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const seconds = input.valueAsNumber;
    if (!form.reportValidity()) return;
    await cortex.configure("interval", { seconds });
    prefs.seconds = seconds;
    scheduleBackups();
    output.textContent = "Saved";
    activity("Backup interval set to " + seconds + " seconds", "Settings");
  };
}
function showActivity() {
  settingsPage(
    "activity",
    `
    <div class="inlineControls"><select aria-label="Filter activity" id="filterLog">
    <option value="">All activity</option><option>Edits</option><option>Storage</option><option>Drive</option><option>Settings</option><option>Errors</option></select>
    <button id="clearLog">Clear log</button></div>
    <p>Last 300 events on this device, newest first.</p><div id="activityList"></div>`,
  );
  $("#filterLog").onchange = renderLog;
  $("#clearLog").onclick = async () => {
    await cortex.configure("clear");
    eventsLog.length = 0;
    renderLog();
  };
  renderLog();
}
function renderLog() {
  const el = $("#activityList");
  if (!el || !panel.open) return;
  const filter = $("#filterLog").value;
  el.replaceChildren();
  for (const event of eventsLog) {
    if (filter && event.category !== filter) continue;
    const row = document.createElement("div");
    row.className = "logRow";
    row.dataset.kind = event.category;
    const date = new Date(event.at);
    const time = document.createElement("time");
    time.textContent = date.toLocaleTimeString([], { hour12: false });
    time.title = date.toLocaleString();
    const kind = document.createElement("span");
    kind.textContent = event.category;
    row.append(time, kind, document.createTextNode(event.message));
    el.append(row);
  }
  if (!el.childElementCount) el.textContent = "No matching activity.";
}
