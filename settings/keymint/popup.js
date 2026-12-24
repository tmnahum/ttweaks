const browserAPI = globalThis.browser ?? chrome;
const $ = (id) => document.getElementById(id);
let list = [],
  activeTab,
  exists = false,
  busy = false;
async function request(type, extra = {}) {
  const r = await browserAPI.runtime.sendMessage({ channel: "keymint", type, ...extra });
  if (!r.ok) throw Error(r.error);
  return r.data;
}
function notice(message = "", error = false) {
  $("notice").textContent = message;
  $("notice").className = error ? "error" : "";
}
function view(id) {
  for (const name of ["gate", "vault", "editor"]) $(name).hidden = name !== id;
  $("lock").hidden = id === "gate";
}
async function refresh() {
  const status = await request("status");
  exists = status.exists;
  $("auto-lock").value = String(status.autoLockMinutes);
  if (!status.unlocked) {
    list = [];
    $("accounts").replaceChildren();
    view("gate");
    $("gate-title").textContent = exists ? "Unlock your vault" : "A home for your codes";
    $("unlock-button").textContent = exists ? "Unlock vault" : "Create encrypted vault";
    $("restore").hidden = exists;
    $("confirm-label").hidden = exists;
    $("confirm").required = !exists;
    return;
  }
  list = await request("list");
  if ($("editor").hidden) view("vault");
  render();
}
function el(tag, text, className) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (className) e.className = className;
  return e;
}
function render() {
  const query = $("search").value.toLowerCase();
  $("accounts").replaceChildren();
  for (const a of list.filter((a) => (a.name + " " + a.origin).toLowerCase().includes(query))) {
    const card = el("article", null, "card");
    card.dataset.id = a.id;
    card.append(el("h3", a.name), el("div", a.origin, "site"));
    const row = el("div", null, "code-row");
    const code = el("span", a.code.replace(/(.{3,4})(.{3,4})$/, "$1 $2"), "code");
    const remaining = a.period - (Math.floor(Date.now() / 1000) % a.period);
    row.append(code, el("span", `${remaining}s`, "time"));
    card.append(row);
    const progress = el("progress");
    progress.max = a.period;
    progress.value = remaining;
    progress.setAttribute("aria-label", "Time until code refresh");
    card.append(progress);
    const actions = el("div", null, "actions");
    const copy = el("button", "Copy");
    copy.onclick = () =>
      run(async () => {
        const { code } = await request("code", { id: a.id });
        await navigator.clipboard.writeText(code);
        notice("Code copied.");
      });
    const fill = el("button", "Fill");
    fill.hidden = !activeTab?.url || new URL(activeTab.url).origin !== a.origin;
    fill.onclick = () =>
      run(async () => {
        if (!activeTab?.id || Keymint.origin(activeTab.url) !== a.origin)
          throw Error("Open the associated website first.");
        const r = await browserAPI.tabs.sendMessage(activeTab.id, { type: "keymint.fillFocused", id: a.id });
        if (!r.ok) throw Error(r.error);
        window.close();
      });
    const mode = el("select");
    mode.setAttribute("aria-label", `Filling behavior for ${a.name}`);
    for (const [value, label] of [
      ["box", "Fill box"],
      ["auto", "Automatic"],
    ]) {
      const opt = el("option", label);
      opt.value = value;
      mode.append(opt);
    }
    mode.value = a.mode;
    mode.onchange = () =>
      run(async () => {
        await request("mode", { id: a.id, mode: mode.value });
        await refresh();
      });
    const remove = el("button", "Delete", "danger");
    remove.onclick = () => {
      if (confirm(`Delete ${a.name}? Keep a backup of its setup key or recovery codes before deleting.`))
        run(async () => {
          await request("delete", { id: a.id });
          await refresh();
        });
    };
    const website = el("button", "Set website");
    website.onclick = () =>
      run(async () => {
        const [tab] = await browserAPI.tabs.query({ active: true, currentWindow: true });
        let suggestion = "https://";
        try {
          suggestion = Keymint.origin(tab.url);
        } catch {
          // Restricted tabs and the standalone vault have no eligible website.
        }
        const origin = prompt("Website to automatically fill for " + a.name, suggestion);
        if (!origin) return;
        await request("associate", { id: a.id, origin });
        await refresh();
      });
    actions.append(copy, fill, a.origin ? mode : website, remove);
    card.append(actions);
    $("accounts").append(card);
  }
  if (!$("accounts").childElementCount)
    $("accounts").append(
      el(
        "p",
        list.length ? "No matching accounts." : "Add your first account to start generating codes.",
        "empty",
      ),
    );
}
async function run(fn) {
  try {
    notice();
    await fn();
  } catch (e) {
    notice(e.message, true);
  }
}
$("unlock-form").onsubmit = (e) => {
  e.preventDefault();
  run(async () => {
    if (!exists && $("password").value !== $("confirm").value) throw Error("Passwords do not match.");
    $("unlock-button").disabled = true;
    try {
      await request("unlock", { password: $("password").value });
      $("password").value = "";
      $("confirm").value = "";
      await refresh();
    } finally {
      $("unlock-button").disabled = false;
    }
  });
};
$("auto-lock").onchange = () =>
  run(async () => {
    const select = $("auto-lock");
    select.disabled = true;
    try {
      await request("autoLock", { minutes: Number(select.value) });
      notice("Auto-lock setting saved.");
    } catch (e) {
      await refresh();
      throw e;
    } finally {
      select.disabled = false;
    }
  });
$("backup").onclick = () => run(async () => {
  const vault = await request("backup");
  const link = document.createElement("a");
  link.download = "keymint-" + new Date().toISOString().slice(0, 10) + ".json";
  link.href = URL.createObjectURL(new Blob([JSON.stringify(vault)], { type: "application/json" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});
$("lock").onclick = () =>
  run(async () => {
    await request("lock");
    $("account-form").reset();
    await refresh();
  });
$("search").oninput = render;
$("add").onclick = () => {
  notice();
  $("account-form").reset();
  try {
    $("origin").value = Keymint.origin(activeTab.url);
  } catch {}
  view("editor");
  $("name").focus();
};
$("cancel").onclick = () => {
  $("account-form").reset();
  view("vault");
  notice();
};
$("account-form").onsubmit = (e) => {
  e.preventDefault();
  if (busy) return;
  let a;
  try {
    a = Keymint.account(
      Object.fromEntries(
        ["name", "secret", "origin", "mode", "digits", "period", "algorithm"].map((k) => [k, $(k).value]),
      ),
    );
  } catch (e) {
    notice(e.message, true);
    return;
  }
  busy = true;
  $("save").disabled = true;
  run(async () => {
    try {
      await request("save", { account: a });
      $("account-form").reset();
      view("vault");
      await refresh();
      notice("Account saved.");
    } finally {
      busy = false;
      $("save").disabled = false;
    }
  });
};
browserAPI.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes["keymint.enabled"] && !changes["keymint.enabled"].newValue)
    location.replace("../index.html");
});
run(async () => {
  [activeTab] = await browserAPI.tabs.query({ active: true, currentWindow: true });
  await refresh();
});
// Update only code text so keyboard focus and open menus remain intact.
let ticking = false;
setInterval(async () => {
  if (ticking || busy) return;
  ticking = true;
  try {
    const status = await request("status");
    if (!status.unlocked) {
      if ($("gate").hidden) {
        $("account-form").reset();
        await refresh();
      }
      return;
    }
    if ($("vault").hidden) return;
    list = await request("list");
    for (const card of $("accounts").children) {
      const a = list.find((x) => x.id === card.dataset.id);
      if (!a) continue;
      const remaining = a.period - (Math.floor(Date.now() / 1000) % a.period);
      card.querySelector(".code").textContent = a.code.replace(/(.{3,4})(.{3,4})$/, "$1 $2");
      card.querySelector(".time").textContent = `${remaining}s`;
      card.querySelector("progress").value = remaining;
    }
  } catch (e) {
    notice(e.message, true);
  } finally {
    ticking = false;
  }
}, 1000);
