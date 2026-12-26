// The popup, editor preview and document-start redirect must agree on the URL.
const openIn = (() => {
  // Only track pages can supply a useful cross-service search.
  const services = [
    ["Spotify", "open.spotify.com", /^\/(?:intl-[\w-]+\/)?track\/\w+/, "/search/%u", "/track/123"],
    ["SoundCloud", "soundcloud.com", /^\/(?!discover\/|search\/|you\/|charts\/|stream\/|settings\/)[^/]+\/(?!sets|tracks|likes|reposts|albums|popular-tracks)[^/]+\/?$/, "/search/sounds?q=%u", "/artist/song"],
    ["Apple Music", "music.apple.com", /^\/(?:[a-z]{2}\/)?(?:song\/|album\/.*[?&]i=\d+)/, "/us/search?term=%u", "/us/song/song/123"],
    ["YouTube Music", "music.youtube.com", /^\/watch\?.*\bv=.+/, "/search?q=%u", "/watch?v=123"],
    ["YouTube", "youtube.com", /^\/watch\?.*\bv=.+/, "/results?search_query=%u", "/watch?v=123"],
    ["Deezer", "deezer.com", /^\/(?:\w+\/)?track\/\d+/, "/search/%u", "/track/123"],
    ["TIDAL", "tidal.com", /^\/(?:browse\/)?track\/\d+/, "/search?q=%u", "/browse/track/123"],
    ["Amazon Music", "music.amazon.com", /^\/(?:tracks\/|albums\/.*[?&]trackAsin=)/, "/search/%u", "/tracks/123"],
    ["Bandcamp", "bandcamp.com", /^\/track\/[^/]+/, "/search?q=%u", "/track/song"]
  ].map(([name, host, match, search, example]) => ({
    name, host, match, template: "https://" + host + search, example: "https://" + host + example
  }));
  const music = [{ name: "Genius", template: "https://genius.com/search?q=%u" }, ...services]
    .map(({ name, template }) => ({
      name, template, convert: "music", domains: services.filter(item => item.name !== name).map(item => item.host)
    }));

  function trackService(rule, page) {
    const host = hostname(page.hostname);
    const service = services.find(item => host === item.host || host.endsWith("." + item.host));
    if (!service || !rule.domains.includes(service.host) || rule.template === service.template ||
        !service.match.test(page.pathname + page.search)) return null;
    return service;
  }

  const instances = {
    "shitter.privacy2026.st": ["shitter.privacy2026.st", "nitter.catsarch.com", "nitter.r4fo.com"],
    Redlib: ["redlib.catsarch.com", "redlib.tiekoetter.com", "redlib.r4fo.com"],
    Invidious: ["inv.nadeko.net", "invidious.nerdvpn.de", "invidious.tiekoetter.com"]
  };
  const presets = [
    { name: "Wayback Machine", template: "https://web.archive.org/web/*/%s", domains: [] },
    { name: "archive.ph", template: "https://archive.ph/%s", domains: [] },
    { name: "Old Reddit", template: "https://old.reddit.com%p", domains: ["reddit.com"] },
    { label: "Nitter / Shitter", name: "shitter.privacy2026.st", template: "https://shitter.privacy2026.st%p", domains: ["x.com", "twitter.com"] },
    { name: "Redlib", template: "https://redlib.catsarch.com%p", domains: ["reddit.com"] },
    { name: "Invidious", template: "https://inv.nadeko.net%p", domains: ["youtube.com", "youtu.be"] },
    ...music,
    ...[
      ["Google", "www.google.com/search"],
      ["DuckDuckGo", "duckduckgo.com/"],
      ["Bing", "www.bing.com/search"],
      ["Brave Search", "search.brave.com/search"],
      ["Kagi", "kagi.com/search"]
    ].map(([engine, path]) => ({
      engine, name: engine + " discussions", template: "https://" + path + "?q=%22%u%22", domains: []
    })),
    { name: "Wappalyzer", template: "https://workspace.wappalyzer.com/lookup?website=%h", domains: [] },
    { name: "VirusTotal", template: "https://www.virustotal.com/gui/search/%u", domains: [] },
    { name: "Substack publication", convert: "publication", domains: ["substack.com"],
      example: "https://substack.com/home/post/p-230491530" },
    { name: "Kagi Translate", template: "https://translate.kagi.com/%s", domains: [] },
    { name: "Google Translate", template: "https://translate.google.com/translate?sl=auto&tl=en&u=%u", domains: [] },
    { name: "Yandex Translate", template: "https://translate.yandex.com/translate?lang=en&url=%u", domains: [] },
    {
      label: "YouTube Shorts → regular video", name: "YouTube player", domains: ["youtube.com"],
      pattern: "/shorts/{id}", template: "https://www.youtube.com/watch?v={id}", carry: true,
      example: "https://www.youtube.com/shorts/abc123def45?t=12"
    },
    {
      label: "Google Maps → Apple Maps", name: "Apple Maps", domains: ["google.com"],
      convert: "toApple", example: "https://www.google.com/maps/search/coffee/@40.75,-73.98,15z"
    },
    {
      label: "Apple Maps → Google Maps", name: "Google Maps", domains: ["maps.apple.com"],
      convert: "toGoogle", example: "https://maps.apple.com/directions?destination=Central+Park&mode=walking"
    },
    { name: "github.dev", template: "https://github.dev%p", domains: ["github.com"] }
  ];

  const hostname = host => host.toLowerCase().replace(/\.$/, "");

  function parseDomains(text) {
    const domains = new Set();
    for (const part of text.split(/[\s,]+/).filter(Boolean)) {
      if (/[/\\@?#%:*]/.test(part)) return null;
      let domain;
      try {
        domain = hostname(new URL("https://" + part).hostname);
      } catch {
        return null;
      }
      if (!domain.split(".").every(label => /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))) return null;
      domains.add(domain);
    }
    return [...domains];
  }

  const segments = path => path.replace(/\/$/, "").split("/").slice(1);

  // A capture matches one path segment or query value. Keep matching literal
  // so user-supplied patterns never run as code or unbounded regular expressions.
  function parsePattern(text = "") {
    if (typeof text !== "string" || (text && (!/^[/?]/.test(text) || /[\s#\\]/.test(text)))) return null;
    const [path, search, extra] = text.split("?");
    if (extra !== undefined || search?.split("&").includes("")) return null;
    let parts;
    try {
      parts = path ? segments(path).map(decodeURIComponent) : null;
    } catch {
      return null;
    }
    const tail = parts?.at(-1) === "*";
    if (tail) parts.pop();
    // Firefox's content script wrappers hide URLSearchParams iterators.
    const params = new URLSearchParams(search ?? "");
    const query = new Map();
    params.forEach((value, key) => query.set(key, value));
    if (query.size !== params.size) return null;
    const names = new Set();
    for (const key of query.keys()) {
      if (!key || /[{}*]/.test(key)) return null;
    }
    for (const value of [...(parts ?? []), ...query.values()]) {
      if (/^\{[a-z_]\w*\}$/i.test(value)) names.add(value);
      else if (/[{}*]/.test(value)) return null;
    }
    return { parts, tail, query, names };
  }

  function match(pattern, page) {
    const values = new Map();
    function test(key, value) {
      if (!pattern.names.has(key)) return value === key;
      if (!value || (values.has(key) && values.get(key) !== value)) return false;
      values.set(key, value);
      return true;
    }
    const { parts, tail, query } = pattern;
    if (parts) {
      const path = segments(page.pathname);
      if (path.length < parts.length || (!tail && path.length !== parts.length)) return null;
      for (const [i, part] of parts.entries()) {
        try {
          if (!test(part, decodeURIComponent(path[i]))) return null;
        } catch {
          return null;
        }
      }
    }
    for (const [key, part] of query) {
      if (!test(part, page.searchParams.get(key))) return null;
    }
    return values;
  }

  // Only %p, which always begins with a slash, can go directly after the host.
  function templateOrigin(template) {
    const base = /^https?:\/\/[^/?#%\\@{}\s]+(?=[/?#]|%p)/i.exec(template);
    if (!base || /[\s\\]/.test(template)) return null;
    try {
      return new URL(base[0]).origin;
    } catch {
      return null;
    }
  }

  function expand(template, page, captures = new Map()) {
    const origin = templateOrigin(template);
    if (!origin) return null;
    // Replace in one pass so text containing another placeholder stays intact.
    const tokens = /%[suph]|\{[a-zA-Z_]\w*\}/g;
    const fields = template.match(tokens);
    if (!fields || /[{}]/.test(template.replace(tokens, ""))) return null;
    const values = {
      "%s": page.href, "%u": encodeURIComponent(page.href),
      "%p": page.pathname + page.search + page.hash, "%h": page.hostname
    };
    try {
      if (fields.some(key => !Object.hasOwn(values, key) && !captures.has(key))) return null;
      const target = new URL(template.replace(tokens, key => values[key] ?? encodeURIComponent(captures.get(key))));
      return target.origin === origin ? target : null;
    } catch {
      return null;
    }
  }

  function applies(rule, page) {
    if (!rule || rule.enabled === false || !Array.isArray(rule.domains) ||
        !/^https?:$/.test(page.protocol) || page.username || page.password) return false;
    const host = hostname(page.hostname);
    return !rule.domains.length || rule.domains.some(domain => host === domain || host.endsWith("." + domain));
  }

  function postId(page) {
    return /^(www\.)?substack\.com$/.test(page.hostname) &&
      /^\/(?:home\/post\/p-|inbox\/post\/|@[^/]+\/p-)(\d+)\/?$/.exec(page.pathname)?.[1];
  }

  function destination(rule, page, track) {
    if (!applies(rule, page)) return null;
    if (rule.convert === "publication") {
      if (rule.automatic) return null;
      const id = postId(page);
      return id ? new URL("https://substack.com/api/v1/posts/by-id/" + id) : null;
    }
    if (rule.convert === "music") {
      const service = trackService(rule, page);
      if (!service || !track?.title || (service.name === "YouTube" && !track.music)) return null;
      const query = [track.artist, track.title].filter(Boolean).join(" ");
      if (!music.some(item => item.template === rule.template)) return null;
      return new URL(rule.template.replace("%u", encodeURIComponent(query.toWellFormed())));
    }
    if (rule.convert) return mapLinks.convert(rule.convert, page);
    const pattern = parsePattern(rule.pattern);
    const captures = pattern && match(pattern, page);
    if (!captures) return null;
    if (instances.Invidious.some(host => rule.template === "https://" + host + "%p")) {
      const short = page.hostname === "youtu.be" ? page.pathname.slice(1) :
        /^\/shorts\/([\w-]+)/.exec(page.pathname)?.[1];
      if (short && /^[\w-]+$/.test(short)) {
        page = new URL(page);
        page.pathname = "/watch";
        page.searchParams.set("v", short);
      }
    }
    const target = expand(rule.template, page, captures);
    if (!target) return null;
    if (rule.carry) {
      const fixed = new URLSearchParams(target.search);
      page.searchParams.forEach((value, key) => {
        if (!fixed.has(key) && !pattern.query.has(key)) target.searchParams.append(key, value);
      });
      if (!target.hash) target.hash = page.hash;
    }
    // A same-site rewrite must take the page out of the matching pattern.
    if (hostname(target.hostname) === hostname(page.hostname) && match(pattern, target)) return null;
    return target;
  }

  // Markdown participates in button ordering, but never in URL matching.
  const markdownButton = { id: "copy-markdown", name: "Copy page as Markdown", iconOnly: true, domains: [] };
  function buttons({ rules, markdown, markdownIndex }) {
    const result = rules.slice();
    if (markdown) result.splice(markdownIndex ?? result.length, 0, markdownButton);
    return result;
  }

  const defaults = {
    markdownIndex: null,
    rules: [
      ["redlib", "Redlib"],
      ["genius", "Genius"],
      ["shitter", "shitter.privacy2026.st"],
      ["apple-maps", "Apple Maps"],
      ["archive", "archive.ph"],
      ["kagi", "Kagi Translate"],
      ["google-discussions", "Google discussions"]
    ].map(([id, name]) => ({
      ...presets.find(preset => preset.name === name), id, enabled: true, iconOnly: true
    })),
    icons: {}
  };
  return { buttons, markdownButton, presets, services, instances, trackService, defaults, parseDomains, parsePattern, templateOrigin, expand, applies, destination };
})();
