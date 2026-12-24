// The popup, editor preview and document-start redirect must agree on the URL.
const openIn = (() => {
  const presets = [
    { name: "Wayback Machine", template: "https://web.archive.org/web/*/%s", domains: [] },
    { name: "archive.ph", template: "https://archive.ph/%s", domains: [] },
    { name: "Old Reddit", template: "https://old.reddit.com%p", domains: ["reddit.com"] },
    { name: "shitter.privacy2026.st", template: "https://shitter.privacy2026.st%p", domains: ["x.com", "twitter.com"] },
    { name: "Google Translate", template: "https://translate.google.com/translate?sl=auto&tl=en&u=%u", domains: [] },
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

  function expand(template, page) {
    // Keep the origin fixed. Only %p, which always begins with a slash,
    // can go directly after the host. Replace in one pass so page text
    // containing another placeholder stays intact.
    const origin = /^https?:\/\/[^/?#%\\@\s]+(?=[/?#]|%p)/i.exec(template);
    if (!origin || !/%[suph]/.test(template) || /[\s\\]/.test(template)) return null;
    const values = {
      "%s": page.href, "%u": encodeURIComponent(page.href),
      "%p": page.pathname + page.search + page.hash, "%h": page.hostname
    };
    try {
      const target = new URL(template.replace(/%[suph]/g, key => values[key]));
      return target.origin === new URL(origin[0]).origin ? target : null;
    } catch {
      return null;
    }
  }

  function destination(rule, page) {
    if (!rule || rule.enabled === false || !Array.isArray(rule.domains) ||
        !/^https?:$/.test(page.protocol) || page.username || page.password) return null;
    const host = hostname(page.hostname);
    if (rule.domains.length && !rule.domains.some(domain =>
      host === domain || host.endsWith("." + domain))) return null;
    const target = expand(rule.template, page);
    if (!target || hostname(target.hostname) === host) return null;
    return target;
  }

  const defaults = { rules: [{ id: "wayback", ...presets[0] }] };
  return { presets, defaults, parseDomains, expand, destination };
})();
