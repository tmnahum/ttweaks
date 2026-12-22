const assert = require("node:assert/strict");

module.exports = async function testDarkSurfaces(page, toggle) {
  await page.evaluate(() => {
    const host = document.createElement("section");
    host.id = "component";
    host.attachShadow({ mode: "open" }).innerHTML = '<div style="background:white;color:black">Shadow</div>';
    document.body.prepend(host);
    document.body.insertAdjacentHTML("afterbegin", `
      <style>
        .control { background:white; padding:12px; }
        .control span { color:black }
        .control:hover span { background:white; color:blue }
        .control:focus span { background:#eee }
        .control:active span { background:#ccc }
      </style>
      <button class="control"><span>Child</span> Outside label</button>
      <div id="gradient" style="background:linear-gradient(white,#eee)">Text</div>
      <div id="photo" style="background-image:url('/image.png')">More text</div>
      <iframe id="embed" src="https://widget.test/"></iframe>`);
  });
  const color = (node, value) => node.evaluate(async (el, expected) => {
    for (let i = 0; i < 30; i++) {
      if (getComputedStyle(el).backgroundColor === expected) return;
      await new Promise(requestAnimationFrame);
    }
    throw Error(el.outerHTML + " got " + getComputedStyle(el).backgroundColor + ", expected " + expected);
  }, value);
  const dark = "rgb(24, 26, 27)";
  const child = page.locator(".control span");
  const button = page.locator(".control");
  await button.hover({ position: { x: 4, y: 5 } });
  await color(child, dark);
  await page.mouse.down();
  await color(child, "rgb(47, 51, 55)");
  await page.mouse.up();
  await color(child, "rgb(34, 37, 39)");
  await page.mouse.move(0, 0);
  await page.keyboard.press("Tab");
  await color(child, "rgba(0, 0, 0, 0)");
  await page.keyboard.press("Shift+Tab");
  await color(child, "rgb(34, 37, 39)");
  await page.keyboard.down("Space");
  await color(child, "rgb(47, 51, 55)");
  await page.keyboard.up("Space");
  await color(child, "rgb(34, 37, 39)");

  for (const selector of ["#gradient", "#photo"]) {
    assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundBlendMode), "multiply");
  }
  const component = page.locator("#component div");
  await color(component, dark);
  await component.evaluate(el => el.style.background = "#eee");
  await color(component, "rgb(34, 37, 39)");
  const embed = page.frameLocator("#embed");
  await color(embed.locator("html"), dark);
  await color(embed.frameLocator("iframe").locator("html"), dark);

  // Generate more distinct colors than the cache's spare capacity, then
  // replace them. Rules for live components must survive compaction.
  const count = await page.evaluate(async () => {
    const list = document.createElement("section");
    for (let i = 0; i < 700; i++) {
      const item = document.createElement("span");
      item.style.color = "rgb(" + i % 25 * 5 + "," + Math.floor(i / 25) * 5 + ",200)";
      list.append(item);
    }
    document.body.append(list);
    await new Promise(requestAnimationFrame);
    const sheet = document.adoptedStyleSheets.at(-1);
    const first = sheet.cssRules.length;
    list.remove();
    document.body.append(list);
    for (const node of list.children) node.style.color = node.style.color.replace("200)", "100)");
    await new Promise(requestAnimationFrame);
    list.remove();
    return [first, sheet.cssRules.length];
  });
  assert(count[0] > 512 && count[1] < 900, count.join(", "));
  await color(component, "rgb(34, 37, 39)");
  await toggle.uncheck();
  await color(component, "rgb(238, 238, 238)");
  await color(embed.locator("html"), "rgba(0, 0, 0, 0)");
  await color(embed.frameLocator("iframe").locator("html"), "rgba(0, 0, 0, 0)");
  assert.equal(await page.locator("#gradient").evaluate(el => getComputedStyle(el).backgroundBlendMode), "normal");
  await toggle.check();
  await color(component, "rgb(34, 37, 39)");
  await color(embed.locator("html"), dark);
};
