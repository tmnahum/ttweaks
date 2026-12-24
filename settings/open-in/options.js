const $ = selector => document.querySelector(selector);
const power = $("#enabled");
const form = $("form");
const preset = $("#preset");
const nameInput = $("#name");
const template = $("#template");
const domains = $("#domains");
const automatic = $("#automatic");
const save = $("#save");
const undo = $("#undo");
const list = $("#buttons");
let rules = [];
let editing;

for (const rule of openIn.presets) preset.add(new Option(rule.name, rule.name));

function status(text, error = false) {
  const line = $(".feedback span");
  line.textContent = text;
  line.classList.toggle("error", error);
  undo.hidden = true;
}

function preview() {
  const hosts = openIn.parseDomains(domains.value);
  const sample = new URL("https://" + (hosts?.[0] || "example.com") + "/story?id=42#top");
  const target = openIn.expand(template.value.trim(), sample);
  domains.placeholder = automatic.checked ? "example.com" : "All websites";
  nameInput.setCustomValidity(nameInput.value.trim() ? "" : "Enter a button name.");
  template.setCustomValidity(target ? "" : "Enter an HTTP or HTTPS URL with a placeholder after the host.");
  domains.setCustomValidity(!hosts ? "Use domain names like example.com, without paths or protocols."
    : automatic.checked && !hosts.length ? "Choose at least one domain for automatic redirects." : "");
  $("#example").hidden = !target;
  $("#example small").textContent = "Example for " + sample.href;
  $("output").textContent = target?.href ?? "";
}

function fill(rule) {
  nameInput.value = rule?.name ?? "";
  template.value = rule?.template ?? "";
  domains.value = rule?.domains.join(", ") ?? "";
  automatic.checked = Boolean(rule?.automatic);
  preview();
}

function edit(rule) {
  editing = rule?.id;
  for (const row of list.children) row.setAttribute("aria-current", row.dataset.id === editing);
  $("#editor-title").textContent = rule ? "Edit button" : "New button";
  save.textContent = rule ? "Save changes" : "Add button";
  $("#cancel").hidden = !rule;
  preset.value = openIn.presets.find(item => item.template === rule?.template)?.name ?? "";
  fill(rule);
  if (rule) nameInput.focus();
}

preset.addEventListener("change", () => fill(openIn.presets.find(item => item.name === preset.value)));
template.addEventListener("input", () => { preset.value = ""; });
form.addEventListener("input", preview);
$("#cancel").addEventListener("click", () => edit());

async function store(next, message) {
  try {
    await ttweaks.storage.local.set({ "website.openIn.rules": next });
    status(message);
    return true;
  } catch {
    status("Couldn’t save changes", true);
    renderList();
    return false;
  }
}

async function remove(rule, index) {
  if (!await store(rules.filter(item => item.id !== rule.id), "Deleted " + rule.name)) return;
  if (rule.id === editing) edit();
  undo.hidden = false;
  undo.onclick = () => {
    const next = rules.slice();
    next.splice(index, 0, rule);
    store(next, "Button restored");
  };
}

function move(index, offset) {
  const next = rules.slice();
  [next[index], next[index + offset]] = [next[index + offset], next[index]];
  store(next, "Order saved");
}

function renderList() {
  list.replaceChildren();
  $("#empty").hidden = rules.length > 0;
  rules.forEach((rule, index) => {
    const row = $("#button-row").content.firstElementChild.cloneNode(true);
    row.dataset.id = rule.id;
    row.setAttribute("aria-current", rule.id === editing);
    row.querySelector("h3").textContent = "Open in " + rule.name;
    row.querySelector("p").textContent = (rule.automatic ? "Automatic · " : "") +
      (rule.domains.join(", ") || "All websites");
    const toggle = row.querySelector("input");
    toggle.setAttribute("aria-label", "Enable " + rule.name);
    toggle.checked = rule.enabled !== false;
    toggle.onchange = () => store(rules.map(item =>
      item === rule ? { ...rule, enabled: toggle.checked } : item), "Saved");
    row.querySelector(".edit").onclick = () => edit(rule);
    row.querySelector(".delete").onclick = () => remove(rule, index);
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
  save.disabled = true;
  try {
    if (automatic.checked && ttweaks.browsingPermission &&
        !await browser.permissions.request(ttweaks.browsingPermission)) {
      status("Firefox declined browsing activity access. Uncheck automatic redirect to save a manual button.", true);
      return;
    }
    const rule = {
      id: editing ?? crypto.randomUUID(), name: nameInput.value.trim(), template: template.value.trim(),
      domains: openIn.parseDomains(domains.value), automatic: automatic.checked
    };
    const next = editing ? rules.map(item => item.id === editing ? { ...item, ...rule } : item) : [...rules, rule];
    if (await store(next, editing ? "Changes saved" : "Button added")) edit();
  } catch {
    status("Couldn’t save changes", true);
  } finally {
    save.disabled = false;
  }
});

power.addEventListener("change", async () => {
  try {
    await ttweaks.storage.local.set({ "website.openIn.enabled": power.checked });
    status("Saved");
  } catch {
    power.checked = !power.checked;
    status("Couldn’t save changes", true);
  }
});

ttweaks.observe("website.openIn", values => {
  power.checked = values.enabled;
  $("#paused").hidden = values.enabled;
  rules = values.rules;
  renderList();
  if (editing && !rules.some(rule => rule.id === editing)) edit();
  power.disabled = save.disabled = false;
}, openIn.defaults).catch(() => status("Couldn’t load settings", true));
