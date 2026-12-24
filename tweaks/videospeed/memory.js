// A site owns its localStorage, including in private windows. Never index
// sites in extension storage, and only write when the user makes a choice.
const playbackMemory = (() => {
  const { extension, runtime } = globalThis.browser ?? chrome;
  const isPrivate = extension.inIncognitoContext;
  const siteKey = name => "ttweaks.videospeed." + name;
  // Regular videos keep the existing site choice, including on upgrade.
  const speedKey = type => type === "video" ? "lastSpeed" : "lastSpeed." + type;
  const fallback = {};
  const privateValues = {};
  let profile;

  function read(name, scope) {
    if (scope === "global") return isPrivate ? privateValues[name] : profile[name];
    // Treat page data as untrusted. A blocked or full storage area still
    // allows choices to last for the lifetime of this document.
    try {
      let record = fallback[name];
      if (!record) {
        const raw = localStorage.getItem(siteKey(name));
        if (!raw || raw.length > 80) return null;
        record = JSON.parse(raw);
      }
      if (record?.revision !== profile.siteRevision) return null;
      const { value } = record;
      if (name === "lastHidden") return typeof value === "boolean" ? value : null;
      return Number.isFinite(value) && VSC.normalizeSpeed(value) === value ? value : null;
    } catch {
      return null;
    }
  }

  function remember(name, value, scope) {
    if (scope === "global") {
      if (isPrivate) {
        privateValues[name] = value;
        runtime.sendMessage({ type: "videospeed.private", name, value }).catch(() => {});
      } else {
        videoSpeed.save({ [name]: value }).catch(console.error);
      }
      return;
    }
    const record = { revision: profile.siteRevision, value };
    try {
      localStorage.setItem(siteKey(name), JSON.stringify(record));
      delete fallback[name];
    } catch {
      fallback[name] = record;
    }
  }

  function observe(render, visibilityChanged) {
    window.addEventListener("storage", event => {
      if (profile?.visibilityScope === "site" && (event.key === null || event.key === siteKey("lastHidden"))) {
        visibilityChanged();
      }
    });
    if (isPrivate) {
      runtime.onMessage.addListener(message => {
        if (message?.type !== "videospeed.visibility") return;
        privateValues.lastHidden = message.value;
        if (profile?.visibilityScope === "global") visibilityChanged();
      });
    }
    let previous;
    return videoSpeed.observe(settings => {
      const { lastSpeed, lastHidden, ...preferences } = settings;
      const signature = JSON.stringify(preferences);
      const changed = profile?.lastHidden !== lastHidden;
      profile = settings;
      // Follow visibility changes across tabs. A speed written by another
      // player must never interrupt this page's playback or flash its badge.
      if (signature === previous) {
        if (changed && !isPrivate && settings.visibilityScope === "global") visibilityChanged();
        return;
      }
      previous = signature;
      if (isPrivate && settings.enabled && (settings.visibilityScope === "global" ||
          (settings.rememberSpeed && settings.speedScope === "global"))) {
        runtime.sendMessage({ type: "videospeed.private" }).catch(() => null).then(values => {
          if (signature !== previous) return;
          if (values) {
            privateValues.lastSpeed = values["videospeed.lastSpeed"];
            privateValues.lastHidden = values["videospeed.lastHidden"];
          }
          render(preferences);
        });
      } else {
        render(preferences);
      }
    });
  }

  return {
    observe,
    speedFor(type) {
      return profile.rememberSpeed ? VSC.normalizeSpeed(read(speedKey(type), profile.speedScope)) : null;
    },
    saveSpeed(type, value) {
      if (profile.rememberSpeed) remember(speedKey(type), value, profile.speedScope);
    },
    get hidden() {
      return read("lastHidden", profile.visibilityScope) ?? profile.startHidden;
    },
    set hidden(value) {
      remember("lastHidden", value, profile.visibilityScope);
    }
  };
})();
