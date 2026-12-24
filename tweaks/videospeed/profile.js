// The supplied videospeed-settings.json profile, with frame actions in place
// of the two 0.01-second seeks. The master switch lives in the tweak catalog.
const videoSpeed = {
  defaults: {
    schemaVersion: 1,
    lastSpeed: null,
    lastHidden: null,
    rememberSpeed: true,
    speedScope: "site",
    youtubeSpeedByType: true,
    liveOnlyButton: true,
    visibilityScope: "site",
    exclusiveKeys: false,
    audioBoolean: true,
    startHidden: true,
    controllerOpacity: 0.3,
    controllerButtonSize: 14,
    customCSS: "",
    keyBindings: [
      { action: "slower", code: "KeyA", displayKey: "a", key: 65, keyCode: 65, predefined: true, value: 0.1 },
      { action: "faster", code: "KeyD", displayKey: "d", key: 68, keyCode: 68, predefined: true, value: 0.1 },
      { action: "rewind", code: "KeyZ", displayKey: "z", key: 90, keyCode: 90, predefined: true, value: 10 },
      { action: "advance", code: "KeyX", displayKey: "x", key: 88, keyCode: 88, predefined: true, value: 10 },
      { action: "reset", code: "KeyE", displayKey: "e", key: 69, keyCode: 69, predefined: true, value: 1 },
      { action: "fast", code: "KeyS", displayKey: "s", key: 83, keyCode: 83, predefined: true, value: 1.8 },
      { action: "display", code: "KeyW", displayKey: "w", key: 87, keyCode: 87, predefined: true, value: 0 },
      { action: "mark", code: "KeyQ", displayKey: "q", key: 81, keyCode: 81, predefined: true, value: 0 },
      { action: "jump", code: "KeyR", displayKey: "r", key: 82, keyCode: 82, predefined: true, value: 0 },
      { action: "previousFrame", code: "Comma", displayKey: ",", key: 188, keyCode: 188, predefined: true, value: 0 },
      { action: "nextFrame", code: "Period", displayKey: ".", key: 190, keyCode: 190, predefined: true, value: 0 },
      { action: "pause", code: "Backslash", displayKey: "\\", key: 220, keyCode: 220, predefined: true, value: 0 },
      { action: "pause", code: "Backquote", displayKey: "`", key: 192, keyCode: 192, predefined: true, value: 0 },
      { action: "seekEnd", code: "KeyG", displayKey: "g", key: 71, keyCode: 71, predefined: true, value: 0 }
    ],
    logLevel: 3,
    siteRules: [
      { enabled: true, pattern: "imgur.com", speed: null },
      { enabled: false, pattern: "teams.microsoft.com", speed: null },
      { enabled: false, pattern: "meet.google.com", speed: null }
    ],
    blacklist: "imgur.com\nteams.microsoft.com\nmeet.google.com",
    defaultLogLevel: 4
  },

  withSeekEnd(bindings) {
    const preset = this.defaults.keyBindings.find(item => item.action === "seekEnd");
    if (bindings.some(item => item.action === preset.action || item.code === preset.code)) return bindings;
    return [...bindings, preset];
  },

  observe(render) {
    // Reset can invalidate old site choices without keeping a list of
    // origins. This local counter is never part of a portable profile.
    return ttweaks.observe("videospeed", settings => {
      settings.keyBindings = this.withSeekEnd(settings.keyBindings);
      render(settings);
    }, { ...this.defaults, siteRevision: 0 });
  },

  // Write only the fields being edited. A speed change in a playing tab
  // must never overwrite shortcuts or toggle the controller back on.
  save(changes) {
    const values = {};
    for (const [name, value] of Object.entries(changes)) {
      if (name === "enabled" || name === "siteRevision" || Object.hasOwn(this.defaults, name)) {
        values["videospeed." + name] = value;
      }
    }
    return ttweaks.storage.local.set(values);
  }
};
