const statusLine = document.querySelector('[role="status"]');
const sites = new Map();
const toggleAll = document.querySelector("#toggle-all");
const ids = Object.keys(ttweaks.catalog);
const enabledIds = new Set();

toggleAll.addEventListener("click", async () => {
  const enable = enabledIds.size !== ids.length;
  toggleAll.disabled = true;
  try {
    await ttweaks.storage.local.set(Object.fromEntries(ids.map(id => [id + ".enabled", enable])));
    statusLine.textContent = "Saved";
  } catch {
    statusLine.textContent = "Couldn’t save changes";
  } finally {
    toggleAll.disabled = false;
  }
});

function element(parent, tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

function addTweak(id, tweak) {
  if (!sites.has(tweak.site)) {
    const section = element(document.querySelector("main"), "details");
    section.open = true;
    element(element(section, "summary"), "h2", tweak.site);
    sites.set(tweak.site, section);
  }

  const card = element(sites.get(tweak.site), "article");
  card.dataset.tweak = id;
  const title = element(card, "label", tweak.title);
  const toggle = element(title, "input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.disabled = true;
  const description = element(card, "p", tweak.description);
  if (tweak.url) {
    description.append(" ");
    const link = element(description, "a", "Learn more");
    link.href = tweak.url;
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  if (tweak.page) {
    const link = element(card, "a", "Controller settings");
    link.href = tweak.page;
    link.target = "_blank";
    link.rel = "noopener";
  }

  const controls = { enabled: toggle };
  for (const [name, field] of Object.entries(tweak.settings ?? {})) {
    const row = element(card, "label", field.label);
    if (field.choices) {
      const select = element(row, "select");
      for (const [value, label] of Object.entries(field.choices)) {
        select.add(new Option(label, value));
      }
      controls[name] = select;
    } else {
      const input = element(row, "input");
      input.type = typeof field.default === "boolean" ? "checkbox" : "text";
      controls[name] = input;
    }
    controls[name].disabled = true;
  }

  let current;
  function render(values) {
    current = values;
    if (values.enabled) enabledIds.add(id);
    else enabledIds.delete(id);
    toggleAll.textContent = enabledIds.size === ids.length ? "Disable all" : "Enable all";
    for (const [name, control] of Object.entries(controls)) {
      control.disabled = name !== "enabled" && !values.enabled;
      if (control.type === "checkbox") control.checked = values[name];
      else control.value = values[name];
    }
  }

  card.addEventListener("change", async ({ target }) => {
    const name = Object.keys(controls).find(key => controls[key] === target);
    const value = target.type === "checkbox" ? target.checked : target.value;
    try {
      await ttweaks.storage.local.set({ [id + "." + name]: value });
      statusLine.textContent = "Saved";
    } catch {
      render(current);
      statusLine.textContent = "Couldn’t save changes";
    }
  });
  return ttweaks.observe(id, render);
}

Promise.all(ids.map(id => addTweak(id, ttweaks.catalog[id]))).then(() => {
  toggleAll.disabled = false;
}).catch(() => {
  statusLine.textContent = "Couldn’t load settings";
});
