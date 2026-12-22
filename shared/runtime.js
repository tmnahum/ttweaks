ttweaks.register = function (id, start, hostname = location.hostname) {
  let cleanup;
  return this.observe(id, ({ enabled, scope, sites, siteDefault, ...options }) => {
    if (this.catalog[id].perSite) {
      enabled = scope === "all" || (scope === "site" && this.siteChoice({ sites, siteDefault }, hostname));
      // Editing another site's choices should leave this page untouched.
      if (enabled === Boolean(cleanup) && !this.catalog[id].settings) return;
    }
    cleanup?.();
    cleanup = enabled ? start(options) : undefined;
  }).catch(console.error);
};
