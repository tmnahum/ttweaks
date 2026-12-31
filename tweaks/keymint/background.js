(() => {
  const browser = globalThis.browser ?? chrome;
  const K = Keymint;
  const NEVER = -1;
  const AUTO_LOCK_MINUTES = [1, 5, 15, 30, 60, 0, NEVER];
  async function lock() {
    await browser.storage.local.remove("keymint.persistentKey");
    await browser.storage.session.remove("keymint.session");
  }
  async function autoLockMinutes() {
    const { "keymint.autoLockMinutes": autoLockMinutes = 15 } =
      await browser.storage.local.get("keymint.autoLockMinutes");
    return AUTO_LOCK_MINUTES.includes(autoLockMinutes) ? autoLockMinutes : 15;
  }
  async function vaultState() {
    const { "keymint.vault": vault } = await browser.storage.local.get("keymint.vault");
    if (vault && (await autoLockMinutes()) === NEVER) {
      const { "keymint.persistentKey": key } = await browser.storage.local.get("keymint.persistentKey");
      if (key) return { vault, session: { key, expires: null }, accounts: await K.open(vault, key) };
    }
    const { "keymint.session": session } = await browser.storage.session.get("keymint.session");
    if (!session || (session.expires !== null && session.expires <= Date.now())) {
      if (session) await browser.storage.session.remove("keymint.session");
      return { vault };
    }
    return { vault, session, accounts: vault ? await K.open(vault, session.key) : [] };
  }
  async function save(accounts, state) {
    await browser.storage.local.set({
      "keymint.vault": await K.seal(accounts, state.session.key, state.vault.salt),
      "keymint.origins": [...new Set(accounts.map((a) => a.origin).filter(Boolean))],
    });
  }
  async function handle(m, sender) {
    if (!m || typeof m.type !== "string") throw Error("Invalid request.");
    const internal = ["popup.html", "import.html"].some(
      (page) => sender.url === browser.runtime.getURL("settings/keymint/" + page),
    );
    const restoring = m.type === "restore" && sender.url === browser.runtime.getURL("settings/keymint/restore.html");
    if (!internal && !restoring && !["matches", "code"].includes(m.type)) throw Error("Not permitted.");
    if (!(await browser.storage.local.get("keymint.enabled"))["keymint.enabled"])
      throw Error("2FA codes are disabled.");
    const state = await vaultState();
    if (m.type === "status")
      return {
        exists: !!state.vault,
        unlocked: !!state.session,
        expires: state.session?.expires,
        autoLockMinutes: await autoLockMinutes(),
      };
    if (m.type === "autoLock") {
      if (!AUTO_LOCK_MINUTES.includes(m.minutes)) throw Error("Choose a valid auto-lock duration.");
      if (m.minutes !== NEVER) await browser.storage.local.remove("keymint.persistentKey");
      await browser.storage.local.set({ "keymint.autoLockMinutes": m.minutes });
      return true;
    }
    if (m.type === "restore" && !restoring) throw Error("Not permitted.");
    if (restoring && state.vault) throw Error("A vault already exists. Restore requires a fresh installation.");
    if (m.type === "unlock" || restoring) {
      if (typeof m.password !== "string" || m.password.length < 10)
        throw Error("Use a password of at least 10 characters.");
      const backup = restoring ? m.backup : null;
      if (restoring && (backup?.version !== 1 || typeof backup.data !== "string" ||
          typeof backup.iv !== "string" || typeof backup.salt !== "string" || !/^[A-Za-z0-9+/]{22}==$/.test(backup.salt)))
        throw Error("Choose an encrypted Keymint backup.");
      const salt = backup?.salt || state.vault?.salt || K.b64(crypto.getRandomValues(new Uint8Array(16)));
      const key = await K.derive(m.password, salt);
      if (restoring) {
        let accounts;
        try {
          accounts = (await K.open(backup, key)).map(K.account);
        } catch {
          throw Error("Incorrect password or damaged backup. No accounts were saved.");
        }
        await save(accounts, { session: { key }, vault: { salt } });
      } else if (state.vault) {
        try {
          await K.open(state.vault, key);
        } catch {
          throw Error("Incorrect vault password.");
        }
      } else await browser.storage.local.set({ "keymint.vault": await K.seal([], key, salt) });
      const minutes = await autoLockMinutes();
      await lock();
      if (minutes === NEVER) {
        await browser.storage.local.set({ "keymint.persistentKey": key });
        return true;
      }
      await browser.storage.session.set({
        "keymint.session": { key, expires: minutes === 0 ? null : Date.now() + minutes * 60 * 1000 },
      });
      return true;
    }
    if (m.type === "lock") {
      await lock();
      return true;
    }
    if (!state.session) {
      if (m.type === "matches") return { locked: true, accounts: [] };
      throw Error("Unlock the 2FA vault in ttweaks first.");
    }
    if (m.type === "backup") return state.vault;
    let accounts = state.accounts;
    if (!internal) {
      if (sender.frameId !== 0 || !sender.tab || !sender.url) throw Error("Top-level pages only.");
      const pageOrigin = K.origin(sender.url);
      const tab = await browser.tabs.get(sender.tab.id);
      if (K.origin(tab.url) !== pageOrigin) throw Error("Page changed; try again.");
      accounts = accounts.filter((a) => a.origin === pageOrigin);
    }
    if (m.type === "list")
      return Promise.all(
        accounts.map(async ({ secret, ...a }) => ({ ...a, code: await K.totp({ ...a, secret }) })),
      );
    if (m.type === "matches")
      return {
        locked: false,
        accounts: accounts.map(({ id, name, mode, digits }) => ({ id, name, mode, digits })),
      };
    if (m.type === "code") {
      const a = accounts.find((a) => a.id === m.id);
      if (!a) throw Error("No matching account.");
      return { code: await K.totp(a) };
    }
    if (m.type === "import") {
      const keys = new Set(accounts.map((a) => a.secret));
      const additions = [];
      for (const item of m.accounts) {
        const a = K.account({ ...item, id: undefined, mode: "auto" });
        if (keys.has(a.secret)) continue;
        if (a.origin && !(await browser.permissions.contains({ origins: [K.pattern(a.origin)] })))
          throw Error("Allow website access before importing.");
        keys.add(a.secret);
        additions.push(a);
      }
      if (additions.length) await save([...accounts, ...additions], state);
      return additions.length;
    }
    if (m.type === "associate") {
      const origin = K.origin(m.origin);
      if (!(await browser.permissions.contains({ origins: [K.pattern(origin)] })))
        throw Error("Allow website access first.");
      await save(
        accounts.map((a) => (a.id === m.id ? { ...a, origin, mode: "auto" } : a)),
        state,
      );
      return true;
    }
    if (m.type === "save") {
      const a = K.account(m.account);
      if (!(await browser.permissions.contains({ origins: [K.pattern(a.origin)] })))
        throw Error("Allow access to this website to enable filling.");
      await save([...accounts.filter((x) => x.id !== a.id), a], state);
      return true;
    }
    if (m.type === "mode") {
      await save(
        accounts.map((a) => (a.id === m.id ? { ...a, mode: m.mode === "auto" ? "auto" : "box" } : a)),
        state,
      );
      return true;
    }
    if (m.type === "delete") {
      await save(
        accounts.filter((a) => a.id !== m.id),
        state,
      );
      return true;
    }
    throw Error("Unknown request.");
  }
  // Serialize vault operations so concurrent popup requests cannot overwrite updates.
  let queue = Promise.resolve();
  browser.runtime.onMessage.addListener((m, sender, respond) => {
    if (m?.channel !== "keymint") return;
    const result = queue.then(() => handle(m, sender));
    queue = result.catch(() => {});
    result.then(
      (data) => respond({ ok: true, data }),
      (error) => respond({ ok: false, error: error.message }),
    );
    return true;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    const change = changes["keymint.enabled"];
    if (area === "local" && change && !change.newValue) {
      queue = queue.then(lock).catch(console.error);
    }
  });
})();
