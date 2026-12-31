const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const K = require("../tweaks/keymint/core.js");
test("background protects vault operations and exact-origin codes", async () => {
  let listener;
  const local = { "keymint.enabled": true },
    session = {};
  const area = (obj) => ({
    get: async (key) => ({ [key]: obj[key] }),
    set: async (data) => Object.assign(obj, data),
    remove: async (key) => {
      delete obj[key];
    },
  });
  let changed;
  const event = { addListener() {} };
  const browser = {
    storage: { onChanged: { addListener: (l) => (changed = l) }, local: area(local), session: area(session) },
    runtime: {
      getURL: (p) => "moz-extension://test/" + p,
      onMessage: { addListener: (l) => (listener = l) },
      onInstalled: event,
      onStartup: event,
    },
    permissions: { contains: async () => true, onRemoved: event },
    tabs: { get: async () => ({ url: "https://example.com/login" }) },
  };
  vm.runInNewContext(fs.readFileSync("tweaks/keymint/background.js", "utf8"), {
    Keymint: K,
    browser,
    crypto,
    Date,
    console,
  });
  const popup = { url: "moz-extension://test/settings/keymint/popup.html" },
    site = { tab: { id: 1 }, frameId: 0, url: "https://example.com/login" };
  const send = (type, extra = {}, sender = popup) =>
    new Promise((resolve) => listener({ channel: "keymint", type, ...extra }, sender, resolve));
  assert.equal((await send("status")).data.autoLockMinutes, 15);
  assert.equal((await send("unlock", { password: "correct horse battery" })).ok, true);
  assert.ok(Math.abs(session["keymint.session"].expires - Date.now() - 15 * 60000) < 1000);
  assert.equal(
    (
      await send("save", {
        account: { name: "Test", origin: "https://example.com", secret: "JBSWY3DPEHPK3PXP" },
      })
    ).ok,
    true,
  );
  const matches = await send("matches", {}, site);
  assert.equal(matches.data.accounts.length, 1);
  assert.equal(matches.data.accounts[0].secret, undefined);
  const id = matches.data.accounts[0].id;
  assert.match((await send("code", { id }, site)).data.code, /^\d{6}$/);
  for (const type of ["list", "save", "delete", "unlock", "lock", "autoLock"])
    assert.equal((await send(type, {}, site)).ok, false);
  assert.equal((await send("code", { id }, { ...site, url: "https://evil.example.com" })).ok, false);
  assert.equal((await send("code", { id }, { ...site, frameId: 2 })).ok, false);
  await send("lock");
  assert.equal((await send("code", { id }, site)).ok, false);
  assert.equal((await send("unlock", { password: "incorrect password" })).ok, false);
  await send("unlock", { password: "correct horse battery" });
  session["keymint.session"].expires = 0;
  assert.equal((await send("code", { id }, site)).ok, false);
  for (const minutes of [-2, 2, "15", null, Infinity])
    assert.equal((await send("autoLock", { minutes })).ok, false);
  for (const minutes of [1, 5, 15, 30, 60, 0]) {
    assert.equal((await send("autoLock", { minutes })).ok, true);
    assert.equal((await send("status")).data.unlocked, false);
    assert.equal((await send("status")).data.autoLockMinutes, minutes);
    assert.equal(local["keymint.autoLockMinutes"], minutes);
    await send("unlock", { password: "correct horse battery" });
    if (minutes === 0) {
      assert.equal(session["keymint.session"].expires, null);
      assert.equal((await send("code", { id }, site)).ok, true);
    } else {
      assert.ok(Math.abs(session["keymint.session"].expires - Date.now() - minutes * 60000) < 1000);
      session["keymint.session"].expires = Date.now() - 1;
      assert.equal((await send("code", { id }, site)).ok, false);
    }
    await send("lock");
    assert.equal((await send("code", { id }, site)).ok, false);
  }
  await send("unlock", { password: "correct horse battery" });
  local["keymint.enabled"] = false;
  assert.equal((await send("code", { id }, site)).ok, false);
  local["keymint.enabled"] = true;
  delete session["keymint.session"]; // Browser restart clears session storage, retaining local settings.
  assert.equal((await send("status")).data.unlocked, false);
  assert.equal((await send("status")).data.autoLockMinutes, 0);
  for (const action of ["lock", "disable", "change"]) {
    assert.equal((await send("autoLock", { minutes: -1 })).ok, true);
    assert.equal((await send("status")).data.unlocked, false);
    await send("unlock", { password: "correct horse battery" });
    delete session["keymint.session"];
    assert.equal((await send("code", { id }, site)).ok, true);
    assert.equal((await send("status")).data.expires, null);
    if (action === "disable") changed({ "keymint.enabled": { newValue: false } }, "local");
    else if (action === "change") await send("autoLock", { minutes: 0 });
    else await send("lock");
    assert.equal((await send("status")).data.unlocked, false);
    assert.equal(local["keymint.persistentKey"], undefined);
  }
});
