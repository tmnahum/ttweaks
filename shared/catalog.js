const ttweaks = {
  storage: globalThis.browser?.storage ?? chrome.storage,
  catalog: {
    videospeed: {
      site: "All sites",
      title: "Video Speed Controller",
      description: "Control video and audio playback with shortcuts and an on-screen speed indicator.",
      enabled: false,
      page: "videospeed/index.html"
    },
    "youtube.related": {
      site: "YouTube",
      title: "Collapse related videos",
      description: "Show or hide recommendations on watch pages.",
      enabled: false,
      settings: {
        mode: {
          label: "Mode",
          default: "toggle",
          choices: { toggle: "Toggle", pill: "Pill", both: "Both" }
        },
        initial: {
          label: "When opening a video",
          default: "collapsed",
          choices: { collapsed: "Start collapsed", expanded: "Start expanded" }
        },
        hideBell: { label: "Also collapse the notification bell", default: false }
      }
    },
    "youtube.dislikes": {
      site: "YouTube",
      title: "Return YouTube Dislike",
      description: "Show estimated dislikes on videos and Shorts. Sends video IDs to Return YouTube Dislike.",
      url: "https://returnyoutubedislike.com/",
      enabled: false
    }
  },

  defaults(id) {
    const { enabled, settings } = this.catalog[id];
    const values = { [id + ".enabled"]: enabled };
    for (const [name, field] of Object.entries(settings ?? {})) {
      values[id + "." + name] = field.default;
    }
    return values;
  },

  // Subscribe before reading so a change during startup cannot be lost.
  observe(id, render, extraDefaults = {}) {
    const defaults = this.defaults(id);
    for (const [name, value] of Object.entries(extraDefaults)) {
      defaults[id + "." + name] = value;
    }
    const values = {};
    let ready = false;
    const update = () => {
      const options = {};
      for (const key of Object.keys(defaults)) {
        options[key.slice(id.length + 1)] = values[key];
      }
      render(options);
    };
    this.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      let changed = false;
      for (const key of Object.keys(defaults)) {
        if (!Object.hasOwn(changes, key)) continue;
        const value = changes[key].newValue ?? defaults[key];
        if (value === values[key]) continue;
        values[key] = value;
        changed = true;
      }
      if (ready && changed) update();
    });
    const keys = id === "youtube.related" ? { ...defaults, "youtube.none.enabled": false } : defaults;
    return this.storage.local.get(keys).then(async saved => {
      // Fold the former independent None switch into the shared control.
      if (id === "youtube.related" && saved["youtube.none.enabled"]) {
        const migrated = {
          "youtube.related.mode": saved["youtube.related.enabled"] ? "both" : "pill",
          "youtube.related.enabled": true,
          "youtube.none.enabled": false
        };
        await this.storage.local.set(migrated);
        Object.assign(saved, migrated);
      }
      for (const key of Object.keys(defaults)) {
        if (!Object.hasOwn(values, key)) values[key] = saved[key];
      }
      ready = true;
      update();
    });
  }
};
