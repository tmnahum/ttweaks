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

const service = $("#service");
const instance = $("#instance");
const sources = $("#sources");
const groups = new Map([
  ["Find discussions", openIn.presets.filter(rule => rule.engine)],
  ["Translate", openIn.presets.filter(rule => ["Google Translate", "Yandex Translate", "Kagi Translate"].includes(rule.name))],
  ["Maps", openIn.presets.filter(rule => ["toApple", "toGoogle"].includes(rule.convert))],
  ["Music streaming", openIn.presets.filter(rule => rule.convert === "music" && rule.name !== "Genius")]
]);
const groupFor = rule => [...groups].find(([, items]) => items.includes(rule))?.[0];
for (const rule of openIn.presets) {
  const group = groupFor(rule);
  if (group && groups.get(group)[0] !== rule) continue;
  preset.add(new Option(group || rule.label || rule.name, group || rule.name));
}
const selectedPreset = () => openIn.presets.find(item =>
  item.name === (groups.has(preset.value) ? service.value : preset.value));

function configure(rule) {
  const group = groups.get(preset.value);
  $("#service-field").hidden = !group;
  $("#service-field label").textContent = rule?.engine ? "Search engine" : "Open in";
  service.replaceChildren(...(group ?? []).map(item => new Option(item.engine ?? item.name, item.name)));
  if (group && rule) service.value = rule.name;
  const hosts = Object.hasOwn(openIn.instances, rule?.name) ? openIn.instances[rule.name] : [];
  $("#instance-field").hidden = !hosts.length;
  instance.replaceChildren(...hosts.map(host => new Option(host, host)));
}

function setSources(rule, saved) {
  sources.replaceChildren();
  const music = rule?.convert === "music";
  const maps = preset.value === "Maps";
  sources.hidden = !music && !maps;
  $("#domain-fields").hidden = music || rule?.convert === "publication";
  if (sources.hidden) return;
  const legend = document.createElement("legend");
  legend.textContent = "Show on";
  sources.append(legend);
  const choices = music ? openIn.services.filter(item => rule.domains.includes(item.host)) :
    [{ name: rule.convert === "toApple" ? "Google Maps" : "Apple Maps", host: rule.domains[0] }];
  for (const { name, host } of choices) {
    const label = document.createElement("label");
    label.className = "check";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = host;
    input.checked = music ? saved.domains.includes(host) : true;
    input.required = maps;
    label.append(input, name);
    sources.append(label);
  }
}

instance.onchange = () => {
  template.value = "https://" + instance.value + "%p";
  if (openIn.instances["shitter.privacy2026.st"].includes(nameInput.value)) nameInput.value = instance.value;
  preview();
};
service.onchange = () => {
  const next = selectedPreset();
  if (next.convert) return fill(next);
  if (groups.get(preset.value).some(item => item.name === nameInput.value)) nameInput.value = next.name;
  template.value = next.template;
  preview();
};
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
    domains: selectedPreset()?.convert === "music" ?
      [...sources.querySelectorAll(":checked")].map(input => input.value) : openIn.parseDomains(domains.value), automatic: automatic.checked,
    template: template.value.trim(), pattern: pattern.value.trim(), carry: carry.checked,
    convert: selectedPreset()?.convert ?? ""
  };
}

function exampleURL(rule) {
  if (rule.convert === "music") return openIn.services.find(item => rule.domains.includes(item.host))?.example || "";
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
  sources.querySelector("input")?.setCustomValidity(rule.convert === "music" && !rule.domains.length ?
    "Choose at least one music service." : "");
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
  const target = page && openIn.destination(rule, page, { title: "Song", artist: "Artist", music: true });
  output.classList.toggle("no-match", !target);
  output.textContent = target && rule.convert === "publication" ? "Open the original publication for this post" : target?.href ?? (pattern.validationMessage || template.validationMessage ||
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
  const chosen = selectedPreset();
  setSources(chosen, rule);
  if (instance.options.length) instance.value = new URL(openIn.templateOrigin(rule.template)).hostname;
  $("#map-hint").hidden = preset.value !== "Maps";
  const manual = ["music", "publication"].includes(rule?.convert);
  automatic.closest("label").hidden = automatic.disabled = manual;
  const hint = $("#service-hint");
  hint.hidden = !manual && !chosen?.engine && chosen?.name !== "VirusTotal";
  hint.textContent = chosen?.engine ?
    "Search for the full URL in double quotes. Avoid sharing private links." :
    rule?.convert === "music" ?
    "Search by track title and artist on click. YouTube videos must be categorized as Music. Preview uses a sample song." :
    rule?.convert === "publication" ? "On click, ask Substack for the original publication link." :
    "VirusTotal receives the full URL. Avoid sharing private links.";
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
  const match = rule && openIn.presets.find(item => rule.convert ? item.convert === rule.convert &&
    (rule.convert !== "music" || item.template === rule.template) :
    openIn.instances[item.name]?.some(host => rule.template === "https://" + host + "%p") ||
    item.template === rule.template && (item.pattern ?? "") === (rule.pattern ?? ""));
  preset.value = groupFor(match) ?? match?.name ?? "";
  configure(match);
  fill(rule);
  if (rule) nameInput.focus();
}

preset.addEventListener("change", () => {
  configure(groups.get(preset.value)?.[0] ?? selectedPreset());
  fill(selectedPreset());
});
pattern.addEventListener("invalid", () => { matching.open = true; });
for (const field of [template, pattern]) field.addEventListener("input", () => { preset.value = ""; configure(); $("#service-hint").hidden = true; });
form.addEventListener("input", preview);
$("#cancel").addEventListener("click", () => edit());

async function store(next, message, addedIcons = {}) {
  try {
    // The icon cache never travels with the rules loaded by website scripts.
    const index = next.indexOf(openIn.markdownButton);
    const destinations = next.filter(rule => rule !== openIn.markdownButton);
    const changes = { "website.openIn.rules": destinations };
    if (index >= 0) changes["website.openIn.markdownIndex"] = index === destinations.length ? null : index;
    const cache = { ...icons, ...addedIcons };
    const used = new Set(destinations.filter(rule => rule.iconOnly).map(rule => openIn.templateOrigin(rule.template)));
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
    siteIcons.render(row.querySelector(".mark"), rule.iconOnly ? rule : { ...rule, iconOnly: true }, icons, monochrome.checked);
    row.querySelector("h3").textContent = rule.name;
    row.querySelector("p").textContent = [rule.automatic && "Automatic", rule.iconOnly && "Icon only",
      rule.domains.join(", ") || "All websites", rule.pattern].filter(Boolean).join(" · ");
    if (rule === openIn.markdownButton) {
      row.querySelector(".edit").remove();
      row.querySelector(".delete").remove();
      row.querySelector("input").remove();
    } else {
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
    }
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
    const next = rules.slice();
    if (original) {
      const index = next.findIndex(item => item.id === original);
      next[index] = { ...next[index], ...rule };
    } else if (next.at(-1) === openIn.markdownButton) {
      next.splice(-1, 0, rule);
    } else {
      next.push(rule);
    }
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
  rules = openIn.buttons(values);
  icons = values.icons;
  preview();
  renderList();
  if (editing && !rules.some(rule => rule.id === editing)) edit();
  power.disabled = save.disabled = false;
}, openIn.defaults).catch(() => status("Couldn’t load settings", true));
