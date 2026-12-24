const $ = selector => document.querySelector(selector);
const { VSC } = window;
const { displayKeyFromCode, BLACKLISTED_CODES, KEYCODE_TO_CODE, wheelInputFromEvent, isTouchpadScroll } = VSC.Constants;
const preferences = ["audioBoolean", "rememberSpeed", "youtubeSpeedByType", "liveOnlyButton", "startHidden", "exclusiveKeys"];
const scopes = ["speedScope", "visibilityScope"];
const selectedScope = key => $("#" + key + " input:checked").value;
const numbers = ["controllerOpacity", "controllerButtonSize", "logLevel"];
const defaults = videoSpeed.defaults.keyBindings;
const emptyKey = { code: null, key: null, keyCode: null, displayKey: null };
const actions = {
  slower: ["Decrease speed", "×", 0.1],
  faster: ["Increase speed", "×", 0.1],
  rewind: ["Rewind", "s", 10],
  seekEnd: ["Catch up / seek to end"],
  advance: ["Advance", "s", 10],
  reset: ["Reset speed", "×", 1],
  fast: ["Preferred speed", "×", 1.8],
  muted: ["Mute"],
  softer: ["Decrease volume", "", 0.1],
  louder: ["Increase volume", "", 0.1],
  pause: ["Pause"],
  mark: ["Set marker"],
  jump: ["Jump to marker"],
  display: ["Show/hide controller"],
  previousFrame: ["Previous frame"],
  nextFrame: ["Next frame"]
};
let saved, layout, dirty = false;
navigator.keyboard?.getLayoutMap?.().then(map => {
  layout = map;
  for (const field of document.querySelectorAll(".customKey")) {
    if (field !== document.activeElement) field.value = formatKey(field.binding);
  }
  if (saved) showVisibilityShortcut(saved.keyBindings);
}).catch(() => {});

function statusMessage(message, error = false) {
  $("#status").textContent = message;
  $("#status").classList.toggle("error", error);
}

function changed() {
  dirty = true;
  statusMessage("Unsaved changes");
}

function showPanel(id) {
  for (const button of document.querySelectorAll("nav button")) {
    const panel = document.getElementById(button.getAttribute("aria-controls"));
    panel.hidden = panel.id !== id;
    if (panel.hidden) button.removeAttribute("aria-current");
    else button.setAttribute("aria-current", "page");
  }
}

function keyLabel(code, fallback) {
  // Layout maps can give Enter and NumpadEnter the same label.
  if (code?.startsWith("Numpad")) return displayKeyFromCode(code) || fallback;
  return layout?.get(code) || fallback || displayKeyFromCode(code);
}

function formatKey({ code, displayKey, keyCode, modifiers }) {
  const label = keyLabel(code || KEYCODE_TO_CODE[keyCode], displayKey);
  if (!label) return keyCode ? "Key " + keyCode : "";
  const parts = ["Ctrl", "Alt", "Shift", "Meta"].filter(name => modifiers?.[name.toLowerCase()]);
  parts.push(label === " " ? "Space" : label.length === 1 ? label.toUpperCase() : label);
  return parts.join(" + ");
}

function editKey(field, binding) {
  field.binding = binding;
  field.value = formatKey(binding);
  // Keyboard and wheel recording update a readonly input programmatically.
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function recordKey(event) {
  const wheel = event.type === "wheel";
  if (wheel && document.activeElement !== event.target) return;
  if (event.code === "Tab" || event.isComposing) return;
  const input = wheel ? wheelInputFromEvent(event) : event;
  if (!input) return;
  event.preventDefault();
  if (BLACKLISTED_CODES.has(input.code)) return;

  if (input.code === "Backspace" || input.code === "Escape") {
    editKey(event.target, emptyKey);
    return;
  }
  const code = input.code;
  const keyCode = wheel ? null : event.keyCode;
  const displayKey = keyLabel(code) || event.key;
  const modifiers = VSC.normalizeModifiers({
    ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey
  });
  const binding = { code, key: keyCode, keyCode, displayKey };
  if (modifiers) binding.modifiers = modifiers;
  editKey(event.target, binding);
  if (wheel && isTouchpadScroll(event)) statusMessage("Use a wheel with distinct notches.");
  else if (modifiers?.ctrl && modifiers.alt) statusMessage("Ctrl + Alt can conflict with AltGr.");
  else if (modifiers?.meta) statusMessage("Your system may reserve this shortcut.");
}

function addRow(template, container) {
  const row = $(template).content.firstElementChild.cloneNode(true);
  row.querySelector(".remove").addEventListener("click", () => {
    row.remove();
    changed();
  });
  $(container).append(row);
  return row;
}

// Older profiles stored both frame keys and both pause keys as custom rows.
// Match each saved shortcut once. Removed defaults stay unassigned, and any
// extra shortcuts for the same action remain editable custom rows.
function builtInBindings(bindings) {
  const remaining = [...bindings];
  const builtIns = defaults.map(preset => {
    const matches = item => item.action === preset.action;
    let index = remaining.findIndex(item => item.predefined && matches(item));
    if (index < 0 && ["previousFrame", "nextFrame", "pause", "seekEnd"].includes(preset.action)) {
      index = remaining.findIndex(matches);
      // If the first pause row was deleted, keep the second in its own slot.
      if (preset.code === "Backslash" && remaining[index]?.code === "Backquote" &&
          remaining.filter(matches).length === 1) index = -1;
    }
    if (index < 0) return { ...preset, ...emptyKey };
    return { ...remaining.splice(index, 1)[0], predefined: true };
  });
  return [...builtIns, ...remaining.map(item => ({ ...item, predefined: false }))];
}

function addBinding(binding = {}, preset) {
  const row = addRow("#binding", "#shortcuts-container");
  const select = row.querySelector("select");
  const key = row.querySelector(".customKey");
  const value = row.querySelector(".customValue");
  const reset = row.querySelector(".reset-binding");
  const clear = row.querySelector(".clear-binding");
  key.binding = binding;
  key.value = formatKey(binding);
  if (preset) {
    const label = preset.code === "Backquote" ? "Pause (alternate)" : actions[preset.action][0];
    select.add(new Option(label, preset.action));
    select.disabled = true;
    row.querySelector(".remove").remove();
    key.placeholder = "Unassigned";
    reset.setAttribute("aria-label", "Reset " + label + " to default");
    reset.title = "Reset to " + formatKey(preset) + (preset.value ? " and " + preset.value + actions[preset.action][1] : "");
    reset.addEventListener("click", () => {
      configureValue(preset.value);
      editKey(key, preset);
    });
    clear.setAttribute("aria-label", "Clear " + label + " shortcut");
    clear.title = "Clear shortcut";
    clear.addEventListener("click", () => editKey(key, emptyKey));
    row.addEventListener("input", updateReset);
  } else {
    reset.remove();
    clear.remove();
    for (const [id, [label]] of Object.entries(actions)) select.add(new Option(label, id));
    select.value = binding.action ?? "slower";
  }
  key.addEventListener("focus", () => { key.value = ""; });
  key.addEventListener("blur", () => { key.value = formatKey(key.binding); });
  key.addEventListener("keydown", recordKey);
  key.addEventListener("wheel", recordKey, { passive: false });

  function updateReset() {
    const { code, keyCode, modifiers } = key.binding;
    const sameModifiers = ["ctrl", "alt", "shift", "meta"].every(name =>
      Boolean(modifiers?.[name]) === Boolean(preset.modifiers?.[name]));
    reset.hidden = (code || KEYCODE_TO_CODE[keyCode]) === preset.code && sameModifiers &&
      (value.disabled || value.valueAsNumber === preset.value);
  }

  function configureValue(amount) {
    const [, unit, fallback] = actions[select.value];
    const label = select.selectedOptions[0].text;
    key.setAttribute("aria-label", label + " shortcut");
    value.setAttribute("aria-label", label + " value");
    value.disabled = fallback === undefined;
    value.parentElement.hidden = value.disabled;
    value.nextElementSibling.textContent = unit ?? "";
    value.value = value.disabled ? 0 : amount ?? fallback;
  }
  configureValue(binding.value);
  if (preset) updateReset();
  select.addEventListener("change", () => configureValue());
  return row;
}

function addRule({ pattern = "", enabled = true, speed = null } = {}) {
  const row = addRow("#rule", "#site-rules-container");
  row.querySelector(".rulePattern").value = pattern;
  row.querySelector(".ruleDisabled").checked = !enabled;
  row.querySelector(".ruleSpeed").value = speed ?? "";
  return row;
}

function validateCSS(css) {
  if (new Blob([css]).size > 8192) return "Custom CSS must fit in 8 KB.";
  if (!css.trim()) return "";
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  if (rules && (!sheet.cssRules.length || !rules.endsWith("}"))) return "Check your CSS selectors and braces.";
  return "";
}

// Keep the highlighted text separate from the editable field. Imported CSS
// is always text, including anything that looks like HTML.
function highlightCSS() {
  const css = $("#controllerCSS").value;
  const pre = $("#cssHighlight");
  pre.replaceChildren();
  for (const match of css.matchAll(/\/\*[\s\S]*?(?:\*\/|$)|[\w-]+(?=\s*:)|:[^;{}]+(?=;|})|[^/:\w-]+|[\w-]+|./g)) {
    const token = document.createElement("span");
    token.textContent = match[0];
    if (match[0].startsWith("/*")) token.className = "comment";
    else if (match[0].startsWith(":")) token.className = "value";
    else if (/^[\w-]/.test(match[0])) token.className = "property";
    pre.append(token);
  }
  pre.append("\n");
  $("#cssValidation").textContent = validateCSS(css);
}

function updateScopes() {
  const remember = $("#rememberSpeed").checked;
  $("#speedScope").disabled = !remember;
  const perSite = selectedScope("speedScope") === "site";
  $("#youtubeSpeedByType").disabled = !remember || !perSite;
  $("#typeHint").hidden = remember && perSite;
  $("#typeHint").textContent = remember ? "Choose Per site to use this." : "Turn on Remember playback speed to use this.";
  const speedHint = perSite
    ? "Use your last speed on each site."
    : "Use one speed across all sites.";
  $("#speedHint").textContent = remember ? speedHint : "Let the site choose the speed.";
  $("#visibilityDefault").textContent = selectedScope("visibilityScope") === "site"
    ? "Applies to new sites until you use the shortcut there."
    : "Applies until you save a global choice with the shortcut.";
}

function showVisibilityShortcut(bindings) {
  const key = bindings.filter(item => item.action === "display").map(formatKey).find(Boolean);
  $("#visibilityShortcut").hidden = !key;
  $("#visibilityShortcut kbd").textContent = key ?? "";
  $("#unassignedVisibility").hidden = Boolean(key);
}

function render(settings) {
  for (const key of preferences) $("#" + key).checked = settings[key];
  for (const key of scopes) {
    for (const radio of $("#" + key).elements) radio.checked = radio.value === settings[key];
  }
  updateScopes();
  showVisibilityShortcut(settings.keyBindings);
  for (const key of numbers) $("#" + key).value = settings[key];
  $("#controllerCSS").value = settings.customCSS;
  highlightCSS();
  $("#shortcuts-container").replaceChildren();
  settings.keyBindings.forEach((binding, index) => addBinding(binding, defaults[index]));
  $("#site-rules-container").replaceChildren();
  for (const rule of settings.siteRules) addRule(rule);
  dirty = false;
}

function collect() {
  const invalid = $("main input:invalid");
  if (invalid) {
    showPanel(invalid.closest(".columns").id);
    invalid.reportValidity();
    throw new Error("Check the highlighted value.");
  }
  const values = { customCSS: $("#controllerCSS").value };
  for (const key of preferences) values[key] = $("#" + key).checked;
  for (const key of scopes) values[key] = selectedScope(key);
  for (const key of numbers) values[key] = Number($("#" + key).value);
  values.keyBindings = Array.from($("#shortcuts-container").children, row => {
    const select = row.querySelector("select");
    return {
      ...row.querySelector(".customKey").binding,
      action: select.value,
      value: Number(row.querySelector(".customValue").value),
      predefined: select.disabled
    };
  });
  values.siteRules = Array.from($("#site-rules-container").children, row => {
    const speed = row.querySelector(".ruleSpeed").value;
    return {
      pattern: row.querySelector(".rulePattern").value.trim(),
      enabled: !row.querySelector(".ruleDisabled").checked,
      speed: speed === "" ? null : Number(speed)
    };
  }).filter(rule => rule.pattern);
  return values;
}

function validate(values) {
  const cssError = validateCSS(values.customCSS);
  if (cssError) throw new Error(cssError);
  for (const rule of values.siteRules) {
    if (!rule || typeof rule.pattern !== "string" || !rule.pattern.trim() ||
        typeof rule.enabled !== "boolean") throw new Error("Invalid site rule.");
    if (rule.pattern.startsWith("/")) {
      const parts = rule.pattern.match(/^\/(.+)\/([gimsuy]*)$/);
      try {
        if (!parts) throw new Error();
        new RegExp(parts[1], parts[2]);
      } catch {
        throw new Error("Invalid site expression “" + rule.pattern + "”.");
      }
    }
    if (rule.speed != null && (!Number.isFinite(rule.speed) || VSC.normalizeSpeed(rule.speed) !== rule.speed)) {
      throw new Error("Site speed must be between 0.07 and 16.");
    }
  }
}

// Convert the two custom shortcuts from the original VSC export on import.
// Other time-based shortcuts, including Z and X, remain expressed in seconds.
function importBinding(binding) {
  if (typeof binding?.action !== "string" || !Object.hasOwn(actions, binding.action)) {
    throw new Error("Unknown shortcut action.");
  }
  const keyCode = binding.keyCode ?? binding.key ?? null;
  if (keyCode !== null && !Number.isInteger(keyCode)) throw new Error("Invalid shortcut key.");
  const code = binding.code ?? KEYCODE_TO_CODE[keyCode] ?? null;
  if (code !== null && typeof code !== "string") throw new Error("Invalid shortcut key.");
  const displayKey = binding.displayKey ?? (code ? displayKeyFromCode(code) : null);
  if (displayKey !== null && typeof displayKey !== "string") throw new Error("Invalid shortcut key.");
  let { action, value = 0 } = binding;
  const predefined = Boolean(binding.predefined);
  const modifiers = VSC.normalizeModifiers(binding.modifiers);
  if (!predefined && !modifiers && value === 0.01) {
    if (action === "rewind" && code === "Comma") action = "previousFrame";
    if (action === "advance" && code === "Period") action = "nextFrame";
  }
  if (actions[action][2] === undefined) value = 0;
  if (!Number.isFinite(value) || value < 0) throw new Error("Invalid shortcut value.");
  const result = { action, code, displayKey, key: keyCode, keyCode, predefined, value };
  if (modifiers) result.modifiers = modifiers;
  return result;
}

function importProfile(data) {
  if (!Array.isArray(data?.keyBindings) || !data.keyBindings.length) {
    throw new Error("Choose a Video Speed Controller settings file.");
  }
  const profile = { ...videoSpeed.defaults, enabled: saved.enabled };
  for (const key of Object.keys(profile)) {
    if (Object.hasOwn(data, key)) profile[key] = data[key];
  }
  if (!["enabled", ...preferences].every(key => typeof profile[key] === "boolean") ||
      !scopes.every(key => ["site", "global"].includes(profile[key])) ||
      (profile.lastHidden !== null && typeof profile.lastHidden !== "boolean") ||
      !numbers.every(key => Number.isFinite(profile[key])) ||
      !Number.isInteger(profile.schemaVersion) || !Number.isInteger(profile.defaultLogLevel) ||
      profile.controllerOpacity < 0 || profile.controllerOpacity > 1 || profile.controllerButtonSize < 1 ||
      !Object.values(VSC.Constants.LOG_LEVELS).includes(profile.logLevel) ||
      typeof profile.customCSS !== "string" || typeof profile.blacklist !== "string" ||
      (profile.lastSpeed !== null && VSC.normalizeSpeed(profile.lastSpeed) !== profile.lastSpeed) ||
      (data.siteRules != null && !Array.isArray(data.siteRules))) throw new Error("Invalid controller settings.");
  profile.keyBindings = builtInBindings(videoSpeed.withSeekEnd(data.keyBindings.map(importBinding)));
  if (data.siteRules || data.blacklist != null) profile.siteRules = VSC.selectSiteRules(data);
  return profile;
}

async function store(values, message) {
  validate(values);
  await videoSpeed.save(values);
  saved = { ...saved, ...values };
  render(saved);
  statusMessage(message);
}

function reportError(error) {
  statusMessage(error.message, true);
}

$("#enabled").addEventListener("change", async event => {
  try {
    await videoSpeed.save({ enabled: event.target.checked });
  } catch (error) {
    event.target.checked = saved.enabled;
    reportError(error);
  }
});
$("main").addEventListener("input", changed);
$("#rememberSpeed").addEventListener("change", updateScopes);
$("#speedScope").addEventListener("change", updateScopes);
$("#visibilityScope").addEventListener("change", updateScopes);
$("#add").addEventListener("click", () => {
  addBinding().querySelector("select").focus();
  changed();
});
$("#add-site-rule").addEventListener("click", () => {
  addRule().querySelector("input").focus();
  changed();
});
$("#controllerCSS").addEventListener("input", highlightCSS);
$("#controllerCSS").addEventListener("scroll", event => {
  $("#cssHighlight").scrollTo(event.target.scrollLeft, event.target.scrollTop);
});
for (const button of document.querySelectorAll("nav button")) {
  button.addEventListener("click", () => showPanel(button.getAttribute("aria-controls")));
}
function showMenu(open) {
  $("#split-menu").hidden = !open;
  $("#split-toggle").setAttribute("aria-expanded", String(open));
}
$("#split-toggle").addEventListener("click", () => showMenu($("#split-menu").hidden));
document.addEventListener("click", event => {
  if (event.target !== $("#split-toggle")) showMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !$("#split-menu").hidden) {
    showMenu(false);
    $("#split-toggle").focus();
  }
});
$("#save").addEventListener("click", () => {
  try {
    store(collect(), "Saved").catch(reportError);
  } catch (error) {
    reportError(error);
  }
});
$("#restore").addEventListener("click", async () => {
  try {
    await ttweaks.storage.session?.remove(["videospeed.lastSpeed", "videospeed.lastHidden"]);
    await store({
      ...videoSpeed.defaults,
      enabled: saved.enabled,
      siteRevision: saved.siteRevision + 1
    }, "Defaults restored");
  } catch (error) {
    reportError(error);
  }
});
$("#export").addEventListener("click", () => {
  const { siteRevision, ...profile } = saved;
  if (!profile.rememberSpeed) profile.lastSpeed = null;
  const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.download = "videospeed-settings.json";
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  statusMessage(dirty ? "Exported saved settings" : "Settings exported");
});
$("#import").addEventListener("click", () => $("#importFile").click());
$("#importFile").addEventListener("change", async event => {
  const [file] = event.target.files;
  event.target.value = "";
  if (!file) return;
  try {
    await store(importProfile(JSON.parse(await file.text())), "Settings imported");
  } catch (error) {
    reportError(error instanceof SyntaxError ? new Error("Invalid JSON file.") : error);
  }
});

let lastBindings;
videoSpeed.observe(settings => {
  // A player remembering a choice must not interrupt a shortcut edit.
  const bindings = settings.keyBindings;
  settings.keyBindings = bindings === lastBindings ? saved.keyBindings : builtInBindings(bindings);
  lastBindings = bindings;
  $("#enabled").checked = settings.enabled;
  $("#enabled").disabled = $("#save").disabled = false;
  const edited = saved && Object.keys(settings).some(key =>
    !["enabled", "lastSpeed", "lastHidden"].includes(key) && settings[key] !== saved[key]);
  if (!saved || (edited && !dirty)) render(settings);
  saved = settings;
}).catch(reportError);
