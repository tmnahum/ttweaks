const { test } = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const fs = require("node:fs");
const script = fs.readFileSync("tweaks/keymint/content.js", "utf8");
const pause = () => new Promise((r) => setTimeout(r, 40));
function page(html, accounts = [{ id: "one", name: "Example", mode: "auto", digits: 6 }]) {
  const dom = new JSDOM(html, { url: "https://example.com", runScripts: "outside-only" });
  const w = dom.window;
  let listener;
  const calls = [];
  w.HTMLInputElement.prototype.getClientRects = function () {
    return this.hidden ? [] : [{}];
  };
  w.browser = {
    runtime: {
      sendMessage: async (m) => {
        calls.push(m);
        return { ok: true, data: m.type === "matches" ? { locked: false, accounts } : { code: "012345" } };
      },
      onMessage: { addListener: (l) => (listener = l) },
    },
  };
  w.ttweaks = { observe: async (id, render) => render({ enabled: true, origins: [w.location.origin] }) };
  w.eval(script);
  return { dom, w, calls, send: (m) => new Promise((resolve) => listener(m, {}, resolve)) };
}
test("autofill targets OTP only, preserves existing input, dispatches events, never submits", async () => {
  const p = page(
    '<form><input id="otp" autocomplete="one-time-code"><input name="email"><input name="security-code" value="999999"></form>',
  );
  let inputs = 0,
    submits = 0;
  p.w.document.addEventListener("input", () => inputs++);
  p.w.document.addEventListener("submit", () => submits++);
  await pause();
  assert.equal(p.w.document.querySelector("#otp").value, "012345");
  assert.equal(p.w.document.querySelector("[name=email]").value, "");
  assert.equal(p.w.document.querySelector("[name=security-code]").value, "999999");
  assert.equal(inputs, 1);
  assert.equal(submits, 0);
  p.dom.window.close();
});
test("split fields are filled together and not repeated", async () => {
  const p = page(
    "<fieldset>" +
      Array.from({ length: 6 }, (_, i) => `<input aria-label="OTP digit ${i + 1}" maxlength="1">`).join("") +
      "</fieldset>",
  );
  await pause();
  assert.equal([...p.w.document.querySelectorAll("input")].map((x) => x.value).join(""), "012345");
  assert.equal(p.calls.filter((m) => m.type === "code").length, 1);
  p.dom.window.close();
});
test("box mode and ambiguous accounts never autofill; explicit fill works", async () => {
  for (const accounts of [
    [{ id: "one", name: "Example", mode: "box", digits: 6 }],
    [
      { id: "one", name: "One", mode: "auto", digits: 6 },
      { id: "two", name: "Two", mode: "auto", digits: 6 },
    ],
  ]) {
    const p = page('<input id="otp" autocomplete="one-time-code">', accounts);
    await pause();
    assert.equal(p.w.document.querySelector("input").value, "");
    const result = await p.send({ type: "keymint.fillFocused", id: "one" });
    assert.equal(result.ok, true);
    assert.equal(p.w.document.querySelector("input").value, "012345");
    p.dom.window.close();
  }
});
test("dynamic fields are detected and hidden fields ignored", async () => {
  const p = page('<input hidden autocomplete="one-time-code">');
  await pause();
  const input = p.w.document.createElement("input");
  input.autocomplete = "one-time-code";
  p.w.document.body.append(input);
  await new Promise((r) => setTimeout(r, 320));
  assert.equal(input.value, "012345");
  assert.equal(p.w.document.querySelector("[hidden]").value, "");
  p.dom.window.close();
});
