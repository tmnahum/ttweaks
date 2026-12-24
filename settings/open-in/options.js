const $ = selector => document.querySelector(selector);
const power = $("#enabled");
const monochrome = $("#monochrome");
const form = $("form");
const preset = $("#preset");
const nameInput = $("#name");
const iconOnly = $("#icon-only");
const buttonPreview = $("#button-preview");
const matching = $("#matching");
const pattern = $("#pattern");
const carry = $("#carry");
const template = $("#template");
const domains = $("#domains");
const automatic = $("#automatic");
const testURL = $("#test-url");
const output = $("output");
const save = $("#save");
const undo = $("#undo");
const list = $("#buttons");
let rules = [];
let icons = {};
let editing;
let feedbackTimer;

for (const rule of openIn.presets) preset.add(new Option(rule.label ?? rule.name, rule.name));
const selectedPreset = () => openIn.presets.find(item => item.name === preset.value);

function status(text, error = false) {
  const line = $(".feedback span");
  line.textContent = text;
  line.classList.toggle("error", error);
  undo.hidden = true;
  clearTimeout(feedbackTimer);
  if (!error) feedbackTimer = setTimeout(() => {
    if (undo.hidden) line.textContent = "";
  }, 3500);
}

function draft() {
  return {
    name: nameInput.value.trim(), iconOnly: iconOnly.checked,
    domains: openIn.parseDomains(domains.value), automatic: automatic.checked,
    template: template.value.trim(), pattern: pattern.value.trim(), carry: carry.checked,
    convert: selectedPreset()?.convert ?? ""
  };
}

function exampleURL(rule) {
  const example = selectedPreset()?.example;
  if (example) {
    const page = new URL(example);
    if (rule.domains?.length && !openIn.applies(rule, page)) page.hostname = rule.domains[0];
    return page.href;
  }
  const path = rule.pattern.replace(/\{[^}]+\}/g, "sample").replace("*", "more") || "/story?id=42#top";
  return "https://" + (rule.domains?.[0] || "example.com") + (path.startsWith("?") ? "/" : "") + path;
}

function preview() {
  const rule = draft();
  const parsed = openIn.parsePattern(rule.pattern);
  const captures = new Map();
  for (const key of parsed?.names ?? []) captures.set(key, "sample");
  // The test address can be incomplete or unrelated to an otherwise valid rule.
  const valid = rule.convert || openIn.expand(rule.template, new URL("https://example.com/"), captures);
  domains.placeholder = automatic.checked ? "example.com" : "All websites";
  nameInput.setCustomValidity(rule.name ? "" : "Enter a button name.");
  pattern.setCustomValidity(parsed ? "" : "Use a path or query like /shorts/{id} or /watch?v={id}.");
  template.setCustomValidity(valid ? "" : "Use an HTTP or HTTPS URL with a placeholder or a captured value after the host.");
  domains.setCustomValidity(!rule.domains ? "Use domain names like example.com, without paths or protocols."
    : automatic.checked && !rule.domains.length ? "Choose at least one domain for automatic redirects." : "");
  buttonPreview.hidden = !rule.name;
  if (rule.name) siteIcons.render(buttonPreview, rule, icons, monochrome.checked);
  const hint = $("#icon-hint");
  hint.hidden = !rule.iconOnly || !valid || !!siteIcons.source(rule, icons);
  if (!hint.hidden) hint.textContent = "Saving fetches the favicon from " + valid.hostname +
    ". If unavailable, the button uses its initial.";
  $("#example").hidden = !rule.template && !rule.convert;
  testURL.placeholder = exampleURL(rule);
  let page;
  try {
    page = new URL(testURL.value.trim() || testURL.placeholder);
  } catch {
    // Keep the preview local while the user types.
  }
  const target = page && openIn.destination(rule, page);
  output.classList.toggle("no-match", !target);
  output.textContent = target?.href ?? (pattern.validationMessage || template.validationMessage ||
    domains.validationMessage || (!page ? "Enter a complete test URL." : "This button won’t appear for this URL."));
}

function fill(rule) {
  nameInput.value = rule?.name ?? "";
  iconOnly.checked = rule?.iconOnly ?? !rule?.id;
  template.value = rule?.template ?? "";
  pattern.value = rule?.pattern ?? "";
  carry.checked = Boolean(rule?.carry);
  matching.open = Boolean(pattern.value || carry.checked);
  const fields = $("#template-fields");
  fields.hidden = fields.disabled = Boolean(rule?.convert);
  $("#map-hint").hidden = !rule?.convert;
  domains.value = rule?.domains.join(", ") ?? "";
  automatic.checked = Boolean(rule?.automatic);
  testURL.value = "";
  $("#example").open = false;
  preview();
}

function edit(rule) {
  editing = rule?.id;
  for (const row of list.children) row.setAttribute("aria-current", row.dataset.id === editing);
  $("#editor-title").textContent = rule ? "Edit button" : "New button";
  save.textContent = rule ? "Save changes" : "Add button";
  $("#cancel").hidden = !rule;
  const match = rule && openIn.presets.find(item => rule.convert ? item.convert === rule.convert :
    item.template === rule.template && (item.pattern ?? "") === (rule.pattern ?? ""));
  preset.value = match?.name ?? "";
  fill(rule);
  if (rule) nameInput.focus();
}

preset.addEventListener("change", () => fill(selectedPreset()));
pattern.addEventListener("invalid", () => { matching.open = true; });
for (const field of [template, pattern]) field.addEventListener("input", () => { preset.value = ""; });
form.addEventListener("input", preview);
$("#cancel").addEventListener("click", () => edit());

async function store(next, message, addedIcons = {}) {
  try {
    // The icon cache never travels with the rules loaded by website scripts.
    const changes = { "website.openIn.rules": next };
    const cache = { ...icons, ...addedIcons };
    const used = new Set(next.filter(rule => rule.iconOnly).map(rule => openIn.templateOrigin(rule.template)));
    for (const origin of Object.keys(cache)) if (!used.has(origin)) delete cache[origin];
    if (Object.keys(addedIcons).length || Object.keys(cache).length !== Object.keys(icons).length) {
      changes["website.openIn.icons"] = cache;
    }
    await ttweaks.storage.local.set(changes);
    status(message);
    return true;
  } catch {
    status("Couldn’t save changes", true);
    renderList();
    return false;
  }
}

async function remove(rule, index) {
  const origin = openIn.templateOrigin(rule.template);
  const savedIcon = icons[origin] ? { [origin]: icons[origin] } : {};
  if (!await store(rules.filter(item => item.id !== rule.id), "Deleted " + rule.name)) return;
  if (rule.id === editing) edit();
  undo.hidden = false;
  undo.onclick = () => {
    const next = rules.slice();
    next.splice(index, 0, rule);
    store(next, "Button restored", savedIcon);
  };
}

function move(index, offset) {
  const next = rules.slice();
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  store(next, "Order saved");
}

function renderList() {
  list.replaceChildren();
  $("#count").textContent = rules.length;
  $("#empty").hidden = rules.length > 0;
  rules.forEach((rule, index) => {
    const row = $("#button-row").content.firstElementChild.cloneNode(true);
    row.dataset.id = rule.id;
    row.setAttribute("aria-current", rule.id === editing);
    siteIcons.render(row.querySelector(".mark"), { ...rule, iconOnly: true }, icons, monochrome.checked);
    row.querySelector("h3").textContent = rule.name;
    row.querySelector("p").textContent = [rule.automatic && "Automatic", rule.iconOnly && "Icon only",
      rule.domains.join(", ") || "All websites", rule.pattern].filter(Boolean).join(" · ");
    const toggle = row.querySelector("input");
    toggle.setAttribute("aria-label", "Enable " + rule.name);
    toggle.checked = rule.enabled !== false;
    toggle.onchange = () => store(rules.map(item =>
      item === rule ? { ...rule, enabled: toggle.checked } : item), "Saved");
    const change = row.querySelector(".edit");
    change.setAttribute("aria-label", "Edit " + rule.name);
    change.onclick = () => edit(rule);
    const trash = row.querySelector(".delete");
    trash.setAttribute("aria-label", "Delete " + rule.name);
    trash.onclick = () => remove(rule, index);
    for (const [direction, offset] of [["up", -1], ["down", 1]]) {
      const button = row.querySelector("." + direction);
      button.setAttribute("aria-label", "Move " + rule.name + " " + direction);
      button.disabled = !rules[index + offset];
      button.onclick = () => move(index, offset);
    }
    list.append(row);
  });
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const original = editing;
  const rule = { id: original ?? crypto.randomUUID(), ...draft() };
  save.disabled = true;
  try {
    if (rule.automatic && ttweaks.browsingPermission &&
        !await browser.permissions.request(ttweaks.browsingPermission)) {
      status("Firefox declined browsing activity access. Uncheck automatic redirect to save a manual button.", true);
      return;
    }
    const addedIcons = {};
    if (rule.iconOnly && !siteIcons.source(rule, icons)) {
      const origin = openIn.templateOrigin(rule.template);
      form.inert = list.inert = true;
      save.textContent = "Saving…";
      const data = await siteIcons.download(origin);
      if (data) addedIcons[origin] = data;
    }
    if (original !== editing) return;
    const next = original ? rules.map(item => item.id === original ? { ...item, ...rule } : item) : [...rules, rule];
    if (await store(next, original ? "Changes saved" : "Button added", addedIcons)) edit();
  } catch {
    status("Couldn’t save changes", true);
  } finally {
    form.inert = list.inert = false;
    save.textContent = editing ? "Save changes" : "Add button";
    save.disabled = false;
  }
});

for (const [control, setting] of [[power, "enabled"], [monochrome, "monochrome"]]) {
  control.addEventListener("change", async () => {
    try {
      await ttweaks.storage.local.set({ ["website.openIn." + setting]: control.checked });
      status("Saved");
    } catch {
      control.checked = !control.checked;
      status("Couldn’t save changes", true);
    }
  });
}

ttweaks.observe("website.openIn", values => {
  power.checked = values.enabled;
  monochrome.checked = values.monochrome;
  monochrome.disabled = false;
  $("#paused").hidden = values.enabled;
  rules = values.rules;
  icons = values.icons;
  preview();
  renderList();
  if (editing && !rules.some(rule => rule.id === editing)) edit();
  power.disabled = save.disabled = false;
}, openIn.defaults).catch(() => status("Couldn’t load settings", true));
