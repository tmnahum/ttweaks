const $ = selector => document.querySelector(selector);
const statusLine = $('[role="status"]');
const automatic = typeof window.showDirectoryPicker === "function" && location.protocol === "chrome-extension:";
let current;

async function refresh() {
  const remote = await backups.server();
  $("#server-form").hidden = Boolean(remote);
  $("#server-actions").hidden = !remote;
  $("#server-info").textContent = remote ? [remote.url, "Last sync " +
    new Date(remote.saved).toLocaleString(), remote.error].filter(Boolean).join("\n") : "";
  if (!automatic) return;
  current = await backups.connection();
  $("#automatic").hidden = false;
  $("#choose").textContent = current?.sync ? "Change folder" : current ? "Choose folder to enable sync" : "Choose folder";
  $("#save").textContent = current?.sync ? "Sync now" : "Back up now";
  $("#disconnect").hidden = $("#save").hidden = !current;
  $("#resume").hidden = !current || await current.folder.queryPermission({ mode: "readwrite" }) === "granted";
  $("#location").textContent = current ? [
    current.sync ? "Sync enabled" : "Backup only. Choose this folder again to enable sync.",
    current.folder.name + "/" + current.name,
    current.saved ? "Last backup " + new Date(current.saved).toLocaleString() : "No backup yet",
    current.error || (!$("#resume").hidden ? "Backups paused. Allow folder access to resume." : "")
  ].filter(Boolean).join("\n") : "";
}

async function perform(task) {
  statusLine.textContent = "";
  const buttons = document.querySelectorAll("button");
  buttons.forEach(button => button.disabled = true);
  try {
    await task();
  } catch (error) {
    if (error.name !== "AbortError") statusLine.textContent = error.message;
  } finally {
    buttons.forEach(button => button.disabled = false);
    await refresh();
  }
}

$("#choose").onclick = () => perform(async () => {
  const folder = await window.showDirectoryPicker({ id: "ttweaks", startIn: "documents", mode: "readwrite" });
  await backups.run("manual", folder);
});
$("#resume").onclick = () => perform(async () => {
  await current.folder.requestPermission({ mode: "readwrite" });
  await backups.run("manual");
});
$("#save").onclick = () => perform(() => backups.run("manual"));
$("#disconnect").onclick = () => perform(async () => {
  await backups.run("disconnect");
  statusLine.textContent = "Disconnected. Existing files stay on disk.";
});

$("#export").onclick = () => perform(async () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(await backups.exportCopy())], { type: "application/json" }));
  link.download = "ttweaks-" + new Date().toISOString().slice(0, 10) + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});

let pending;
function cancel() {
  pending = null;
  $("#review").hidden = true;
}
$("#cancel").onclick = cancel;
const input = $("input[type=file]");
$("#restore").onclick = () => input.click();
input.onchange = () => perform(async () => {
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  cancel();
  pending = backups.parse(await file.text());
  $("#summary").textContent = `${file.name} contains ${Object.keys(pending.notes).length} notes and ${pending.totals.length} screen time counters. Merge into this browser?`;
  $("#review").hidden = false;
});
$("#merge").onclick = () => perform(async () => {
  const data = pending;
  cancel();
  const count = Object.keys(data.notes).length;
  const added = await backups.restore(data);
  statusLine.textContent = `Restored ${added} notes. Kept ${count - added} existing notes. Screen time merged.`;
  if (automatic && current) await backups.run("manual");
});

window.addEventListener("focus", refresh);
refresh();

$("#server-form").onsubmit = event => {
  event.preventDefault();
  perform(async () => {
    const password = $("#password").value;
    $("#password").value = "";
    await backups.runServer("connect", $("#address").value, password);
    statusLine.textContent = "Server connected and synced.";
  });
};
$("#server-sync").onclick = () => perform(() => backups.runServer());
$("#server-stop").onclick = () => perform(async () => {
  await backups.runServer("disconnect");
  statusLine.textContent = "Disconnected. The encrypted backup stays on the server.";
});
