(() => {
  const { alarms, idle, runtime, storage, tabs, windows } = globalThis.browser ?? chrome;
  const setting = "screentime.enabled";
  const key = "screentime";
  const hour = 3600000;
  const idleSeconds = 60;

  async function record(previous, now) {
    if (!previous || (!previous.host && !previous.media?.length) || now <= previous.at) return;
    // Missed alarms during suspend must not turn into hours of activity.
    if (now - previous.at > 90000) return;
    const db = await openScreentime();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(["totals", "sync", "intervals", "timeline"], "readwrite");
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        const totals = transaction.objectStore("totals");
        const intervals = transaction.objectStore("intervals");
        const sync = transaction.objectStore("sync");
        const profile = sync.get("id");
        profile.onsuccess = () => {
          const source = profile.result ?? crypto.randomUUID();
          if (!profile.result) sync.put(source, "id");
          save(source);
        };
        function save(source) {
          for (let at = previous.at; at < now;) {
            const start = Math.floor(at / hour) * hour;
            const end = Math.min(start + hour, now);
            const elapsed = end - at;
            // Preserve simultaneous frames before reducing them to site totals.
            // Contiguous identical observations share one interval.
            if (previous.session) {
              const timeline = transaction.objectStore("timeline");
              const bucket = [start, source];
              const read = timeline.get(bucket);
              const from = at - start, to = end - start;
              const page = previous.host ? [previous.host, previous.windowId, previous.tabId] : null;
              const media = previous.media.map(m =>
                [m.host, m.windowId, m.tabId, m.frameId, m.pip, m.video, m.players]);
              const observation = [previous.session, previous.offset, previous.state, page, media];
              read.onsuccess = () => {
                const rows = read.result ?? [];
                const last = rows.at(-1);
                if (last?.[1] === from && JSON.stringify(last[2]) === JSON.stringify(observation)) last[1] = to;
                else rows.push([from, to, observation]);
                timeline.put(rows, bucket);
              };
            }
            function add(host, mode) {
              const id = [start, host, mode, previous.state];
              // Each profile owns an append-only sequence of hour-relative
              // boundaries. Adjacent checkpoints extend the last interval.
              const key = [...id, source];
              const from = at - start, to = end - start;
              const ranges = intervals.get(key);
              ranges.onsuccess = () => {
                const times = ranges.result ?? [];
                if (times.at(-1) === from) times[times.length - 1] = to;
                else times.push(from, to);
                intervals.put(times, key);
              };
              const read = totals.get(id);
              read.onsuccess = () => totals.put((read.result ?? 0) + elapsed, id);
            }
            if (previous.host) add(previous.host, "foreground");
            // Count wall time once per site and mode, even with several players or frames.
            const modes = new Map();
            for (const { host, tabId, pip, video } of previous.media ?? []) {
              if (!modes.has(host)) modes.set(host, new Set());
              if (pip) modes.get(host).add("pip");
              if (video) modes.get(host).add(tabId === previous.tabId ? "video" : "backgroundVideo");
            }
            for (const [host, names] of modes) {
              for (const mode of names) add(host, mode);
            }
            at = end;
          }
        }
      });
    } finally {
      db.close();
    }
  }

  function hostname(tab) {
    if (!tab?.incognito && /^https?:/.test(tab?.url)) return new URL(tab.url).hostname;
    return null;
  }

  async function foreground() {
    const win = await windows.getLastFocused().catch(() => null);
    if (!win?.focused || win.incognito || win.state === "minimized") return null;
    const [tab] = await tabs.query({ active: true, windowId: win.id });
    return tab;
  }

  // Keep only the open interval in session storage. It survives worker
  // restarts but never carries elapsed time across browser sessions.
  let pending = Promise.resolve();
  function update(event = {}) {
    const at = Date.now();
    pending = pending.then(async () => {
      const enabled = (await storage.local.get(setting))[setting];
      if (!enabled && !event.configure) return;
      const previous = (await storage.session.get(key))[key];
      if (!enabled) {
        await alarms.clear(key);
        await storage.session.remove(key);
        await record(previous, at);
        return;
      }
      if (event.configure || !previous) {
        idle.setDetectionInterval(idleSeconds);
        await alarms.create(key, { periodInMinutes: 1 });
      }
      const media = (previous?.media ?? []).filter(source =>
        source.tabId !== event.removed &&
        !(source.tabId === event.source?.tabId && source.frameId === event.source.frameId));
      if (event.source?.pip || event.source?.video || event.source?.players.length) media.push(event.source);
      // A torn-down frame may disappear before its final message arrives.
      const checked = await Promise.all(media.map(async source => {
        if (!event.tick && event.loading !== source.tabId) return source;
        const state = await tabs.sendMessage(source.tabId, { type: "screentime.check" },
          { frameId: source.frameId }).catch(() => null);
        return state?.pip || state?.video || state?.players?.length ? { ...source, pip: state.pip, video: state.video, players: state.players ?? [] } : null;
      }));
      const [tab, state] = await Promise.all([foreground(), event.state ?? idle.queryState(idleSeconds)]);
      const host = hostname(tab);
      await storage.session.set({ [key]: {
        session: previous?.session ?? crypto.randomUUID(), offset: new Date(at).getTimezoneOffset(),
        windowId: host ? tab.windowId : null,
        at, host, tabId: host ? tab.id : null, state, media: checked.filter(Boolean)
      } });
      await record(previous, at);
    }).catch(console.error);
  }

  runtime.onStartup.addListener(() => update({ configure: true }));
  runtime.onInstalled.addListener(() => update({ configure: true }));
  storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[setting]) update({ configure: true });
  });
  alarms.onAlarm.addListener(alarm => {
    if (alarm.name === key) update({ tick: true });
  });
  idle.onStateChanged.addListener(state => update({ state }));
  windows.onFocusChanged.addListener(() => update());
  tabs.onActivated.addListener(() => update());
  tabs.onRemoved.addListener(removed => update({ removed }));
  tabs.onUpdated.addListener((id, change) => {
    if (change.url || change.status === "loading") update({ loading: change.status === "loading" ? id : null });
  });
  runtime.onMessage.addListener((message, sender) => {
    if (message?.type !== "screentime.media") return;
    const host = hostname(sender.tab);
    if (host) update({ source: {
      host, windowId: sender.tab.windowId, players: message.players ?? [], tabId: sender.tab.id, frameId: sender.frameId, pip: message.pip, video: message.video
    } });
  });
})();
