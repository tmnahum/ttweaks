// Use the same identity for the toolbar editors and the per-tab badge.
function noteKeys(address) {
  if (!/^https?:/.test(address)) return null;
  const url = new URL(address);
  url.username = url.password = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|fbclid|gclid|msclkid|dclid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
  }
  return { page: "note.page." + url.href, website: "note.website." + url.hostname };
}
