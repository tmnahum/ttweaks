// Shared by the standalone settings tab and Chromium service worker.
const backups = (() => {
  const { storage, alarms } = globalThis.browser ?? chrome;
  const isNote = key => /^note\.(page|website)\..+/.test(key);
  const alarm = "ttweaks.backup";

  async function totals(rows) {
    const db = await openScreentime();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction("totals", rows ? "readwrite" : "readonly");
        const store = tx.objectStore("totals");
        tx.onabort = () => reject(tx.error);
        if (rows) {
          // Compare within the transaction so live tracking can't lose an increment.
          for (const [key, value] of rows) {
            const read = store.get(key);
            read.onsuccess = () => {
              if ((read.result ?? 0) < value) store.put(value, key);
            };
          }
          tx.oncomplete = () => resolve();
        } else {
          const keys = store.getAllKeys(), values = store.getAll();
          tx.oncomplete = () => resolve(keys.result.map((key, i) => [key, values.result[i]]));
        }
      });
    } finally {
      db.close();
    }
  }

  async function snapshot() {
    const local = await storage.local.get(null);
    const notes = Object.fromEntries(Object.entries(local).filter(([key, value]) =>
      isNote(key) && typeof value === "string" && value));
    return { format: "ttweaks-1", notes, totals: await totals() };
  }

  function validRow(row) {
    if (!Array.isArray(row) || row.length !== 2 || !Array.isArray(row[0]) || row[0].length !== 4) return false;
    const [[hour, host, mode, state], ms] = row;
    return Number.isSafeInteger(hour) && hour >= 0 && hour % 3600000 === 0 &&
      typeof host === "string" && host && !/[\s/?#@]/.test(host) &&
      ["foreground", "video", "backgroundVideo", "pip"].includes(mode) &&
      ["active", "idle", "locked"].includes(state) && Number.isSafeInteger(ms) && ms > 0;
  }

  function parse(text) {
    const data = JSON.parse(text);
    if (data?.format !== "ttweaks-1" || !data.notes || typeof data.notes !== "object" ||
        Array.isArray(data.notes) || !Object.entries(data.notes).every(([key, value]) =>
          isNote(key) && typeof value === "string" && value) ||
        !Array.isArray(data.totals) || !data.totals.every(validRow)) {
      throw new Error("Invalid ttweaks backup.");
    }
    return data;
  }

  async function restore(data) {
    const existing = await storage.local.get(Object.keys(data.notes));
    const missing = Object.entries(data.notes).filter(([key]) => !existing[key]);
    await storage.local.set(Object.fromEntries(missing));
    await totals(data.totals);
    return missing.length;
  }

  // Directory handles can be structured-cloned into IndexedDB, unlike storage.local.
  function connection(value) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("ttweaks-backup", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("folder");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("folder", value === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("folder");
        const request = value === undefined ? store.get(1) : value ? store.put(value, 1) : store.delete(1);
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    });
  }

  // Serialize settings-tab actions with scheduled writes, including disconnect.
  function run(action, folder) {
    return navigator.locks.request(alarm, async () => {
      if (action === "disconnect") {
        await connection(null);
        await alarms.clear(alarm);
        return;
      }
      let state = await connection();
      if (folder && (!state || !await folder.isSameEntry(state.folder))) {
        state = { folder, name: "ttweaks-" + crypto.randomUUID() + ".json" };
      }
      if (!state) return;
      if (folder || action === "startup") await alarms.create(alarm, { periodInMinutes: 5 });
      try {
        if (await state.folder.queryPermission({ mode: "readwrite" }) !== "granted") {
          throw new Error("Allow folder access to resume backups.");
        }
        const text = JSON.stringify(await snapshot());
        const file = await state.folder.getFileHandle(state.name, { create: true });
        if (action !== "manual" && state.saved && await (await file.getFile()).text() === text) {
          if (!state.error) return;
        } else {
          const stream = await file.createWritable();
          await stream.write(text);
          await stream.close();
          state.saved = Date.now();
        }
        state.error = "";
      } catch (error) {
        state.error = error.message || "Couldn’t write backup.";
      }
      await connection(state);
    });
  }
  return { alarm, isNote, snapshot, parse, restore, connection, run };
})();
