const statusLine = document.querySelector('[role="status"]');
const sites = new Map();
const pageSection = document.querySelector("#page");
const website = document.querySelector("#website");
const qr = document.querySelector("#open-qr");
const vault = document.querySelector("#open-vault");
vault.addEventListener("click", () => location.href = ttweaks.catalog.keymint.page);
const overlay = document.querySelector("#remove-overlay");
const shortcuts = document.querySelector("#shortcuts");
const destinations = document.querySelector("#destinations");
const { tabs, scripting, runtime } = globalThis.browser ?? chrome;
const toggleAll = document.querySelector("#toggle-all");
document.querySelector("#backups").onclick = () => tabs.create({ url: runtime.getURL("settings/backups.html") });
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
    const site = { noteTabId: tab.id, noteAddress: tab.url };
    if (tab.url?.startsWith("file:")) return { ...site, volumeTabId: tab.id };
    const page = await tabURL(tab).catch(() => null);
    if (page) return { ...site, tabId: tab.id, page, noteAddress: page.href };
    return site;
  } catch {
    // The standalone options page and restricted tabs have no content script.
  }
  return {};
}

function showSection(section, reopen) {
  section.hidden = !section.querySelector("select:not([hidden]), textarea:not([hidden]), label:not([hidden]), button:not([hidden])");
  if (reopen) section.open = true;
  if (section === pageSection) sizePopup();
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

// Runs in the active tab's isolated world. Ignore metadata left behind by
// client-side navigation when the page identifies a different track.
function readTrack(href) {
  if (location.href !== href) return null;
  const meta = key => document.querySelector('meta[property="' + key + '"],meta[itemprop="' + key + '"],meta[name="' + key + '"]')?.content;
  const youtube = /(^|\.)youtube\.com$/.test(location.hostname);
  const id = new URL(location.href).searchParams.get("v");
  const videoId = meta("videoId") || meta("identifier");
  const stale = youtube && videoId && videoId !== id;
  let music = !stale && (meta("genre") === "Music" || meta("og:type") === "music.song");
  const video = youtube && document.querySelector("#movie_player video");
  if (video) {
    // Reuse the extension’s player classifier after YouTube navigates in place.
    const receive = event => { music = event.detail === "music"; };
    video.addEventListener("ttweaks-videospeed-type", receive, { once: true });
    video.dispatchEvent(new CustomEvent("ttweaks-videospeed-query", { composed: true, detail: "video" }));
    video.removeEventListener("ttweaks-videospeed-type", receive);
  }
  const text = selector => {
    const element = document.querySelector(selector);
    return (element?.content || element?.textContent || "").trim();
  };
  const spotify = location.hostname === "open.spotify.com";
  const soundcloud = /(^|\.)soundcloud\.com$/.test(location.hostname);
  const pagePath = path => path.replace(/^\/intl-[\w-]+\//, "/").replace(/\/$/, "");
  const canonical = meta("og:url") || document.querySelector('link[rel="canonical"]')?.href;
  const oldTrack = (spotify || soundcloud) && canonical && URL.canParse(canonical) &&
    pagePath(new URL(canonical).pathname) !== pagePath(location.pathname);
  const og = !stale && !oldTrack && meta("og:title");
  let title = og || document.title;
  let artist = "";
  if (spotify) {
    title = text('[data-testid="track-page"] h1') || title;
    artist = text('[data-testid="track-page"] a[href*="/artist/"]') ||
      (!oldTrack && (meta("music:musician_description") || meta("og:description")?.match(/^(.+?) · /)?.[1]));
  } else if (soundcloud) {
    const stream = document.title.match(/^Stream (.+) by (.+?) \| /i);
    title = text(".soundTitle__title") || og || stream?.[1] || document.title;
    // The verified badge contains an SVG title that is part of textContent.
    const username = document.querySelector(".soundTitle__username")?.cloneNode(true);
    username?.querySelectorAll(".verifiedBadge, svg").forEach(badge => badge.remove());
    artist = username?.textContent.trim().split("\n")[0] || stream?.[2];
  } else if (youtube) {
    if (location.hostname === "music.youtube.com") {
      title = text("ytmusic-player-bar .title") || title;
      artist = text("ytmusic-player-bar .byline a");
    } else {
      title = text("ytd-watch-metadata h1") || title;
      const channel = text("ytd-watch-metadata #channel-name a") || text('[itemprop="author"] [itemprop="name"]');
      if (/ - Topic$/i.test(channel)) artist = channel.replace(/ - Topic$/i, "");
    }
    title = title.replace(/^\(\d+\)\s*/, "")
      .replace(/\s*[(\[](?:official )?(?:music video|video|audio|lyric video|lyrics|visualizer)[\])]/gi, "")
      .replace(/\s+[-–—]\s+(?!(?:YouTube)(?: Music)?$)/g, " ");
  }
  title = title.replace(/\s+(?:[|–-] |on )(?:Spotify|YouTube(?: Music)?|SoundCloud|Apple Music|Deezer|TIDAL|Amazon Music).*$/i, "")
    .replace(/\s*[-–]\s*song(?:, lyrics, and music video| and lyrics) by /i, " ")
    .replace(/\s+/g, " ").trim();
  if (!title || /^(?:Spotify|SoundCloud|YouTube(?: Music)?|Apple Music Web Player)$/i.test(title)) return null;
  if (!artist && !oldTrack && !stale) artist = meta("music:musician_description") || text('[itemprop="byArtist"] [itemprop="name"]');
  artist = artist?.trim() || "";
  return { title, music, artist: title.toLowerCase().includes(artist.toLowerCase()) ? "" : artist };
}

async function currentTrack(tabId, page) {
  try {
    const [frame] = await scripting.executeScript({ target: { tabId }, func: readTrack, args: [page.href] });
    return frame.result;
  } catch {
    return null;
  }
}

// Only resolve on click. A title alone, ambiguous matches or a blocked
// lookup should leave the user with the original Genius search.
async function geniusLyrics(search) {
  const query = search.searchParams.get("q");
  const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  try {
    const endpoint = new URL("/api/search/song", search);
    endpoint.searchParams.set("q", query);
    const response = await fetch(endpoint, {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(2500)
    });
    if (!response.ok) return search;
    const { response: results } = await response.json();
    const hits = results.sections?.flatMap(section => section.hits) ?? results.hits ?? [];
    const matches = new Set();
    for (const { result } of hits) {
      const artist = result?.primary_artist?.name;
      if (!artist || !result.title || !result.url) continue;
      if (normalize(artist + " " + result.title) !== normalize(query)) continue;
      const url = new URL(result.url);
      if (url.origin === search.origin && !url.username && !url.password && /^\/[^/]+-lyrics$/.test(url.pathname)) {
        matches.add(url.href);
      }
    }
    if (matches.size === 1) return new URL([...matches][0]);
  } catch {
    // Genius may return a verification page or time out.
  }
  return search;
}

async function publicationURL(endpoint) {
  const response = await fetch(endpoint, { credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error();
  const { post } = await response.json();
  const url = new URL(post.canonical_url);
  if (url.protocol !== "https:" || url.username || url.password || !url.pathname.startsWith("/p/")) throw new Error();
  return url;
}

function sizePopup() {
  // Measure a single row before allowing wrapping at the popup width limit.
  shortcuts.style.width = "max-content";
  const width = Math.ceil(shortcuts.getBoundingClientRect().width);
  shortcuts.style.width = "";
  const inset = pageSection.offsetWidth - shortcuts.offsetWidth;
  document.body.style.minWidth = width ? `clamp(340px, ${width + inset}px, 740px)` : "";
}

pageSection.addEventListener("toggle", sizePopup);

async function copyMarkdown(tabId, markdown) {
  markdown.disabled = true;
  try {
    const [frame] = await scripting.executeScript({
      target: { tabId },
      files: ["/tweaks/website/vendor/turndown/turndown.js", "/tweaks/website/markdown.js"]
    });
    if (!frame?.result) {
      statusLine.textContent = "No content to copy";
      return;
    }
    await navigator.clipboard.writeText(frame.result);
    statusLine.textContent = "Markdown copied";
  } catch {
    statusLine.textContent = "Couldn’t copy Markdown";
  } finally {
    markdown.disabled = false;
  }
}

async function openShortcut(tabId, url) {
  // Some browsers decide where to group a tab as soon as the link opens.
  try {
    await scripting.executeScript({
      target: { tabId },
      func: href => {
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        // Cra groups links opened behind the source page.
        const mac = navigator.platform.startsWith("Mac");
        link.dispatchEvent(new MouseEvent("click", { view: window, metaKey: mac, ctrlKey: !mac }));
      },
      args: [url]
    });
  } catch {
    // Restricted pages may disallow script injection.
    await tabs.create({ url, openerTabId: tabId, active: false });
  }
}

let destinationVersion = 0;
async function showDestinations({ tabId, page }, values) {
  const { enabled, rules, icons, monochrome } = values;
  const version = ++destinationVersion;
  destinations.replaceChildren();
  if (!enabled || !page) return;
  const needTrack = rules.some(rule => rule.convert === "music" && openIn.applies(rule, page) &&
    openIn.trackService(rule, page));
  const track = needTrack && await currentTrack(tabId, page);
  if (version !== destinationVersion) return;
  for (const rule of openIn.buttons(values)) {
    if (rule === openIn.markdownButton) {
      const button = element(destinations, "button");
      button.id = rule.id;
      siteIcons.render(button, rule);
      button.addEventListener("click", () => copyMarkdown(tabId, button));
      continue;
    }
    const target = openIn.destination(rule, page, track);
    if (!target) continue;
    const button = element(destinations, "button");
    siteIcons.render(button, rule, icons, monochrome);
    if (rule.convert !== "publication") button.title += "\n" + target.href;
    button.addEventListener("click", async () => {
      try {
        // The site may have changed its path since the popup opened.
        const url = await tabURL(await tabs.get(tabId));
        let next = url && openIn.destination(rule, url, rule.convert === "music" && await currentTrack(tabId, url));
        if (next?.origin === "https://genius.com" && rule.convert === "music") {
          button.disabled = true;
          try {
            next = await geniusLyrics(next);
          } finally {
            button.disabled = false;
          }
        }
        if (next && rule.convert === "publication") next = await publicationURL(next);
        if (!next) throw new Error();
        await openShortcut(tabId, next.href);
      } catch {
        statusLine.textContent = "Couldn’t open page";
      }
    });
  }
  if (needTrack) showSection(pageSection, false);
}

toggleAll.addEventListener("click", async () => {
  const enable = !allEnabled();
  toggleAll.disabled = true;
  try {
    const allowLookup = enable && await allowDislikes();
    const changes = {};
    for (const id of ids) {
      if (ttweaks.catalog[id].perTab) changes[id + ".scope"] = enable ? "tab" : "off";
      else if (ttweaks.catalog[id].perSite) changes[id + ".scope"] = enable ? "site" : "off";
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

async function addTweak(id, tweak, site) {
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

  let siteSwitch, volume;
  if (tweak.perTab) {
    element(card, "h3", tweak.title);
    volume = await volumeControl(card, site.tabId ?? site.volumeTabId);
  } else if (tweak.perSite) {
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
  if (tweak.perSite || tweak.perTab) {
    const group = element(card, "div");
    group.className = "scopes";
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", tweak.title);
    const scopes = tweak.perTab
      ? [["off", "Off"], ["tab", "Per tab"], ["global", "Global"]]
      : [["off", "Off"], ["site", "Per website"], ["all", "All"]];
    for (const [value, text] of scopes) {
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
    if (tweak.perSite || tweak.perTab) {
      for (const radio of card.querySelectorAll('input[type="radio"]')) {
        radio.checked = values.scope === radio.value;
        radio.disabled = false;
      }
    }
    if (tweak.perTab) {
      volume(values);
      showSection(pageSection, values.scope === "tab" && current?.scope !== "tab");
    } else if (tweak.perSite) {
      siteSwitch.disabled = !hostname;
      siteSwitch.checked = Boolean(hostname) && ttweaks.siteChoice(values, hostname);
      siteSwitch.parentElement.hidden = values.scope !== "site";
      showSection(website, values.scope === "site" && current?.scope !== "site");
    } else if (id === "website.notes") {
      renderNotes(site, values.enabled);
    } else if (id === "website.qr") {
      qr.hidden = !values.enabled || !site.page;
      showSection(pageSection, !qr.hidden && !current?.enabled);
    } else if (id === "keymint") {
      vault.hidden = !values.enabled;
      showSection(pageSection, values.enabled && !current?.enabled);
    } else if (id === "website.overlay") {
      overlay.hidden = !values.enabled;
      showSection(pageSection, values.enabled && !current?.enabled);
    } else if (id === "website.openIn") {
      showDestinations(site, values);
      showSection(pageSection, values.enabled && !current?.enabled);
    }
    if (tweak.inPanel) pageLink.hidden = !values.enabled;
    current = values;
    if (tweak.perSite || tweak.perTab ? values.scope !== "off" : values.enabled) enabledIds.add(id);
    else enabledIds.delete(id);
    updateToggleAll();
    for (const [name, control] of Object.entries(controls)) {
      control.disabled = name !== "enabled" && !values.enabled;
      if (tweak.settings?.[name]?.hideWhenDisabled) control.parentElement.hidden = !values.enabled;
      if (control.type === "checkbox") control.checked = values[name];
      else control.value = values[name];
    }
  }

  card.addEventListener("change", ({ target }) => {
    if (target.type === "range") return;
    if (target.type === "radio") return save("scope", target.value);
    const name = Object.keys(controls).find(key => controls[key] === target);
    save(name, target.type === "checkbox" ? target.checked : target.value);
  });
  if (id === "website.openIn" && site.page) {
    tabs.onUpdated.addListener((tabId, change) => {
      if (tabId !== site.tabId || !(change.url || change.title || change.status === "complete")) return;
      const page = new URL(change.url || site.page);
      if (page.origin !== site.page.origin) return;
      site.page = page;
      if (current?.enabled) {
        showDestinations(site, current);
        showSection(pageSection, false);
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
  qr.addEventListener("click", async () => {
    try {
      const url = await tabURL(await tabs.get(site.tabId));
      if (!url) throw new Error();
      const target = new URL("qr/index.html", location.href);
      target.hash = encodeURIComponent(url.href);
      await tabs.create({ url: target.href, openerTabId: site.tabId });
    } catch {
      statusLine.textContent = "Couldn’t open QR code";
    }
  });
  setupNoteAccess(site);
  overlay.disabled = !site.page;
  overlay.addEventListener("click", () => removeOverlay(site.tabId));
  await Promise.all(ids.map(id => addTweak(id, ttweaks.catalog[id], site)));
  toggleAll.disabled = false;
}).catch(() => {
  statusLine.textContent = "Couldn’t load settings";
});

async function volumeControl(card, tabId) {
  const { session, local } = ttweaks.storage;
  const key = "volume." + tabId;
  let tabLevel = tabId == null ? 100 : (await session.get(key))[key] ?? 100;
  const row = document.querySelector("#volume-template").content.firstElementChild.cloneNode(true);
  const slider = row.querySelector("input");
  let scope;

  function display(level) {
    row.querySelector("span").textContent = level + "%";
    slider.setAttribute("aria-valuetext", level + "%");
  }
  slider.oninput = () => {
    const position = slider.valueAsNumber;
    const level = position <= 100 ? position : 100 + (position - 100) * 4;
    display(level);
    // Forward activation for both modes, but keep level changes on one
    // ordered path through storage. Script injections can finish out of order.
    if (tabId != null && level !== 100) {
      scripting.executeScript({
        target: { tabId, allFrames: true },
        func: () => globalThis.ttweaksActivateVolume?.()
      }).then(results => {
        if (results.every(frame => !frame.result)) statusLine.textContent = "Reload the media tab";
      }).catch(() => {});
    }
    if (scope === "global") local.set({ "volume.level": level });
    else {
      tabLevel = level;
      if (level === 100) session.remove(key);
      else session.set({ [key]: level });
    }
  };
  row.querySelector("button").onclick = () => {
    slider.value = 100;
    slider.oninput();
  };
  return values => {
    if (scope !== values.scope) {
      scope = values.scope;
      row.remove();
      if (scope === "global") card.append(row);
      if (scope === "tab" && tabId != null) pageSection.querySelector("article").prepend(row);
    }
    const level = scope === "global" ? values.level : tabLevel;
    slider.value = level > 100 ? 100 + (level - 100) / 4 : level;
    display(level);
  };
}
