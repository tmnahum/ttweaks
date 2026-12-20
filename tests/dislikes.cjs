const assert = require("node:assert/strict");

// Run with the unpacked extension in tests/youtube.cjs. No live API calls.
module.exports = async function testDislikes(page, settings, navigate) {
  const toggle = settings.getByRole("switch", { name: "Return YouTube Dislike" });
  const count = page.locator("#ttweaks-dislikes");
  const bar = page.locator(".tt-ryd-bar");
  const detached = { state: "detached" };
  const buttons = `<segmented-like-dislike-button-view-model style="display:inline-flex">
    <like-button-view-model><button aria-pressed="false">100</button></like-button-view-model>
    <dislike-button-view-model><button aria-label="Dislike this video" aria-describedby="help"
      aria-pressed="false" onclick="this.setAttribute('aria-pressed', this.getAttribute('aria-pressed') !== 'true')">
      <i>Icon</i></button></dislike-button-view-model>
  </segmented-like-dislike-button-view-model>`;
  const first = "abc-_123456";
  const next = "ZYX98765432";
  const slow = "slow1234567";
  const api = "https://returnyoutubedislikeapi.com/votes?videoId=";
  const requests = [];
  let pending;
  await page.route("https://returnyoutubedislikeapi.com/**", async route => {
    const req = route.request();
    requests.push(req.url());
    assert.equal(req.method(), "GET");
    assert.equal(await req.headerValue("referer"), null);
    assert.equal(await req.headerValue("cookie"), null);
    const id = new URL(req.url()).searchParams.get("videoId");
    if (id === slow) await new Promise(resolve => { pending = resolve; });
    const json = id === next ? { id, dislikes: 0, likes: 0 }
      : id === "invalid1234" ? { id, dislikes: -1 }
      : { id, dislikes: 25, likes: 100 };
    await route.fulfill({
      status: id === "limited1234" ? 429 : 200, json,
      headers: { "Access-Control-Allow-Origin": "*", "Retry-After": "60" }
    });
  });
  await page.route("https://www.youtube.com/watch?*", route => route.fulfill({
    contentType: "text/html",
    body: `<ytd-watch-flexy>
      <ytd-watch-metadata hidden>${buttons}</ytd-watch-metadata>
      <ytd-watch-metadata video-id="${first}">${buttons}</ytd-watch-metadata>
      <ytd-comments>${buttons}</ytd-comments>
      <span id="help">Original description</span><div id="related">Videos</div>
    </ytd-watch-flexy>`
  }));

  await page.goto("https://www.youtube.com/watch?v=" + first + "&list=private&t=30");
  const metadata = page.locator("ytd-watch-metadata[video-id]");
  const button = metadata.getByRole("button", { name: "Dislike this video" });
  const sidebar = settings.getByRole("switch", { name: "Collapse related videos" });
  await sidebar.check();
  await settings.getByLabel("Mode").selectOption("toggle");
  await page.locator(".ytrc-toggle").waitFor();
  assert(!await toggle.isChecked());
  assert.deepEqual(requests, []);
  assert.equal(await count.count(), 0);
  await toggle.check();
  await button.locator("#ttweaks-dislikes").waitFor();
  assert.equal(await count.innerText(), "25");
  assert.equal(await bar.evaluate(el => el.style.getPropertyValue("--tt-liked")), "80%");
  assert.equal(await button.getAttribute("aria-describedby"), "help ttweaks-dislikes");
  await settings.reload();
  await settings.getByText("YouTube", { exact: true }).click();
  await settings.getByRole("switch", { name: "Return YouTube Dislike", checked: true }).waitFor();
  await settings.getByRole("switch", { name: "Collapse related videos", checked: true }).waitFor();

  await count.click();
  await count.getByText("26", { exact: true }).waitFor();
  await button.click();
  await count.getByText("25", { exact: true }).waitFor();
  await metadata.evaluate(el => {
    el.innerHTML = `<ytd-segmented-like-dislike-button-renderer style="display:inline-flex">
      <div id="segmented-like-button"><button>100</button></div>
      <div id="segmented-dislike-button"><button aria-label="Dislike this video" aria-describedby="help">
        <i>Icon</i><yt-formatted-string>Dislike</yt-formatted-string>
      </button></div>
    </ytd-segmented-like-dislike-button-renderer>`;
  });
  await page.locator("#segmented-dislike-button #ttweaks-dislikes").waitFor();
  assert(!await button.locator("yt-formatted-string").isVisible());
  await count.evaluate(el => el.remove());
  await count.waitFor();
  assert.equal(await count.count(), 1);
  assert.equal(await bar.count(), 1);
  assert.deepEqual(requests, [api + first]);

  await toggle.uncheck();
  await count.waitFor(detached);
  assert.equal(await bar.count(), 0);
  assert.equal(await button.getAttribute("aria-describedby"), "help");
  assert(await button.locator("yt-formatted-string").isVisible());
  assert(await page.locator(".ytrc-toggle").isVisible());
  await toggle.check();
  await count.waitFor();

  async function changeVideo(id) {
    await navigate("/watch?v=" + id);
    await count.waitFor(detached);
    await metadata.evaluate((el, id) => el.setAttribute("video-id", id), id);
  }
  const requested = id => page.waitForRequest(req => req.url() === api + id);
  const aborted = () => page.waitForEvent("requestfailed", req => req.url() === api + slow);
  await Promise.all([requested(slow), changeVideo(slow)]);
  await Promise.all([aborted(), changeVideo(next)]);
  await count.waitFor();
  pending();
  assert.equal(await count.innerText(), "0");
  assert.equal(await bar.count(), 0);
  await navigate("/");
  await count.waitFor(detached);
  await Promise.all([requested(slow), changeVideo(slow)]);
  await Promise.all([aborted(), toggle.uncheck()]);
  pending();
  await navigate("/watch?v=" + slow);
  assert.equal(await count.count(), 0);
  await navigate("/");

  await page.locator("body").evaluate(body => {
    body.innerHTML = `<ytd-shorts>
      <ytd-reel-video-renderer><dislike-button-view-model><button>Inactive</button></dislike-button-view-model></ytd-reel-video-renderer>
      <ytd-reel-video-renderer is-active>
        <like-button-view-model><button>Like</button></like-button-view-model>
        <dislike-button-view-model><label><button>Icon</button>
          <span class="ytSpecButtonShapeWithLabelLabel">Dislike</span>
        </label></dislike-button-view-model>
      </ytd-reel-video-renderer>
    </ytd-shorts>`;
  });
  await toggle.check();
  await navigate("/shorts/" + first + "?feature=share");
  await page.locator("[is-active] label #ttweaks-dislikes").waitFor();
  assert(!await page.getByText("Dislike", { exact: true }).isVisible());
  const before = requests.length;
  await page.locator("[is-active] dislike-button-view-model").evaluate(el => el.remove());
  await page.locator("[is-active] like-button-view-model + #ttweaks-dislikes").waitFor();
  await page.locator("ytd-shorts").evaluate(el => {
    el.innerHTML = `<ytd-reel-video-renderer-cow><reel-action-bar-view-model>
      <like-button-view-model><button>Like</button></like-button-view-model>
    </reel-action-bar-view-model></ytd-reel-video-renderer-cow>`;
  });
  await page.locator("reel-action-bar-view-model > #ttweaks-dislikes").waitFor();
  assert.equal(await count.evaluate(el => getComputedStyle(el, "::after").content), '"Dislikes"');
  for (const [dark, expected] of [[false, "rgb(15, 15, 15)"], [true, "rgb(241, 241, 241)"]]) {
    await page.evaluate(dark => document.documentElement.toggleAttribute("dark", dark), dark);
    assert.equal(await count.evaluate(el => getComputedStyle(el).color), expected);
  }
  assert.equal(requests.length, before);
  await navigate("/shorts/invalid");
  assert.equal(await count.count(), 0);
  assert.equal(requests.length, before);
  for (const id of ["invalid1234", "limited1234"]) {
    await Promise.all([page.waitForResponse(res => res.url() === api + id), navigate("/shorts/" + id)]);
    await navigate("/shorts/" + id);
    assert.equal(await count.count(), 0);
  }
  await navigate("/shorts/" + next);
  assert.equal(requests.length, before + 2);
  console.log("YouTube dislike tests passed");
};
