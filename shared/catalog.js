const ttweaks = {
  storage: globalThis.browser?.storage ?? chrome.storage,

  get browsingPermission() {
    return globalThis.browser?.runtime?.getManifest().browser_specific_settings?.gecko
      ? { data_collection: ["browsingActivity"] } : null;
  },

  catalog: {
    videospeed: {
      site: "All sites",
      title: "Video Speed Controller",
      description: "Control video and audio playback with shortcuts and an on-screen speed indicator.",
      enabled: false,
      page: "videospeed/index.html",
      pageLabel: "Controller settings",
      settings: {
        showPip: { label: "Show Picture-in-Picture button", default: true, hideWhenDisabled: true }
      }
    },
    "website.dark": {
      site: "All sites",
      perSite: true,
      title: "Dark mode",
      description: "Darken light backgrounds and adjust text colors.",
      enabled: false
    },
    "website.title": {
      site: "All sites",
      perSite: true,
      title: "Hide tab counts",
      description: "Remove counts like (12) from the start of tab titles.",
      enabled: false
    },
    volume: {
      site: "All sites",
      title: "Volume",
      description: "Adjust media volume in This page for each tab or set one level for all tabs. 100% is normal. Each doubling adds 10 dB before compression.",
      perTab: true
    },
    "website.overlay": {
      site: "All sites",
      title: "Behind the Overlay",
      description: "Add Remove overlay to This page. Automatic removal handles Reddit sign-up and app prompts and embedded Google One Tap popups.",
      enabled: false,
      settings: {
        autoRemove: { label: "Auto-remove known popups", default: true }
      }
    },
    "website.openIn": {
      site: "All sites",
      title: "Open in",
      description: "Open the current page in another service or redirect selected domains automatically.",
      enabled: false,
      page: "open-in/index.html",
      pageLabel: "Manage buttons",
      settings: {
        markdown: { label: "Copy page as Markdown", default: true },
        monochrome: { label: "Monochrome icons", default: true }
      }
    },
    "website.notes": {
      site: "All sites",
      title: "Notes",
      description: "Save plain text for a page or website on this device. A dark N on an orange toolbar badge marks matching notes.",
      enabled: false
    },
    screentime: {
      site: "All sites",
      title: "Collect screentime analytics",
      description: "Save timed activity by hostname, session, tab and window, including audio and video playback speed and mute state. Track foreground video, background video and Picture-in-Picture separately. Idle after 60 seconds. Excludes private tabs.",
      enabled: false,
      page: "screentime/index.html",
      pageLabel: "Open dashboard"
    },
    "website.qr": {
      site: "All sites",
      title: "QR code generator",
      description: "Add a button to This page to open a QR code for the current URL in a new tab.",
      enabled: false
    },
    keymint: {
      site: "All sites",
      title: "2FA codes",
      description: "Generate and fill verification codes for websites saved in your encrypted Keymint vault.",
      enabled: false,
      page: "keymint/popup.html",
      pageLabel: "Open vault",
      inPanel: true
    },
    "youtube.related": {
      site: "YouTube",
      title: "Collapse related videos",
      description: "Show or hide recommendations on watch pages.",
      enabled: false,
      settings: {
        mode: {
          label: "Mode",
          default: "both",
          choices: { toggle: "Toggle", pill: "Pill", both: "Both" }
        },
        initial: {
          label: "When opening a video",
          default: "collapsed",
          choices: { collapsed: "Start collapsed", expanded: "Start expanded" }
        },
        hideBell: { label: "Also collapse the notification bell", default: true }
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
    if (id === "volume") return { "volume.scope": "off", "volume.level": 100 };
    const { enabled, settings, perSite } = this.catalog[id];
    const values = perSite
      ? { [id + ".scope"]: "off", [id + ".sites"]: [], [id + ".siteDefault"]: false }
      : { [id + ".enabled"]: enabled };
    for (const [name, field] of Object.entries(settings ?? {})) {
      values[id + "." + name] = field.default;
    }
    return values;
  },

  siteChoice({ sites, siteDefault }, hostname) {
    return siteDefault !== sites.includes(hostname);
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
    const keys = { ...defaults };
    if (id === "youtube.related") keys["youtube.none.enabled"] = false;
    if (this.catalog[id].perSite) {
      keys[id + ".scope"] = null;
      keys[id + ".enabled"] = false;
      keys[id + ".exceptions"] = [];
    }
    return this.storage.local.get(keys).then(async saved => {
      // Keep both opt-in and opt-out lists from the former two-switch panel.
      if (this.catalog[id].perSite && saved[id + ".scope"] === null) {
        const enabled = saved[id + ".enabled"];
        const sites = saved[id + ".exceptions"];
        saved[id + ".scope"] = "off";
        if (sites.length || enabled) {
          const migrated = {
            [id + ".scope"]: sites.length ? "site" : "all",
            [id + ".sites"]: sites,
            [id + ".siteDefault"]: enabled && sites.length > 0
          };
          await this.storage.local.set(migrated);
          Object.assign(saved, migrated);
        }
      }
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
