// Shared by the standalone settings tab and Chromium service worker.
const backups = (() => {
  const { storage, alarms } = globalThis.browser ?? chrome;
  const isNote = key => /^note\.(page|website)\..+/.test(key);
  const alarm = "ttweaks.backup";
  const syncPrefix = "ttweaks-sync-";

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

  async function readNotes() {
    const local = await storage.local.get(null);
    return Object.fromEntries(Object.entries(local).filter(([key, value]) =>
      isNote(key) && typeof value === "string" && value));
  }

  async function snapshot() {
    return { format: "ttweaks-1", notes: await readNotes(), totals: await totals() };
  }

  async function exportCopy() {
    // Preserve counter provenance after sync, without exporting deleted URLs.
    const notes = await readNotes();
    const { sources, totals, id, intervals, timeline } = await syncCounters([], true);
    if (!sources) return { format: "ttweaks-1", notes, totals };
    const versions = Object.fromEntries(Object.keys(notes).map(key => [key, [0, id]]));
    return { format: "ttweaks-1", notes, totals, sync: { sources, versions, intervals, timeline } };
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
    return data.sync === undefined ? data : validateSync(data);
  }

  async function restore(data) {
    const existing = await storage.local.get(Object.keys(data.notes));
    const missing = Object.entries(data.notes).filter(([key]) => !existing[key]);
    await storage.local.set(Object.fromEntries(missing));
    if (data.sync) await syncCounters([data]);
    else await totals(data.totals);
    return missing.length;
  }

  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  function validObservation(row) {
    if (!Array.isArray(row) || row.length !== 3) return false;
    const [from, to, observation] = row;
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from >= to || to > 3600000 ||
        !Array.isArray(observation) || observation.length !== 5) return false;
    const [session, offset, state, page, media] = observation;
    const site = item => Array.isArray(item) && typeof item[0] === "string" && item[0] &&
      !/[\s/?#@]/.test(item[0]) && Number.isSafeInteger(item[1]) && Number.isSafeInteger(item[2]);
    return typeof session === "string" && uuid.test(session) && Number.isInteger(offset) &&
      Math.abs(offset) <= 1440 && ["active", "idle", "locked"].includes(state) &&
      (page === null || (site(page) && page.length === 3)) && Array.isArray(media) &&
      media.every(m => site(m) && m.length === 7 && Number.isSafeInteger(m[3]) &&
        typeof m[4] === "boolean" && typeof m[5] === "boolean" && Array.isArray(m[6]) &&
        m[6].every(p => Array.isArray(p) && p.length === 3 && ["video", "audio", "pip"].includes(p[0]) &&
          Number.isFinite(p[1]) && typeof p[2] === "boolean"));
  }

  function validateSync(data) {
    const { versions, sources } = data.sync ?? {};
    if (!versions || !sources || Array.isArray(versions) || Array.isArray(sources) ||
        typeof versions !== "object" || typeof sources !== "object" ||
        !Object.keys(data.notes).every(key => Object.hasOwn(versions, key)) ||
        !Object.entries(versions).every(([key, v]) => isNote(key) && Array.isArray(v) &&
          v.length === 2 && Number.isSafeInteger(v[0]) && v[0] >= 0 && typeof v[1] === "string" && uuid.test(v[1])) ||
        !Object.entries(sources).every(([id, rows]) => uuid.test(id) &&
          Array.isArray(rows) && rows.every(validRow))) {
      throw new Error("Invalid ttweaks sync data.");
    }
    const sums = new Map();
    for (const rows of Object.values(sources)) {
      const seen = new Set();
      for (const [key, value] of rows) {
        const name = JSON.stringify(key);
        if (seen.has(name)) throw new Error("Duplicate screen time counter.");
        seen.add(name);
        sums.set(name, (sums.get(name) ?? 0) + value);
      }
    }
    for (const [key, value] of data.totals) {
      const name = JSON.stringify(key);
      if (sums.get(name) !== value) throw new Error("Inconsistent screen time total.");
      sums.delete(name);
    }
    if (sums.size) throw new Error("Missing screen time totals.");
    if (data.sync.timeline !== undefined) {
      const valid = Array.isArray(data.sync.timeline) && data.sync.timeline.every(row => {
        if (!Array.isArray(row) || row.length !== 2) return false;
        const [key, rows] = row;
        return Array.isArray(key) && key.length === 2 && Number.isSafeInteger(key[0]) &&
          key[0] >= 0 && key[0] % 3600000 === 0 && typeof key[1] === "string" && uuid.test(key[1]) &&
          Array.isArray(rows) && rows.length && rows.every(validObservation);
      });
      if (!valid) throw new Error("Invalid screen time timeline.");
    }
    if (data.sync.intervals !== undefined) {
      if (!Array.isArray(data.sync.intervals)) throw new Error("Invalid screen time intervals.");
      const limits = new Map();
      for (const [source, rows] of Object.entries(sources)) {
        for (const [key, value] of rows) limits.set(JSON.stringify([...key, source]), value);
      }
      for (const row of data.sync.intervals) {
        const [key, times] = Array.isArray(row) ? row : [];
        const name = JSON.stringify(key);
        const limit = limits.get(name);
        if (!limit || !Array.isArray(times) || !times.length || times.length % 2 ||
            times.some(t => !Number.isSafeInteger(t) || t < 0 || t > 3600000)) {
          throw new Error("Invalid screen time intervals.");
        }
        let duration = 0;
        for (let i = 0; i < times.length; i += 2) {
          if (times[i] >= times[i + 1]) throw new Error("Invalid screen time interval.");
          duration += times[i + 1] - times[i];
        }
        if (duration > limit) throw new Error("Intervals exceed screen time total.");
        limits.delete(name);
      }
    }
    return data;
  }

  // Each profile contributes an increasing value per bucket. Replicas can
  // forward each other's contributions without counting them a second time.
  function combineCounters(local, previous, peers, id) {
    const buckets = new Map();
    function bucket(key) {
      const name = JSON.stringify(key);
      if (!buckets.has(name)) buckets.set(name, { key, parts: new Map(), sum: 0, local: 0 });
      return buckets.get(name);
    }
    function include(sources) {
      for (const [source, rows] of Object.entries(sources)) {
        for (const [key, value] of rows) {
          const b = bucket(key);
          const old = b.parts.get(source) ?? 0;
          if (value > old) {
            b.parts.set(source, value);
            b.sum += value - old;
          }
        }
      }
    }
    if (previous) include(previous.sources);
    for (const [key, value] of local) {
      const b = bucket(key);
      b.local = value;
      const delta = value - b.sum;
      if (delta > 0) {
        b.parts.set(id, (b.parts.get(id) ?? 0) + delta);
        b.sum += delta;
      }
    }
    for (const peer of peers) include(peer.sync.sources);
    const sources = {}, totals = [], updates = [];
    for (const { key, parts, sum, local } of buckets.values()) {
      if (!Number.isSafeInteger(sum)) throw new Error("Invalid screen time total.");
      for (const [source, value] of parts) (sources[source] ??= []).push([key, value]);
      totals.push([key, sum]);
      if (sum !== local) updates.push([key, sum]);
    }
    return { id, sources, totals, updates };
  }

  // Commit the source breakdown and the visible totals together. Tracking
  // transactions that arrive during sync will be included on the next pass.
  async function syncCounters(peers, exportOnly = false) {
    const db = await openScreentime();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(["totals", "sync", "intervals", "timeline"], "readwrite");
        const store = tx.objectStore("totals"), sync = tx.objectStore("sync");
        const keys = store.getAllKeys(), values = store.getAll(), previous = sync.get("counters");
        const ranges = tx.objectStore("intervals");
        const rangeKeys = ranges.getAllKeys(), rangeValues = ranges.getAll();
        const history = tx.objectStore("timeline");
        const historyKeys = history.getAllKeys(), historyValues = history.getAll();
        const profile = sync.get("id");
        tx.onabort = () => reject(tx.error);
        profile.onsuccess = () => {
          try {
            const local = keys.result.map((key, i) => [key, values.result[i]]);
            if (exportOnly && !previous.result && !rangeKeys.result.length && !historyKeys.result.length) {
              tx.oncomplete = () => resolve({ totals: local });
              return;
            }
            const id = profile.result ?? previous.result?.id ?? crypto.randomUUID();
            if (!profile.result) sync.put(id, "id");
            const { sources, totals, updates } = combineCounters(local, previous.result, peers, id);
            // Only the originating profile appends ranges. A newer copy has
            // more boundaries or extends the last endpoint at equal length.
            function merge(store, keys, values, endpoint) {
              const rows = new Map(keys.result.map((key, i) =>
                [JSON.stringify(key), [key, values.result[i]]]));
              for (const peer of peers) {
                for (const [key, times] of peer.sync[store.name] ?? []) {
                  const name = JSON.stringify(key);
                  const old = rows.get(name)?.[1];
                  if (old && (old.length > times.length ||
                      (old.length === times.length && endpoint(old) >= endpoint(times)))) continue;
                  rows.set(name, [key, times]);
                  store.put(times, key);
                }
              }
              return rows.size ? [...rows.values()] : undefined;
            }
            const intervals = merge(ranges, rangeKeys, rangeValues, times => times.at(-1));
            const timeline = merge(history, historyKeys, historyValues, rows => rows.at(-1)[1]);
            for (const [key, value] of updates) store.put(value, key);
            if (!previous.result || updates.length || JSON.stringify(previous.result.sources) !== JSON.stringify(sources)) {
              sync.put({ id, sources }, "counters");
            }
            tx.oncomplete = () => resolve({ id, sources, totals, intervals, timeline });
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
      });
    } finally {
      db.close();
    }
  }

  async function synchronize(state, peers = []) {
    if (state) for await (const [name, file] of state.folder.entries()) {
      if (file.kind !== "file" || name === state.name || !name.startsWith(syncPrefix) ||
          !name.endsWith(".json") || !uuid.test(name.slice(syncPrefix.length, -5))) continue;
      const text = await (await file.getFile()).text();
      if (!text) continue;
      const peer = parse(text);
      if (!peer.sync) throw new Error("Missing sync data in " + name);
      peers.push(peer);
    }
    const { id, sources, totals, intervals, timeline } = await syncCounters(peers);
    const local = await readNotes();
    const previous = await backupRecord("notes");
    const versions = { ...previous?.versions };
    const notes = { ...local };
    // A version with no text is a deletion. Keep it so an offline replica
    // cannot resurrect an old note. Initial notes predate synced edits.
    for (const key of new Set([...Object.keys(previous?.notes ?? {}), ...Object.keys(local)])) {
      if (local[key] !== previous?.notes[key]) {
        const initial = peers.length ? 0 : 1;
        const time = previous ? Math.max(Date.now(), (versions[key]?.[0] ?? 0) + 1) : initial;
        versions[key] = [time, id];
      }
    }
    for (const peer of peers) {
      for (const [key, version] of Object.entries(peer.sync.versions)) {
        const old = versions[key];
        if (old && (old[0] > version[0] || (old[0] === version[0] && old[1] >= version[1]))) continue;
        versions[key] = version;
        if (peer.notes[key]) notes[key] = peer.notes[key];
        else delete notes[key];
      }
    }
    const changes = Object.keys(versions).filter(key => local[key] !== notes[key]);
    if (changes.length) {
      const current = await storage.local.get(changes);
      const unchanged = changes.filter(key => current[key] === local[key]);
      await storage.local.set(Object.fromEntries(unchanged.filter(key => notes[key]).map(key => [key, notes[key]])));
      await storage.local.remove(unchanged.filter(key => !notes[key]));
    }
    if (!previous || JSON.stringify(versions) !== JSON.stringify(previous.versions)) {
      await backupRecord("notes", { notes, versions });
    }
    return { format: "ttweaks-1", notes, totals, sync: { versions, sources, intervals, timeline } };
  }

  // Directory handles can be structured-cloned into IndexedDB, unlike storage.local.
  function connection(value) {
    return backupRecord(1, value);
  }

  function backupRecord(key, value) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("ttweaks-backup", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("folder");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction("folder", value === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("folder");
        const request = value === undefined ? store.get(key) : value ? store.put(value, key) : store.delete(key);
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
      if (folder && (!state?.sync || !await folder.isSameEntry(state.folder))) {
        state = { folder, sync: true, name: syncPrefix + crypto.randomUUID() + ".json" };
      }
      if (!state) return;
      if (folder || action === "startup") await alarms.create(alarm, { periodInMinutes: 5 });
      try {
        if (await state.folder.queryPermission({ mode: "readwrite" }) !== "granted") {
          throw new Error("Allow folder access to resume backups.");
        }
        const text = JSON.stringify(state.sync ? await synchronize(state) : await exportCopy());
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
  const serverAlarm = alarm + ".server";
  const server = () => backupRecord("server");

  async function credentials(address, password) {
    const url = new URL(address);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
        url.username || url.password || url.search || url.hash || !password) {
      throw new Error("Enter an HTTPS backup URL and password.");
    }
    const encode = text => new TextEncoder().encode(text);
    const material = await crypto.subtle.importKey("raw", encode(password), "PBKDF2", false, ["deriveBits"]);
    const bytes = new Uint8Array(await crypto.subtle.deriveBits({
      name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt: encode("ttweaks-server-v1")
    }, material, 512));
    const token = Array.from(bytes.slice(0, 32), b => b.toString(16).padStart(2, "0")).join("");
    const key = await crypto.subtle.importKey("raw", bytes.slice(32), "AES-GCM", false, ["encrypt", "decrypt"]);
    return { url: url.href, token, key };
  }

  async function transfer(state) {
    const options = {
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer"
    };
    const headers = { Authorization: "Bearer " + state.token };
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await fetch(state.url, { ...options, headers, signal: AbortSignal.timeout(25000) });
      if (response.status === 401) throw new Error("Server rejected the password.");
      const tag = response.headers.get("ETag");
      if (response.status !== 200 || !tag) throw new Error("Check the ttweaks server URL.");
      const bytes = new Uint8Array(await response.arrayBuffer());
      let original = "";
      if (bytes.length) {
        const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) },
          state.key, bytes.slice(12));
        original = new TextDecoder().decode(decoded);
      }
      const peer = original && parse(original);
      if (original && !peer.sync) throw new Error("Invalid server backup.");
      const text = JSON.stringify(await synchronize(null, peer ? [peer] : []));
      if (text === original) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, state.key, new TextEncoder().encode(text));
      const result = await fetch(state.url, {
        ...options, method: "PUT", headers: { ...headers, "If-Match": tag },
        body: new Blob([iv, encrypted]), signal: AbortSignal.timeout(25000)
      });
      if (result.status === 204) return;
      if (result.status !== 412) throw new Error("Upload failed (HTTP " + result.status + ").");
    }
    throw new Error("Server changed during sync. Try again.");
  }

  function runServer(action, address, password) {
    return navigator.locks.request(alarm, async () => {
      if (action === "disconnect") {
        await backupRecord("server", null);
        await alarms.clear(serverAlarm);
        return;
      }
      const state = address ? await credentials(address, password) : await server();
      if (!state) return;
      if (!address && action === "startup") await alarms.create(serverAlarm, { periodInMinutes: 5 });
      try {
        await transfer(state);
        state.saved = Date.now();
        state.error = "";
      } catch (error) {
        if (address) throw error;
        state.error = error.message || "Server sync failed.";
      }
      await backupRecord("server", state);
      if (address) await alarms.create(serverAlarm, { periodInMinutes: 5 });
    });
  }
  return { serverAlarm, server, runServer, alarm, isNote, snapshot, exportCopy, parse, restore, connection, run };
})();
