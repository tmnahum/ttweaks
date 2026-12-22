const assert = require("node:assert/strict");

// Called by website.cjs with dark mode on. Model a post list with a pure CSS
// hover highlight and preview cards that bring their own temporary styles.
module.exports = async function testDarkHover(page) {
  await page.evaluate(() => {
    document.body.insertAdjacentHTML("afterbegin", `
      <style>
        .posts { background: white; }
        .post { padding: 10px; }
        .post:hover { background: #fafafa; }
        .animated { background: white; transition: background-color 100ms, opacity 200ms; }
        .animated:hover { background: #eee; }
      </style>
      <div class="posts">
        <div class="post"><a href="#">First post</a></div>
        <div class="post animated"><a href="#">Second post</a></div>
      </div>
      <div id="outside">Outside the list</div>`);
  });
  const post = page.locator(".post").first();
  const animated = page.locator(".animated");
  const background = node => node.evaluate(el => getComputedStyle(el).backgroundColor);
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await settle();

  await page.evaluate(() => {
    window.unrelatedWrites = 0;
    const observer = new MutationObserver(records => window.unrelatedWrites += records.length);
    observer.observe(document.querySelector(".panel"), {
      attributeFilter: ["data-ttweaks-tone"], subtree: true
    });
  });

  // Neither CSS rule changes the DOM, and the hover color belongs to an
  // ancestor of the link under the cursor.
  await post.locator("a").hover();
  assert.equal(await background(post), "rgb(34, 37, 39)");
  await animated.locator("a").hover();
  assert.equal(await background(post), "rgba(0, 0, 0, 0)");
  await animated.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  assert.equal(await background(animated), "rgb(34, 37, 39)");
  await page.locator("#outside").hover();
  await animated.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  assert.equal(await background(animated), "rgb(24, 26, 27)");

  // Mount during a frame and sample before a second frame can recolor it.
  const initial = await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => {
    const style = document.createElement("style");
    style.id = "preview-style";
    style.textContent = "@media screen { .preview { background: white; color: black; } }";
    const card = document.createElement("div");
    card.className = "preview";
    card.textContent = "Post preview";
    requestAnimationFrame(() => resolve(getComputedStyle(card).backgroundColor));
    document.head.append(style);
    document.body.append(card);
  })));
  assert.equal(initial, "rgb(24, 26, 27)");
  await page.evaluate(() => {
    document.querySelector("#preview-style").textContent = ".preview { background: #eee }";
  });
  await settle();
  assert.equal(await background(page.locator(".preview")), "rgb(34, 37, 39)");
  await page.evaluate(() => document.querySelector("#preview-style").remove());
  await settle();
  assert.equal(await background(page.locator(".preview")), "rgba(0, 0, 0, 0)");
  assert.equal(await page.evaluate(() => window.unrelatedWrites), 0);
};
