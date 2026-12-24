const { test } = require("node:test");
const assert = require("node:assert/strict");
const K = require("../tweaks/keymint/core.js");
function encode(s) {
  let bits = 0,
    n = 0,
    out = "";
  for (const c of Buffer.from(s)) {
    n = (n << 8) | c;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[(n >>> bits) & 31];
    }
  }
  if (bits) out += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[(n << (5 - bits)) & 31];
  return out;
}
test("RFC 6238 reference vectors for all supported hashes", async () => {
  const times = [59, 1111111109, 1111111111, 1234567890, 2000000000, 20000000000];
  const vectors = {
    SHA1: ["94287082", "07081804", "14050471", "89005924", "69279037", "65353130"],
    SHA256: ["46119246", "68084774", "67062674", "91819424", "90698825", "77737706"],
    SHA512: ["90693936", "25091201", "99943326", "93441116", "38618901", "47863826"],
  };
  for (const [algorithm, expected] of Object.entries(vectors)) {
    const length = { SHA1: 20, SHA256: 32, SHA512: 64 }[algorithm];
    const secret = encode("1234567890".repeat(7).slice(0, length));
    for (let i = 0; i < times.length; i++)
      assert.equal(await K.totp({ secret, algorithm, digits: 8, period: 30 }, times[i] * 1000), expected[i]);
  }
});
test("URI import and origin normalization", () => {
  const a = K.account({
    secret: "otpauth://totp/Example%3Aalice?secret=JBSWY3DPEHPK3PXP&algorithm=SHA256&digits=8&period=60",
    origin: "https://example.com/login",
    mode: "auto",
  });
  assert.equal(a.name, "Example:alice");
  assert.equal(a.origin, "https://example.com");
  assert.equal(a.algorithm, "SHA256");
  assert.equal(a.period, 60);
  assert.throws(() => K.account({ ...a, secret: "otpauth://hotp/a?secret=ABC" }));
  assert.throws(() => K.origin("http://example.com"));
  assert.throws(() => K.origin("https://user:pass@example.com"));
  assert.notEqual(K.origin("https://evil.example.com"), a.origin);
});
test("invalid settings and secrets are rejected", () => {
  for (const change of [
    { secret: "abcd!" },
    { digits: 7 },
    { period: 0.5 },
    { algorithm: "MD5" },
    { name: "" },
  ])
    assert.throws(() =>
      K.account({ name: "Test", origin: "example.com", secret: "JBSWY3DPEHPK3PXP", ...change }),
    );
});
test("encrypted vault round trip, wrong password, tampering and random IV", async () => {
  const salt = K.b64(crypto.getRandomValues(new Uint8Array(16)));
  const key = await K.derive("test password!", salt);
  const data = [{ secret: "JBSWY3DPEHPK3PXP" }];
  const vault = await K.seal(data, key, salt);
  assert.deepEqual(await K.open(vault, key), data);
  assert.ok(!JSON.stringify(vault).includes(data[0].secret));
  assert.notEqual(vault.iv, (await K.seal(data, key, salt)).iv);
  await assert.rejects(K.open(vault, await K.derive("wrong password", salt)));
  await assert.rejects(
    K.open({ ...vault, data: vault.data.replace(/^./, vault.data[0] === "A" ? "B" : "A") }, key),
  );
});

test("Firefox permission patterns omit ports while origins retain them", () => {
  assert.equal(K.pattern("https://example.com:8443/login"), "https://example.com/*");
  assert.equal(K.origin("https://example.com:8443/login"), "https://example.com:8443");
  assert.equal(K.pattern("http://localhost:8000"), "http://localhost/*");
});
test("Proton JSON, generic accounts and mixed URI lists", () => {
  const parse = require("../settings/keymint/parse.js");
  const uri =
    "otpauth://totp/user?secret=JBSWY3DPEHPK3PXP&issuer=example.com&digits=8&period=60&algorithm=SHA256";
  const {
    accounts: [a],
  } = parse(
    JSON.stringify({ version: 1, entries: [{ content: { uri, entry_type: "totp", name: "user" } }] }),
  );
  assert.equal(a.origin, "https://example.com");
  assert.equal(a.mode, "auto");
  assert.equal(a.digits, 8);
  assert.equal(a.period, 60);
  assert.equal(a.algorithm, "SHA256");
  assert.equal(parse(uri + "\n" + uri.replace("totp", "hotp")).skipped, 1);
  assert.equal(parse('[{"name":"Test","secret":"JBSWY3DPEHPK3PXP"}]').accounts[0].origin, "");
  assert.throws(() => parse('{"encrypted":true}'));
});
