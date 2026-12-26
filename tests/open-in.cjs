// Run the same URL transforms as the editor, toolbar and content scripts.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const scripts = ["shared/map-links.js", "shared/open-in.js"].map(file => readFileSync(file, "utf8"));
const openIn = runInNewContext(scripts.join("\n") + "\nopenIn", { URL, URLSearchParams });
const preset = name => openIn.presets.find(rule => rule.name === name);
const target = (rule, source) => openIn.destination(rule, new URL(source))?.href ?? null;

const source = "https://blog.example.com/a%20story%25s?x=1&y=2#section";
assert.equal(target(preset("Google discussions"), source),
  "https://www.google.com/search?q=%22" + encodeURIComponent(source) + "%22");
for (const rule of openIn.presets.filter(rule => rule.engine)) {
  const search = new URL(target(rule, source));
  assert.equal(search.searchParams.get("q"), '"' + source + '"');
  assert.equal(search.searchParams.size, 1);
  assert.equal(search.hash, "");
}
assert.equal(target(preset("Google Translate"), source),
  "https://translate.google.com/translate?sl=auto&tl=en&u=" + encodeURIComponent(source));
assert.equal(target(preset("Yandex Translate"), source),
  "https://translate.yandex.com/translate?lang=en&url=" + encodeURIComponent(source));
assert.equal(target(preset("Kagi Translate"), source), "https://translate.kagi.com/" + source);
assert.equal(target(preset("Wayback Machine"), source), "https://web.archive.org/web/*/" + source);
assert.equal(target(preset("Old Reddit"), "https://old.reddit.com/post"), null);
assert.equal(target(preset("Old Reddit"), "https://notreddit.com/post"), null);
assert.equal(target(preset("Wayback Machine"), "https://user:secret@example.com/"), null);
assert.equal(target(preset("Wayback Machine"), "file:///test"), null);

const shorts = preset("YouTube player");
assert.equal(target(shorts, "https://m.youtube.com/shorts/a_B-C12/?t=9&v=wrong&list=one&list=two#comments"),
  "https://www.youtube.com/watch?v=a_B-C12&t=9&list=one&list=two#comments");
assert.equal(target(shorts, "https://www.youtube.com/shorts/abc"), "https://www.youtube.com/watch?v=abc");
for (const path of ["/watch?v=abc", "/shorts", "/shorts/", "/shorts/abc/extra", "/shorts/%zz", "/channel/shorts/abc"]) {
  assert.equal(target(shorts, "https://www.youtube.com" + path), null, path);
}
assert.equal(target(shorts, "https://youtube.com.evil.test/shorts/abc"), null);
assert.equal(target({ ...shorts, enabled: false }, shorts.example), null);
assert.equal(target({ ...shorts, template: "https://www.youtube.com/shorts/{id}?again=1" }, shorts.example), null);

const custom = {
  domains: ["example.com"], pattern: "/people/{name}/posts/{id}/*?view=full&sort={order}",
  template: "https://reader.test/{name}/{id}?order={order}&host=%h", carry: true
};
const article = "https://blog.example.com/people/Jos%C3%A9%20%26%20A/posts/a%2Fb/more?sort=a%26b%3Dc&view=full&host=bad&x=2#ok";
assert.equal(target(custom, article), "https://reader.test/Jos%C3%A9%20%26%20A/a%2Fb?order=a%26b%3Dc&host=blog.example.com&x=2#ok");
assert.equal(target(custom, article.replace("full", "summary")), null);
assert.equal(target(custom, article.replace("sort=", "other=")), null);
assert.equal(target({ ...custom, template: "https://reader.test/{missing}" }, article), null);
assert.equal(target({ ...custom, template: "https://{name}.test/{id}" }, article), null);
const query = { domains: [], pattern: "?v={id}", template: "https://short.test/{id}" };
assert.equal(target(query, "https://example.com/watch?list=a&v=a%2Fb%3F%23"), "https://short.test/a%2Fb%3F%23");
assert.equal(target(query, "https://example.com/watch?v="), null);
assert.equal(target({ ...query, pattern: "/{id}?v={id}" }, "https://example.com/xyz?v=abc"), null);
assert.equal(target({ ...query, pattern: "/{id}?v={id}" }, "https://example.com/abc?v=abc"), "https://short.test/abc");
assert.equal(target({ ...query, pattern: "/news%20feed/*?v={id}" }, "https://example.com/news%20feed?v=abc"),
  "https://short.test/abc");
for (const invalid of ["relative", "https://site.test", "/x?&", "/x?y={a}&y={b}", "/x#hash", "/{bad name}",
  "/x/{missing", "/x/{9}", "/x/*/y", "/x??", "/%zz"]) {
  assert.equal(openIn.parsePattern(invalid), null, invalid);
}
console.log("Template compatibility, URL captures, exclusions and parameter handling passed");

const apple = preset("Apple Maps");
const google = preset("Google Maps");
const maps = "https://www.google.com/maps";
const amaps = "https://maps.apple.com";
const pin = maps + "/place/Caf%C3%A9+%26+Tea/@40.1,-73.2,15z/data=!4m5!3m4!8m2!3d40.3!4d-73.4?entry=ttu";
assert.equal(target(apple, pin), amaps + "/place?coordinate=40.3%2C-73.4&name=Caf%C3%A9+%26+Tea");
assert.equal(target(apple, maps + "/search/coffee/@40.7,-73.9,13z"),
  amaps + "/search?query=coffee&center=40.7%2C-73.9");
assert.equal(target(apple, maps + "/search/?api=1&query=New+York%2C+NY"), amaps + "/search?query=New+York%2C+NY");
assert.equal(target(apple, "https://maps.google.com/?q=loc:51.5,-0.12"), amaps + "/place?coordinate=51.5%2C-0.12");
assert.equal(target(apple, maps + "/@40,-74,11z"), amaps + "/frame?center=40%2C-74");
assert.equal(target(apple, maps + "/dir//Portland/@44,-122,5z/data=!3e2"),
  amaps + "/directions?destination=Portland&mode=walking");
assert.equal(target(apple, maps + "/dir/San+Francisco/Oakland/Berkeley/"),
  amaps + "/directions?source=San+Francisco&destination=Berkeley&waypoint=Oakland");
const route = maps + "/dir/?api=1&origin=Paris&destination=Lyon&waypoints=A%7CB&travelmode=bicycling";
const converted = amaps + "/directions?source=Paris&destination=Lyon&waypoint=A&waypoint=B&mode=cycling";
assert.equal(target(apple, route), converted);
assert.equal(target(google, converted), route);
assert.equal(target(google, amaps + "/?saddr=Home&daddr=Work&dirflg=r"), maps + "/dir/?api=1&origin=Home&destination=Work&travelmode=transit");
assert.equal(target(google, amaps + "/?q=Central+Park"), maps + "/search/?api=1&query=Central+Park");
assert.equal(target(google, amaps + "/place?address=1+Main+St"), maps + "/search/?api=1&query=1+Main+St");
assert.equal(target(google, target(apple, pin)), maps + "/search/?api=1&query=40.3%2C-73.4");
assert.equal(target(google, amaps + "/frame?center=40,-74"), maps + "/@?api=1&map_action=map&center=40%2C-74");
assert.equal(target({ ...apple, domains: ["google.co.uk"] }, "https://www.google.co.uk/maps?q=London"), amaps + "/search?query=London");
for (const unrelated of ["https://www.google.com/search?q=coffee", "https://mail.google.com/maps?q=coffee",
  "https://google.com.evil.test/maps?q=foo", maps + "/place/%zz", maps + "?cid=12345", maps + "?q=place_id:abc",
  maps + "/@91,181,15z"]) {
  assert.equal(target(apple, unrelated), null, unrelated);
}
assert.equal(target(google, amaps + "/place?place-id=I123456"), null);
assert.equal(target({ ...apple, domains: [] }, "https://example.com/maps?q=hello"), null);
console.log("Google and Apple Maps searches, pins, centers, directions, waypoints and unsupported URLs passed");

const genius = preset("Genius");
assert.equal(openIn.defaults.rules[1].name, "Genius");
const track = { artist: "A & B", title: "One / Two", music: true };
for (const source of openIn.services) {
  const page = new URL(source.example);
  assert.equal(openIn.destination(genius, page, track)?.href, "https://genius.com/search?q=A%20%26%20B%20One%20%2F%20Two");
  for (const service of openIn.services) {
    const result = openIn.destination(preset(service.name), page, track);
    if (service === source) assert.equal(result, null);
    else assert.equal(result?.hostname, service.host);
  }
}
assert.equal(openIn.destination(genius, new URL("https://www.youtube.com/watch?v=abc"), { title: "Talk" }), null);
assert.equal(openIn.destination(genius, new URL("https://open.spotify.com/playlist/abc"), track), null);
assert.equal(openIn.destination({ ...genius, domains: ["youtube.com"] },
  new URL("https://music.youtube.com/watch?v=abc"), track), null);
assert.equal(target(preset("Redlib"), "https://www.reddit.com/r/test/?sort=new"), "https://redlib.catsarch.com/r/test/?sort=new");
assert.equal(target(preset("Invidious"), "https://youtu.be/abc?t=1"), "https://inv.nadeko.net/watch?t=1&v=abc");
assert.equal(target(preset("Wappalyzer"), source),
  "https://workspace.wappalyzer.com/lookup?website=blog.example.com");
assert.equal(target(preset("VirusTotal"), source), "https://www.virustotal.com/gui/search/" + encodeURIComponent(source));
for (const path of ["home/post/p-123", "inbox/post/123"]) {
  assert.equal(target(preset("Substack publication"), "https://substack.com/" + path),
    "https://substack.com/api/v1/posts/by-id/123");
}
assert.equal(target(preset("Substack publication"), "https://example.substack.com/p/story"), null);
console.log("Music sources, destinations, frontend instances, VirusTotal and Substack passed");
