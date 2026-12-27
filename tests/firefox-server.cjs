// Run after ./package.sh. Two independent Firefox profiles and disposable storage.
const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { resolve, join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { once } = require("node:events");
const withFirefox = require("./firefox-driver.cjs");
const dir = mkdtempSync(join(tmpdir(), "ttweaks-sync-"));
const script = resolve("server/server.py");
const note = "note.website.sync.test";
const profile = test => withFirefox(dir, () => ({ body: "<p>Activity fixture</p>" }), test);

(async () => {
  let server;
  try {
    execFileSync("python3", [script, "init"], { cwd: dir });
    const password = readFileSync(join(dir, "password"), "utf8").trim();
    server = spawn("python3", ["-u", "-c", `
import http.server, runpy, sys
class Local(http.server.ThreadingHTTPServer):
    def __init__(self, address, handler): super().__init__(("127.0.0.1", 0), handler)
    def server_activate(self):
        super().server_activate()
        print(self.server_port)
http.server.ThreadingHTTPServer = Local
runpy.run_path(sys.argv[1], run_name="__main__")
`, script],
      { cwd: dir, env: { ...process.env, DATA: dir, VERIFIER: join(dir, "verifier") } });
    server.stderr.pipe(process.stderr);
    const [port] = await once(server.stdout, "data", { signal: AbortSignal.timeout(5000) });
    const url = "http://127.0.0.1:" + port.toString().trim() + "/backup";
    async function connect(ff, secret) {
      await ff.run((address, value) => {
        document.querySelector("#address").value = address;
        document.querySelector("#password").value = value;
      }, url, secret);
      await ff.click("#server-form button");
      await ff.wait(() => document.querySelector('[role=status]').textContent);
      const message = await ff.run(() => document.querySelector('[role=status]').textContent);
      assert.match(message, secret === password ? /connected and synced/ : /rejected the password/);
    }
    await profile(async first => {
      await first.go(first.settings + "backups.html");
      await connect(first, "wrong");
      await first.run(() => browser.storage.local.set({ "screentime.enabled": true }));
      await first.go("https://activity.test/");
      await first.wait(() => document.body.textContent.includes("Activity fixture"));
      await delay(1100);
      await first.go(first.settings + "backups.html");
      await first.run(key => browser.storage.local.set({ [key]: "original", "screentime.enabled": false }), note);
      await connect(first, password);
      assert(!readFileSync(join(dir, "snapshot")).includes("original"));
      await first.go(first.settings + "index.html");
      await profile(async second => {
        await second.go(second.settings + "backups.html");
        await connect(second, password);
        assert.equal(await second.run(async key => (await browser.storage.local.get(key))[key], note), "original");
        await second.go(second.settings + "screentime/index.html");
        await second.wait(() => document.querySelector("tbody")?.textContent.includes("activity.test"));
        assert.equal(await second.run(() => document.querySelector('[data-mode="combined"]').getAttribute("aria-pressed")), "true");
        assert.equal(await second.run(async () => (await browser.alarms.get("ttweaks.backup.server")).periodInMinutes), 5);
        const before = readFileSync(join(dir, "snapshot"));
        await first.run(key => browser.storage.local.set({ [key]: "changed" }), note);
        const deadline = Date.now() + 6000;
        while (before.equals(readFileSync(join(dir, "snapshot"))) && Date.now() < deadline) await delay(50);
        assert(!before.equals(readFileSync(join(dir, "snapshot"))));
        await second.run(() => browser.alarms.create("ttweaks.backup.server", { when: Date.now() + 200 }));
        await second.wait(async key => (await browser.storage.local.get(key))[key] === "changed", note);
        await second.go(second.settings + "backups.html");
        await second.wait(() => !document.querySelector("#server-actions").hidden);
        await second.run(key => browser.storage.local.remove(key), note);
        await second.click("#server-sync");
        await second.wait(() => !document.querySelector("#server-sync").disabled);
        await first.go(first.settings + "backups.html");
        await first.wait(() => !document.querySelector("#server-actions").hidden);
        await first.click("#server-sync");
        await first.wait(async key => !(await browser.storage.local.get(key))[key], note);
        await second.click("#server-stop");
        await second.wait(() => document.querySelector("#server-actions").hidden);
        assert.equal(await second.run(async () => Boolean(await browser.alarms.get("ttweaks.backup.server"))), false);
      });
    });
    console.log("Firefox encrypted server sync passed");
  } finally {
    server?.kill();
    rmSync(dir, { recursive: true, force: true });
  }
})();
