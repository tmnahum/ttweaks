const statusLine = document.querySelector('[role="status"]');
const sites = new Map();
const website = document.querySelector("#website");
const vault = document.querySelector("#open-vault");
vault.addEventListener("click", () => location.href = ttweaks.catalog.keymint.page);
const overlay = document.querySelector("#remove-overlay");
const destinations = document.querySelector("#destinations");
const { tabs, scripting } = globalThis.browser ?? chrome;
const toggleAll = document.querySelector("#toggle-all");
const ids = Object.keys(ttweaks.catalog);
const enabledIds = new Set();
const { browsingPermission } = ttweaks;
let hasConsent = !browsingPermission;

// After a declined lookup, the user can still turn everything else off
// in one click, including when they reopen the toolbar panel.
const allEnabled = () => ids.every(id => enabledIds.has(id) || (id === "youtube.dislikes" && !hasConsent));
const updateToggleAll = () => { toggleAll.textContent = allEnabled() ? "Disable all" : "Enable all"; };

async function syncConsent() {
  hasConsent = await browser.permissions.contains(browsingPermission);
  updateToggleAll();
}

// Request Firefox's optional data permission directly from the user's click.
// Chromium has no equivalent prompt. Both builds keep lookups off by default.
function allowDislikes() {
  return !browsingPermission || browser.permissions.request(browsingPermission);
}

async function tabURL(tab) {
  const url = tab.url || await tabs.sendMessage(tab.id, { type: "website.url" }, { frameId: 0 });
  return /^https?:/.test(url) ? new URL(url) : null;
}

async function currentWebsite() {
  try {
    const [tab] = await tabs.query({ active: true, currentWindow: true });
    const page = await tabURL(tab);
    if (page) return { tabId: tab.id, page };
  } catch {
    // The standalone options page and restricted tabs have no content script.
  }
  return {};
}

function showWebsite(reopen) {
  website.hidden = !website.querySelector("label:not([hidden]), button:not([hidden])");
  if (reopen) website.open = true;
}

async function removeOverlay(tabId) {
  overlay.disabled = true;
  try {
    const [frame] = await scripting.executeScript({
      target: { tabId }, files: ["/tweaks/website/overlay-tools.js", "/tweaks/website/overlay.js"]
    });
    if (typeof frame?.result !== "boolean") throw new Error();
    statusLine.textContent = frame.result ? "Overlay removed" : "No overlay found";
  } catch {
    statusLine.textContent = "Can’t access page";
  } finally {
    overlay.disabled = false;
  }
}

function showDestinations({ tabId, page }, { enabled, rules, icons, monochrome }) {
  destinations.replaceChildren();
  if (!enabled || !page) return;
  for (const rule of rules) {
    const target = openIn.destination(rule, page);
    if (!target) continue;
    const button = element(destinations, "button");
    siteIcons.render(button, rule, icons, monochrome);
    button.title += "\n" + target.href;
    button.addEventListener("click", async () => {
      try {
        // The site may have changed its path since the popup opened.
        const url = await tabURL(await tabs.get(tabId));
        const next = url && openIn.destination(rule, url);
        if (!next) throw new Error();
        await tabs.create({ url: next.href });
      } catch {
        statusLine.textContent = "Couldn’t open page";
      }
    });
  }
}

toggleAll.addEventListener("click", async () => {
  const enable = !allEnabled();
  toggleAll.disabled = true;
  try {
    const allowLookup = enable && await allowDislikes();
    const changes = {};
    for (const id of ids) {
      if (ttweaks.catalog[id].perSite) changes[id + ".scope"] = enable ? "site" : "off";
      else if (id === "youtube.dislikes") changes[id + ".enabled"] = allowLookup;
      else changes[id + ".enabled"] = enable;
    }
    await ttweaks.storage.local.set(changes);
    statusLine.textContent = enable && !allowLookup ? "Dislikes off" : "Saved";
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

function addSwitch(parent, label, accessibleName) {
  const toggle = element(element(parent, "label", label), "input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  if (accessibleName) toggle.setAttribute("aria-label", accessibleName);
  toggle.disabled = true;
  return toggle;
}

function addTweak(id, tweak, site) {
  const hostname = site.page?.hostname;
  if (!sites.has(tweak.site)) {
    const section = element(document.querySelector("main"), "details");
    section.open = true;
    element(element(section, "summary"), "h2", tweak.site);
    sites.set(tweak.site, section);
  }

  const card = element(sites.get(tweak.site), "article");
  card.dataset.tweak = id;
  const controls = {};
  let current;
  async function save(name, value) {
    try {
      if (id === "youtube.dislikes" && name === "enabled" && value && !await allowDislikes()) {
        render(current);
        statusLine.textContent = "Dislikes off";
        return;
      }
      await ttweaks.storage.local.set({ [id + "." + name]: value });
      statusLine.textContent = "Saved";
    } catch {
      render(current);
      statusLine.textContent = "Couldn’t save changes";
    }
  }

  let siteSwitch;
  if (tweak.perSite) {
    element(card, "h3", tweak.title);
    siteSwitch = addSwitch(website.querySelector("#site-switches"), tweak.title,
      hostname ? tweak.title + " on " + hostname : tweak.title);
    siteSwitch.parentElement.hidden = true;
    siteSwitch.addEventListener("change", () => {
      const choices = current.sites.filter(site => site !== hostname);
      if (siteSwitch.checked !== current.siteDefault) choices.push(hostname);
      save("sites", choices);
    });
  } else {
    controls.enabled = addSwitch(card, tweak.title);
  }

  const description = element(card, "p", tweak.description);
  if (tweak.perSite) {
    const group = element(card, "div");
    group.className = "scopes";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", tweak.title);
    for (const [value, text] of [["off", "Off"], ["site", "Per website"], ["all", "All"]]) {
      const label = element(group, "label");
      const radio = element(label, "input");
      radio.type = "radio";
      radio.name = id;
      radio.value = value;
      radio.disabled = true;
      element(label, "span", text);
    }
  }
  if (tweak.url) {
    description.append(" ");
    const link = element(description, "a", "Learn more");
    link.href = tweak.url;
    link.target = "_blank";
    link.rel = "noreferrer";
  }
  let pageLink;
  if (tweak.page) {
    pageLink = element(card, "a", tweak.pageLabel);
    pageLink.href = tweak.page;
    if (!tweak.inPanel) pageLink.target = "_blank";
    pageLink.rel = "noopener";
  }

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

  function render(values) {
    if (tweak.perSite) {
      for (const radio of card.querySelectorAll('input[type="radio"]')) {
        radio.checked = values.scope === radio.value;
        radio.disabled = false;
      }
      siteSwitch.disabled = !hostname;
      siteSwitch.checked = Boolean(hostname) && ttweaks.siteChoice(values, hostname);
      siteSwitch.parentElement.hidden = values.scope !== "site";
      showWebsite(values.scope === "site" && current?.scope !== "site");
    } else if (id === "keymint") {
      vault.hidden = !values.enabled;
      showWebsite(values.enabled && !current?.enabled);
    } else if (id === "website.overlay") {
      overlay.hidden = !values.enabled;
      showWebsite(values.enabled && !current?.enabled);
    } else if (id === "website.openIn") {
      showDestinations(site, values);
      showWebsite(values.enabled && !current?.enabled);
    }
    if (tweak.inPanel) pageLink.hidden = !values.enabled;
    current = values;
    if (tweak.perSite ? values.scope !== "off" : values.enabled) enabledIds.add(id);
    else enabledIds.delete(id);
    updateToggleAll();
    for (const [name, control] of Object.entries(controls)) {
      control.disabled = name !== "enabled" && !values.enabled;
      if (control.type === "checkbox") control.checked = values[name];
      else control.value = values[name];
    }
  }

  card.addEventListener("change", ({ target }) => {
    if (target.type === "radio") return save("scope", target.value);
    const name = Object.keys(controls).find(key => controls[key] === target);
    save(name, target.type === "checkbox" ? target.checked : target.value);
  });
  if (id === "website.openIn" && site.page) {
    tabs.onUpdated.addListener((tabId, change) => {
      if (tabId !== site.tabId || !change.url) return;
      const page = new URL(change.url);
      if (page.origin !== site.page.origin) return;
      site.page = page;
      if (current?.enabled) {
        showDestinations(site, current);
        showWebsite(false);
      }
    });
  }
  return ttweaks.observe(id, render, id === "website.openIn" ? openIn.defaults : {});
}

currentWebsite().then(async site => {
  if (browsingPermission) {
    browser.permissions.onAdded.addListener(syncConsent);
    browser.permissions.onRemoved.addListener(syncConsent);
    await syncConsent();
  }
  website.querySelector("p").textContent = site.page?.hostname ||
    "Open ttweaks from the toolbar on a website to use these controls.";
  overlay.disabled = !site.page;
  overlay.addEventListener("click", () => removeOverlay(site.tabId));
  await Promise.all(ids.map(id => addTweak(id, ttweaks.catalog[id], site)));
  toggleAll.disabled = false;
}).catch(() => {
  statusLine.textContent = "Couldn’t load settings";
});
