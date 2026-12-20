const ttweaks = {
  storage: globalThis.browser?.storage ?? chrome.storage,
  catalog: {
    "youtube.related": {
      site: "YouTube",
      title: "Collapse related videos",
      description: "Add a show/hide button above recommendations on watch pages.",
      enabled: true,
      exclusiveWith: "youtube.none",
      settings: {
        initial: {
          label: "When opening a video",
          default: "collapsed",
          choices: { collapsed: "Start collapsed", expanded: "Start expanded" }
        }
      }
    },
    "youtube.none": {
      site: "YouTube",
      title: "None filter for related videos",
      description: "Add None before YouTube’s filters. Choose any other filter to show videos. Replaces the show/hide button.",
      enabled: false,
      exclusiveWith: "youtube.related",
      settings: {
        initial: {
          label: "When opening a video",
          default: "collapsed",
          choices: { collapsed: "Start collapsed", expanded: "Start expanded" }
        }
      }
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
  observe(id, render) {
    const defaults = this.defaults(id);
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
    return this.storage.local.get(defaults).then(saved => {
      for (const key of Object.keys(defaults)) values[key] ??= saved[key];
      ready = true;
      update();
    });
  }
};
