function parseExport(text) {
  text = text.trim();
  let entries;
  if (/^[\[{]/.test(text)) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error("Invalid JSON. Choose a plain-text export.");
    }
    entries = Array.isArray(data) ? data : (data.entries ?? data.accounts ?? [data]);
  } else
    entries = text
      .split(/\r?\n/)
      .map((line) => line.trim().replace(/,$/, ""))
      .filter(Boolean);
  if (!Array.isArray(entries)) throw Error("Expected a list of accounts.");
  const accounts = [];
  let skipped = 0;
  for (const entry of entries) {
    try {
      const row = typeof entry === "string" ? { uri: entry } : (entry.content ?? entry);
      if (row.type && String(row.type).toLowerCase() !== "totp") throw Error();
      const uri = row.uri ?? row.otpauth;
      const url = uri ? new URL(uri) : null;
      if (url && (url.protocol !== "otpauth:" || url.hostname !== "totp")) throw Error();
      const issuer = url?.searchParams.get("issuer") || row.issuer || "";
      let name =
        row.name || row.label || (url && decodeURIComponent(url.pathname.slice(1))) || entry.name || issuer;
      if (issuer && !name.toLowerCase().startsWith(issuer.toLowerCase())) name = issuer + " · " + name;
      const account = Keymint.account({
        name,
        secret: uri || row.secret,
        algorithm: row.algorithm,
        digits: row.digits,
        period: row.period,
        origin: "",
        mode: "auto",
      });
      const site =
        row.origin ||
        row.website ||
        entry.website ||
        url?.searchParams.get("website") ||
        (/^(?:https:\/\/)?[\w.-]+\.[a-z]{2,}$/i.test(issuer) ? issuer : "");
      if (site) {
        try {
          account.origin = Keymint.origin(site);
        } catch {}
      }
      accounts.push(account);
    } catch {
      skipped++;
    }
  }
  if (!accounts.length)
    throw Error("No supported TOTP accounts found. Use a plain-text export, not an encrypted backup.");
  return { accounts, skipped };
}
if (typeof module !== "undefined") module.exports = parseExport;
