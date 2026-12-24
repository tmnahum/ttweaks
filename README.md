# ttweaks

A collection of small website tweaks for Chrome and Firefox. Click the toolbar
icon or open the extension’s options page to manage tweaks by site. All tweaks
start off. **Enable all** sets Dark mode and Hide tab counts to **Per website**
and turns on the other tweaks. **Disable all** turns everything off.
Both buttons preserve your website choices and Open in buttons. Changes
are saved locally in the browser profile. Automatic redirects take effect
on the next page load. Other settings apply to open tabs immediately.
Reload existing site tabs once after installing or reloading the extension.

## Install

- **Firefox desktop 140 or later** — download [ttweaks-firefox.zip](ttweaks-firefox.zip)
  and leave it zipped. Open `about:debugging#/runtime/this-firefox`, click
  **Load Temporary Add-on…** and select the ZIP. This unsigned build lasts until
  Firefox restarts. For permanent installation, Firefox requires a
  [Mozilla-signed add-on](https://extensionworkshop.com/documentation/publish/self-distribution/).
- **Chrome and Chromium browsers** — extract [ttweaks.zip](ttweaks.zip) to a
  folder you’ll keep. Enable Developer mode on the Extensions page, choose
  **Load unpacked** and select that folder. Browsers that support direct CRX
  installation can also use [ttweaks.crx](ttweaks.crx).

Allow access to the sites you want to tweak. To use private windows, grant
private browsing access in your browser’s extension manager. For local videos
in Firefox 153 or later, open `about:addons`, choose ttweaks, then enable
**Access local files on your computer** under **Permissions and data**.
Chromium browsers have a separate file access switch as well.

## Included tweaks

### Per website

Dark mode and Hide tab counts each have three settings under **All sites**.
Choose **Off** or **All** to turn a feature off or on everywhere. Choose
**Per website** to use your saved choices again.

Selecting **Per website** opens **This website** at the top of the panel.
Open the toolbar popup on an HTTP or HTTPS page to switch the feature on or
off for the hostname shown. The standalone options page has no current website.
Choices apply across tabs and visits, with separate settings for subdomains.
The extension stores your selected hostnames locally.

- **Dark mode** recolors light surfaces, text and borders as the page changes.
  It includes open shadow roots and supported embedded pages, which follow
  the top-level site's setting. It shades background images and gradients
  behind text while leaving images, videos, canvases and SVG graphics alone.
  Closed shadow roots and some custom controls can still have contrast issues.
  The scripting and HTTP/HTTPS host permissions let the browser apply a dark
  background on enabled sites while the extension reads settings.
- **Hide tab counts** removes a leading count such as `(12)` from a tab title
  as the site updates it. Counts elsewhere in the title stay visible. Turning
  it off restores the latest title supplied by the site.

### Buttons in This website

Under **All sites**, turn on either tool to add its buttons to the top of
the toolbar popup. Both tools start off and work on HTTP and HTTPS pages.

**Behind the Overlay** adds **Remove overlay**. Click it once to dismiss
a blocking popup and restore scrolling and clicks. It handles dialogs,
backdrops and Reddit's sign-up and app prompts, including mobile scroll
locks. On Reddit it also checks briefly for prompts that reappear.
It only runs when clicked. Reload the page to undo a removal. It can only
reveal content already loaded on the page.

**Open in** starts with a **Wayback Machine** button. Choose **Manage
buttons** to add, edit, reorder, turn off or delete buttons. The presets
include Wayback Machine, archive.ph, Old Reddit, shitter.privacy2026.st
for X and Twitter, Google Translate and github.dev. A manual button opens
the destination in a new tab.

For a custom button, enter a name and an HTTP or HTTPS URL template. The
editor previews the destination using a sample address. Use one or more
placeholders after the destination host.

| Placeholder | Value | Example template |
| --- | --- | --- |
| `%s` | Full page URL | `https://web.archive.org/web/*/%s` |
| `%u` | URL encoded for a query parameter | `https://reader.example/?url=%u` |
| `%p` | Path starting with `/`, including query and fragment | `https://old.reddit.com%p` |
| `%h` | Hostname | `https://lookup.example/?host=%h` |

Leave **Show on domains** blank for all websites, or list domains separated
by commas. Each domain includes its subdomains. Buttons skip their own
destination host and pages with usernames or passwords in the URL.

**Redirect automatically** requires at least one source domain. For example,
choose Old Reddit, check the box and save to open Reddit links on
`old.reddit.com` in the same tab. The first matching automatic rule wins on
each new top-level page load. Redirects skip embedded frames and avoid
immediate loops. Turning off Open in pauses all buttons and redirects.

Only choose destinations you trust. The URL sent to the destination can
contain private query parameters or fragments. Firefox asks for optional
browsing activity access when you save an automatic redirect. Revoking
that permission turns redirects back into manual buttons and disables
Return YouTube Dislike.

### Other tweaks

**YouTube · Collapse related videos** controls recommendations on watch pages.
Choose Start collapsed (the default) or Start expanded for each new video.

- **Toggle** adds a button to show or hide the whole sidebar.
- **Pill** adds None before YouTube’s filters to hide recommendations. Choose
  a native filter to show them. If no filters are available, choose Related.
- **Both** (default) applies the starting state to both controls. Starting collapsed
  closes the sidebar and selects None. Starting expanded opens the sidebar
  with recommendations visible. Reopening preserves your filter selection.

Closing the sidebar or choosing None also hides the recommendation grid
when playback ends.

The notification bell collapses with the sidebar by default. Choosing None
hides the notification badge. While either is hidden, YouTube's tab count
is hidden too, even when **Hide tab counts** is off.

**All sites · Video Speed Controller** adds a draggable speed indicator to
HTML5 video and audio players. When enabled, the controller starts hidden.
Press **W** to show or hide it. Hover for seek and speed buttons or double-click
to reset. On supported browsers, click the first button to toggle
Picture-in-Picture. Entering it clears the video’s opt-out flag. Browser and
page permissions still apply. If your Firefox version lacks the web API for
this button, use Firefox’s built-in Picture-in-Picture control on the video.
Turning the tweak off removes the controls and shortcuts from open tabs.

Press **G** or click **▶▶** beside Picture-in-Picture to catch up on a
playing livestream. The controller estimates when the next chunk will arrive
from recent deliveries. It runs at 4× and restores your speed in time to
leave about 100 ms of playable video before that delivery. It allows more
room when arrivals are irregular. The broadcaster and network add their
own delay.

If a chunk is overdue, the controller waits for fresh data before speeding
up. If a late chunk interrupts catch-up with over a second still buffered,
the controller can retry once within half a second. Unexpected network
gaps can still cause buffering. On YouTube, the controller uses the Live
button when available. On recordings, **G** skips to the end and **▶▶**
is disabled by default.

Open **Controller settings** in its own tab to edit keyboard and wheel
shortcuts, audio support, remembered speed, controller visibility and exclusive
shortcuts. **Advanced** includes site rules, appearance, custom CSS and log
level. Use the menu beside **Save** to import or export JSON, or restore
the bundled profile. These actions only affect the controller.

Playback speed and visibility each default to **Per site**. Switch either
to **Global** to share one choice across sites. Switching back restores
your per-site choices.

- **Remember playback speed** starts new pages at your last chosen speed.
  A speed in a matching site rule takes priority. Turn remembering off to
  leave the starting speed to the player when no rule sets it.
- **Start hidden** applies until you use the Show/hide shortcut. Uncheck
  it to start visible on new sites. While hidden, the indicator briefly shows
  the speed after you change it or edit controller settings. Press **W** during
  that feedback to keep the controller visible.

**Content awareness** has two options, both on by default.

- **Separate speeds on YouTube** works with **Remember playback speed**
  set to **Per site**. Regular videos keep your existing YouTube speed.
  Shorts, music videos and livestreams each start at 1× until you choose
  a speed for that type. Hover over the speed to see which type is active.
  Site rules still take priority. Turn this option off to share the regular
  speed across YouTube. **Global** still shares one speed across sites.
- **Use ▶▶ only on livestreams** applies to all sites. The controller
  recognizes streams with an indefinite duration and checks YouTube,
  Video.js and Vidstack players for live playback with a fixed duration. Some
  sites give streams a fixed duration without exposing a live indicator.
  Turn this option off to let **▶▶** seek to the end when no stream is detected.

YouTube detection uses the current page and player metadata locally, without
another network request. Live playback takes priority over Shorts, and Shorts
take priority over music. Replays count as recordings. Music detection uses
YouTube’s music labels and Music category, so it can include other videos
in that category and miss videos without those labels.

Per-site choices use the player origin’s `localStorage`. The site can read,
change or clear them. Embedded players may have separate storage. If storage
is blocked, choices last for the current page. The controller keeps no
list of sites you visit. In private browsing, both per-site and global playback
choices are separate from normal browsing and expire when the last private
window closes.
Exports omit per-site and private choices. Reset to defaults makes the
controller ignore old per-site choices. Clearing site data removes them.

All 14 built-in shortcuts stay in the list. A reset arrow appears only on changed
rows and restores the original key and value. **×** clears the key and keeps
the value. Choose **Save** to apply the changes. Extra shortcuts added with
**Add New** can be removed.

| Keys | Default behavior |
| --- | --- |
| A / D | Slow down / speed up by 0.1× |
| Z / X | Go back / forward 10 seconds |
| G | Catch up live or skip to the end of a recording |
| E / S | Toggle normal speed (1×) / preferred speed (1.8×) |
| W | Show or hide the controller and remember the choice |
| Q / R | Set a marker / jump to the marker |
| Comma / period | Previous / next video frame |
| Backslash or backquote | Pause or resume |

Frame stepping pauses playback. On YouTube and its embeds, pause first and
use the [native shortcuts](https://support.google.com/youtube/answer/7631406).
The controller leaves those keys alone even when exclusive shortcuts are on.
On other sites, it checks for a handled key or a player seek before stepping.
The original profile’s 0.01-second comma and period bindings convert to frame
actions on import. Other rewind and advance actions keep their seconds.

Forward steps seek only ahead, using decoded frame times or timing measured
during playback. If the browser hides frame timing, the controller may need
several small seeks to find the next frame. It can compare frames locally
and never saves or sends frame images. If Firefox blocks access to both
pixels and timing on a cross-origin video, steps use a 30 fps estimate until
playback supplies a frame rate. Exact steps can be limited by abrupt frame
rate changes, identical frames, protected media, or unseekable streams.

The controller runs on HTTP and HTTPS pages and in embedded players. Allow
access to sites in the extension manager and grant file access separately
to control local videos. The bundled profile enables Imgur and disables
Google Meet and Microsoft Teams. Settings stay in this browser profile.

**YouTube · Return YouTube Dislike** shows estimated dislike counts on watch
pages and Shorts. On watch pages, a bar under the buttons shows the share of
likes and dislikes. Hover over the count for the full numbers.

This switch is off by default. When enabled, ttweaks sends the current video
ID to [Return YouTube Dislike](https://returnyoutubedislike.com/) to look up
the totals. It sends no cookies, page referrer or votes to that service.
YouTube still handles votes. If a lookup fails, the original controls stay
in place.

Firefox asks for optional browsing activity permission when you turn on
dislikes or use **Enable all**. Declining keeps dislike counts off and lets
the other tweaks run. Revoking that permission in Firefox also turns off
the lookup.

## Build and develop

Run `./package.sh` with the `zip` command installed. It builds both ZIPs and
an independent, unpacked Firefox extension in `build/firefox/`. For Firefox
development, select `build/firefox/manifest.json` in **Load Temporary Add-on…**.
For Chromium, load the repository root unpacked.

The root manifest uses a Chromium service worker. The Firefox manifest and
Firefox-specific background code live in `firefox/`. Each package contains
its own copy of `shared/`, `settings/` and `tweaks/`. Edit these sources and
rerun `./package.sh` before reloading Firefox. The build replaces
`build/firefox/` each time. Run `web-ext lint --warnings-as-errors --source-dir
build/firefox` to validate the Firefox package before signing.

## Controller source and tests

The player engine and site handlers come from Ilya Grigorik’s
[Video Speed Controller](https://github.com/igrigorik/videospeed/tree/f829a1a9e2ab403cd14d7e02e4a75cada3f4e843)
under the [MIT License](tweaks/videospeed/vendor/LICENSE). The unminified
modules are checked in. Run `./tools/vendor-videospeed.sh` to reproduce them
from the pinned source archive with curl, Node.js and npm. No network access
or build step is required to install either downloaded ZIP.

Run `node tests/live.cjs` to replay delivery timing and jitter without a browser.
With `playwright-core` available to Node.js and `CHROME_PATH` set to a
Chromium binary that supports unpacked extensions, run `node tests/website.cjs`,
`node tests/actions.cjs`, `node tests/youtube.cjs` and `node tests/videospeed.cjs`.
The actions suite covers Reddit-style dialogs, mobile swipes, custom buttons
and redirect loops. The last test uses
FFmpeg with libvpx to create temporary fixed-rate and variable-rate videos. Set `FFMPEG` if the executable
is outside your PATH. The tests use local fixtures and temporary profiles.
The controller test enables incognito access only in its temporary profile
to check isolation and cleanup across private windows. Both browser suites
run `tests/content.cjs` to check YouTube speed memory across video types
and in-page navigation.

After packaging, run `node tests/firefox.cjs` with Node.js 22 or newer,
FFmpeg, Firefox and geckodriver available. Set `FIREFOX_PATH` and
`GECKODRIVER` to select specific binaries. The suite installs the Firefox ZIP
in a disposable profile and exercises native permissions, playback and private
windows. It uses local fixtures for YouTube, Netflix and the dislike API.

Run `node tests/downloads.cjs` with Python 3, `unzip`, `playwright-core` and
its Firefox and Chromium browser binaries to check both download pages,
browser recommendations and archive contents. It also accepts `CHROME_PATH`.

## Add a tweak

1. Add an entry to `shared/catalog.js` with a stable ID, site, title,
   description and enabled default. The panel automatically groups by site.
   An optional `url` adds a Learn more link.
   Optional settings take a label and a default. Boolean defaults create
   checkboxes, strings create text fields, and a choices map creates a dropdown.
   Reserve the name `enabled` for the main switch. Set `perSite: true` to
   use the three-way selector and a switch for the current website.
   **Enable all** selects **Per website** for these tweaks. Set `page` to a path
   relative to `settings/` and `pageLabel` to the link text for a dedicated
   settings page.
2. Create a script under `tweaks/<site>/`. For example, a tweak with a
   boolean `compact` setting could use the following lifecycle.

   ```js
   ttweaks.register("example.spacing", ({ compact }) => {
     const root = document.documentElement;
     root.classList.toggle("ttweaks-compact", compact);
     return () => root.classList.remove("ttweaks-compact");
   });
   ```

   Cleanup runs on disable and before restarting with changed settings.
   Disconnect observers, cancel pending work and remove any UI or listeners.
   Scope CSS to tweak-owned classes because stylesheets stay loaded.
3. Add the script and optional CSS to the site's content script entry in
   both `manifest.json` and `firefox/manifest.json`. Use only the required URL
   patterns. The shared catalog and runtime already load at document start.
4. Reload the extension and target tabs. Check toggling, navigation, settings
   persistence and restoration of the original page.
