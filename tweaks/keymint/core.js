/* Pure TOTP and encryption helpers; no browser dependencies. */
(function (root) {
  const enc = new TextEncoder();
  function base32(value) {
    const s = String(value).toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
    if (!s || /[^A-Z2-7]/.test(s)) throw Error("Enter a valid Base32 secret.");
    let bits = 0,
      n = 0;
    const bytes = [];
    for (const c of s) {
      n = (n << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((n >>> bits) & 255);
      }
    }
    if (!bytes.length || (bits && n & ((1 << bits) - 1))) throw Error("Invalid Base32 padding.");
    return new Uint8Array(bytes);
  }
  function origin(value) {
    const u = new URL(value.includes("://") ? value : `https://${value}`);
    if (
      u.username ||
      u.password ||
      !(
        u.protocol === "https:" ||
        (u.protocol === "http:" && ["localhost", "127.0.0.1"].includes(u.hostname))
      )
    )
      throw Error("Use an HTTPS website (or local test server).");
    return u.origin;
  }
  // Firefox match patterns omit ports; code authorization still compares full origins.
  function pattern(value) {
    const u = new URL(origin(value));
    return `${u.protocol}//${u.hostname}/*`;
  }
  function account(input) {
    let a = { ...input };
    if (String(a.secret).trim().startsWith("otpauth://")) {
      const u = new URL(a.secret.trim());
      if (u.hostname !== "totp") throw Error("Only TOTP accounts are supported, not HOTP.");
      const label = decodeURIComponent(u.pathname.slice(1));
      a = {
        ...a,
        name: a.name || label,
        secret: u.searchParams.get("secret") || "",
        algorithm: u.searchParams.get("algorithm") || "SHA1",
        digits: u.searchParams.get("digits") || 6,
        period: u.searchParams.get("period") || 30,
      };
    }
    a.secret = String(a.secret)
      .toUpperCase()
      .replace(/[\s=-]/g, "");
    if (base32(a.secret).length < 10) throw Error("Secret must contain at least 80 bits.");
    a.algorithm = String(a.algorithm || "SHA1")
      .toUpperCase()
      .replace("-", "");
    if (!["SHA1", "SHA256", "SHA512"].includes(a.algorithm)) throw Error("Unsupported TOTP algorithm.");
    a.digits = Number(a.digits || 6);
    a.period = Number(a.period || 30);
    if (![6, 8].includes(a.digits) || !Number.isInteger(a.period) || a.period < 15 || a.period > 120)
      throw Error("Use 6 or 8 digits and a period of 15–120 seconds.");
    a.name = String(a.name || "")
      .trim()
      .slice(0, 120);
    if (!a.name) throw Error("Give this account a name.");
    a.origin = a.origin === "" ? "" : origin(a.origin);
    a.mode = a.mode === "auto" ? "auto" : "box";
    return {
      id: a.id || crypto.randomUUID(),
      name: a.name,
      secret: a.secret,
      algorithm: a.algorithm,
      digits: a.digits,
      period: a.period,
      origin: a.origin,
      mode: a.mode,
    };
  }
  async function totp(a, time = Date.now()) {
    const counter = new Uint8Array(8);
    new DataView(counter.buffer).setBigUint64(0, BigInt(Math.floor(time / 1000 / a.period)));
    const key = await crypto.subtle.importKey(
      "raw",
      base32(a.secret),
      { name: "HMAC", hash: a.algorithm.replace("SHA", "SHA-") },
      false,
      ["sign"],
    );
    const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
    const offset = bytes[bytes.length - 1] & 15;
    const n = new DataView(bytes.buffer).getUint32(offset) & 0x7fffffff;
    return String(n % 10 ** a.digits).padStart(a.digits, "0");
  }
  const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const un64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  async function derive(password, salt) {
    const material = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
      "deriveBits",
    ]);
    return b64(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: un64(salt), iterations: 600000 },
        material,
        256,
      ),
    );
  }
  async function aes(key, usage) {
    return crypto.subtle.importKey("raw", un64(key), "AES-GCM", false, [usage]);
  }
  async function seal(accounts, key, salt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aes(key, "encrypt"),
      enc.encode(JSON.stringify(accounts)),
    );
    return { version: 1, salt, iv: b64(iv), data: b64(data) };
  }
  async function open(vault, key) {
    return JSON.parse(
      new TextDecoder().decode(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: un64(vault.iv) },
          await aes(key, "decrypt"),
          un64(vault.data),
        ),
      ),
    );
  }
  root.Keymint = { base32, origin, pattern, account, totp, b64, derive, seal, open };
  if (typeof module !== "undefined") module.exports = root.Keymint;
})(globalThis);
