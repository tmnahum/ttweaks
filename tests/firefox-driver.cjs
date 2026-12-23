// Use geckodriver for temporary add-on installation and native permission
// prompts. WebDriver BiDi serves the fixtures at the real matching URLs.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { resolve } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

async function intercept(socket, route) {
  let id = 0;
  const pending = new Map();
  function send(method, params) {
    return new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  socket.addEventListener("message", async event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.type === "error") reject(new Error(message.message));
      else resolve(message.result);
      return;
    }
    if (!message.params.isBlocked) return;
    const { request } = message.params;
    const { status = 200, type = "text/html", headers, body } = route(new URL(request.url), request);
    await send("network.provideResponse", {
      request: request.request, statusCode: status,
      headers: Object.entries({ "Content-Type": type, ...headers }).map(([name, value]) =>
        ({ name, value: { type: "string", value } })),
      body: Buffer.isBuffer(body) ? { type: "base64", value: body.toString("base64") }
        : { type: "string", value: body }
    });
  });
  await once(socket, "open");
  await send("session.subscribe", { events: ["network.beforeRequestSent"] });
  await send("network.addIntercept", {
    phases: ["beforeRequestSent"], urlPatterns: [{ type: "pattern", protocol: "https" }]
  });
}

module.exports = async function withFirefox(folder, route, test) {
  const driver = spawn(process.env.GECKODRIVER || "geckodriver",
    ["--port=0", "--websocket-port=0", "--allow-system-access"]);
  let host, session = "", socket;
  const call = async (path, data) => {
    const response = await fetch(host + session + path, {
      method: data === "DELETE" ? "DELETE" : data === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json" },
      body: data && data !== "DELETE" ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(30000)
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(path + " " + value.message);
    return value;
  };

  try {
    let diagnostic = "";
    driver.stderr.on("data", chunk => { if (!host) diagnostic += chunk; });
    const [line] = await Promise.race([
      once(driver.stdout, "data", { signal: AbortSignal.timeout(10000) }), once(driver, "exit")
    ]);
    const address = String(line).match(/127\.0\.0\.1:\d+/);
    if (!address) throw new Error("Could not start geckodriver. " + (diagnostic || line));
    host = "http://" + address[0];
    driver.stdout.resume();
    const uuid = randomUUID();
    const { sessionId, capabilities } = await call("/session", { capabilities: { alwaysMatch: {
      browserName: "firefox", webSocketUrl: true, pageLoadStrategy: "eager",
      "moz:firefoxOptions": {
        binary: process.env.FIREFOX_PATH, args: ["-headless"],
        prefs: {
          "extensions.webextensions.uuids": JSON.stringify({ "ttweaks@local": uuid }),
          "extensions.getAddons.showPane": false, "extensions.htmlaboutaddons.recommendations.enabled": false,
          "browser.download.folderList": 2, "browser.download.dir": folder, "media.autoplay.default": 0
        }
      }
    } } });
    session = "/session/" + sessionId;
    console.log("Testing Firefox " + capabilities.browserVersion);
    socket = new WebSocket(capabilities.webSocketUrl);
    await intercept(socket, route);
    const id = await call("/moz/addon/install", {
      path: resolve("ttweaks-firefox.zip"), temporary: true
    });
    assert.equal(id, "ttweaks@local");
    const settings = "moz-extension://" + uuid + "/settings/";
    const go = url => call("/url", { url });
    const run = (fn, ...args) => call("/execute/sync", { script: "return (" + fn + ")(...arguments)", args });
    async function wait(fn, ...args) {
      const end = Date.now() + 6000;
      while (!await run(fn, ...args)) {
        if (Date.now() > end) throw new Error("Timed out waiting for " + fn + " at " + await call("/url"));
        await delay(30);
      }
    }
    const elementId = element => element["element-6066-11e4-a52e-4f735466cecf"];
    const click = async selector => {
      const element = typeof selector === "string" ? await call("/element", { using: "css selector", value: selector }) : selector;
      await call("/element/" + elementId(element) + "/click", {});
    };
    const key = (...keys) => call("/actions", { actions: [{
      type: "key", id: "keyboard", actions: [
        ...keys.map(value => ({ type: "keyDown", value })),
        ...keys.reverse().map(value => ({ type: "keyUp", value }))
      ]
    }] });
    await test({ call, go, run, wait, click, key, elementId, settings, version: parseInt(capabilities.browserVersion) });
  } finally {
    socket?.close();
    try {
      if (session) await call("", "DELETE");
    } finally {
      driver.kill();
    }
  }
};
