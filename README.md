# ttweaks

A collection of small website tweaks for Chrome and Firefox. Click the toolbar
icon or open the extension’s options page to manage tweaks by site. All tweaks
start off. **Enable all** sets Dark mode and Hide tab counts to **Per website**
and Volume to **Per tab**, and turns on the other tweaks, including screentime collection. **Disable all** turns everything off.
Both buttons preserve your website choices and Open in buttons. Changes
are saved locally in the browser profile. Automatic redirects take effect
on the next navigation. Other settings apply to open tabs immediately.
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

### Screentime

Turn on **Collect screentime analytics** under **All sites** to start saving
activity intervals and hourly totals on this device. Only the focused HTTP or HTTPS tab counts as
foreground time. Private tabs are excluded. After 60 seconds without device
input, time goes into a separate idle counter. A locked device also counts
as away when the browser reports it. Watching without touching the keyboard
or mouse can therefore register as idle.

Playing videos outside Picture-in-Picture count separately in the focused
tab and in background tabs. Paused and buffering videos do not count.
Multiple players on the same site count once per mode. Video time can
overlap foreground time and retains the device’s idle status, so you can
distinguish idle playback from idle browsing.

Picture-in-Picture time is attributed to the top-level site hosting the
player, even while another tab or application has focus. It can overlap
foreground or idle time. Detection depends on the browser exposing PiP
events to the extension. The extension checkpoints once a minute and on
state changes. Closing the browser may lose the last partial minute.
Gaps over 90 seconds are skipped to avoid counting sleep.

Choose **Open dashboard** beneath the collection switch to see hourly
activity for a day or daily totals for 7 or 30 days. Use the arrows to
browse earlier periods. Select a browsing or playback total to update the
chart and searchable website rankings. Each view separates active, idle
and locked time. The dashboard refreshes every minute while visible.
Turning collection off keeps existing totals available in the dashboard.

**Screen time** counts each moment once across synced profiles, including
playback outside the browser. Active use wins over idle, then locked time.
Within the same state, the focused page wins over playback. If two pages
are active, the more recently started interval wins, with a stable tie
break for simultaneous starts. Keep device clocks synchronized.

**Video while browsing** shows the part of foreground time that overlaps
PiP or background video. The table lists video sites and the chart uses
the focused page’s device state. For example, 20 minutes of PiP during
30 minutes of browsing gives 30 minutes of screen time and 20 minutes of
video while browsing. The views overlap, so don't add the cards together.
Older hourly totals remain in the four individual views. They lack the
timing information needed for the two new views.

The extension’s local IndexedDB database `screentime` stores milliseconds
in `totals`, keyed by UTC hour start (Unix milliseconds), hostname, mode
(`foreground`, `video`, `backgroundVideo` or `pip`) and device state (`active`, `idle` or `locked`).
The `intervals` store adds a random profile ID to each key and records
start and end times in milliseconds relative to that hour.
The `timeline` store preserves simultaneous activity before aggregation.
Each key is a UTC hour and profile ID. Values are sequences of
`[startMs, endMs, observation]` relative to the hour. Adjacent identical
observations are combined. The same entries appear in `sync.timeline`
in exports and folder sync files.

- Observations contain a random session ID, UTC offset in minutes
  (JavaScript `getTimezoneOffset`), device state, focused page and media frames.
- A page is `[hostname, windowId, tabId]` or null. Each media frame adds
  frame ID, PiP and video flags, and a player list to those three fields.
- Players record kind (audio, video or PiP), playback rate (zero for paused
  PiP) and whether muted or at zero volume. Audio is timeline-only.
  Browser and player support determine which events are visible.

History is retained until cleared or uninstalled. Backups grow with usage.
It stores no page paths, titles or query strings for this feature.

### Volume

Under **All sites**, choose **Off**, **Per tab**, or **Global**. Per tab adds
a Volume slider to **This page** in the toolbar popup. Each tab keeps
its level across navigation until it closes. Global shows the slider under
the mode selector and applies one saved level to all tabs. Switching modes
preserves the separate levels.

Drag from 0% to 100% on the left half and 100% to 500% on the right.
Click **100%** to restore normal playback. **0%** silences supported players.
Each doubling of the slider value adds 10 dB before compression, an
approximation of perceived loudness. For example, 50% gives −10 dB, 200%
gives +10 dB and 500% gives about +23.2 dB. Start at 100% and increase
gradually, especially if you previously used a high setting.

This uses Web Audio without recording or tab capture. Above 100%, dynamic
compression and soft peak limiting reduce clipping. Loud sources may get
less boost and can still distort. At 100% and below, audio bypasses both
processors. The extension never
changes the player’s volume control. It skips protected media, restricted
cross-origin sources and players already connected to a Web Audio graph.
Audio generated without a
media element is unaffected. If a connected player switches to a restricted
source and goes silent, turn Volume off and reload the page.

### Per website

Dark mode and Hide tab counts each have three settings under **All sites**.
Choose **Off** or **All** to turn a feature off or on everywhere. Choose
**Per website** to use your saved choices again.

Selecting **Per website** opens **This website** below any **This page** controls.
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

### Notes

Enable **Notes** under **All sites**, then click **+ Add note** in **This page**.
Choose **This page** for the current URL or **This website** for the exact
hostname across pages. When one already has a note, Add note opens the other.
Page matching ignores common tracking parameters such as `utm_source` and
`fbclid`, but keeps other query parameters and fragments.

Extension pages, browser pages such as settings, and local files support a
single page note keyed by the exact address. If the browser hides the URL,
choose **Allow tab access for notes**. This optional permission lets ttweaks
read tab URLs and titles across the browser, including when the popup is
closed, so it can show badges. Website notes work without it. Addresses the
browser still withholds cannot be matched.

A dark N on an orange toolbar badge indicates a matching note. Both notes appear in
their respective sections, ready to edit. Changes save as you type. Clear
the text to delete a note. Turning Notes off hides notes without deleting them.
Notes and their matching URLs or hostnames are stored as plain text in the
local browser profile. Avoid storing secrets.

### Private server sync

In **Settings → Backups → Private server**, enter your own HTTPS endpoint
and generated password on each profile. **Connect and sync** immediately
merges notes and screen time, including the detailed timeline. The extension
repeats this at startup, every five minutes and after note changes. Folder
sync and server sync can run together. All connected locations share the
same history. Note deletions propagate. Keep separate exports for recovery.

The extension encrypts each snapshot with AES-GCM before upload. The password
derives separate access and encryption keys. The browser stores a token and
a non-exportable encryption key in extension IndexedDB. Disconnect removes
these credentials and leaves the latest encrypted snapshot on the server.
There is no password recovery. See [self-hosting instructions](server/README.md).

### Local backups and cross-browser sync

In **Settings → Backups**, choose the same trusted, private folder (for
example **Documents/ttweaks**) in each Chromium browser and allow read/write
access. If you already had automatic backups, select the folder again to
enable sync. Old backup files remain available for manual restore.

Each profile writes a separate `ttweaks-sync-*.json` file so simultaneous
writes do not overwrite each other. Each reads the others on startup, after
local note changes and every five minutes while running. Use **Sync now** in
the sending browser and then the receiving browser for an immediate transfer.
If access expires, choose **Allow access**. **Disconnect** stops sync and
leaves files on disk.

- Note edits and deletions propagate. For conflicts the most recently
  recorded change wins, with profile ID breaking ties. Export a copy before
  connecting profiles with conflicting notes.
- Update each browser to sync activity intervals. The dashboard counts
  overlapping intervals once per view. Older hourly counters still add
  across profiles and can double-count overlapping or manually copied history.
- Settings and the 2FA vault stay separate. Enable Notes and screen time
  collection independently in each browser.

Firefox supports private server sync and manual files. Manual
restore keeps existing notes. Sync files merge counters by source. Older
backups without source information keep the larger matching hourly value.

Files contain plain-text notes, URLs or hosts, screen time totals and activity timestamps. Sync
files retain the addresses of deleted notes to prevent older copies from
bringing them back. Keep the folder outside cloud sync for local-only storage.
Uninstalling does not remove files. Delete them when no longer needed.

### QR code generator

Turn on **QR code generator** under **All sites**, then click the QR icon in
**This page** to open a scannable code in a new tab. The full URL, including
query parameters and fragments, is encoded locally with
[uqr 0.1.2](https://github.com/unjs/uqr) ([MIT license](settings/qr/vendor/LICENSE)).

### 2FA codes

Turn on **2FA codes** under **All sites** and select **Open vault**. Create a
Keymint vault password, then use **Add** to enter a Base32 setup key or an
`otpauth://totp/` link and the exact website where you sign in. The standalone
Keymint extension has separate storage. Keep your original setup keys and
recovery codes until you’ve verified each account. There’s no password reset.

Before uninstalling, unlock the vault and choose **Download encrypted backup**.
Keep the file outside the extension directory and update it after account changes.
On a fresh installation enable **2FA codes**, open the vault and select
**Restore encrypted backup** before creating a new vault. Use the password
from when the file was saved. This restores accounts, websites and filling
modes. Set your preferred auto-lock duration again.

Use **Import** in the unlocked vault to review a Proton Authenticator
plain-text JSON export, a list of `otpauth://totp/` links (one per line), or
a JSON array of accounts with `name`, Base32 `secret` and optional `website`,
`algorithm`, `digits` and `period`. Encrypted backups and HOTP are unsupported.
Check the login websites before confirming. Imported accounts automatically
fill on the approved origins. For a blank website, use **Set website** later.
Duplicate secrets are skipped. Delete the plain-text file after verification.

Choose **Fill box** to pick an account when you focus a verification field,
or **Automatic** to fill empty fields when only one account matches. You can
also copy a code or use **Fill** in the toolbar vault. Filling works in the
top-level page and matches the HTTPS hostname and port exactly. Localhost and
127.0.0.1 also allow HTTP for testing. The site can read a filled code.

Account details are encrypted locally. The list of associated origins is
stored separately in plain text to activate filling on those sites. The
vault locks after 15 minutes by default. Change the duration before unlocking,
or lock it immediately with **Lock**. Turning the tweak off or restarting the
browser also locks it without deleting accounts.

### Buttons in This page

Under **All sites**, turn on either tool to add its buttons to the top of
the toolbar popup. Both tools start off and work on HTTP and HTTPS pages.

**Behind the Overlay** adds **Remove overlay**. Click it once to dismiss a
blocking popup and restore scrolling and clicks. Reload to undo a removal.
This can only reveal content already loaded on the page.

**Auto-remove known popups** starts checked. When Behind the Overlay is
enabled, it removes Reddit sign-up and app prompts, including ones that
return after navigation, and restores scrolling. While you're signed in to
Reddit, it targets only app prompts and open promotional dialogs. It also hides
embedded Google One Tap popups across sites. Browser-owned prompts are
outside the page. Uncheck this option to keep just the manual button.

**Open in** puts **Copy page as Markdown** last by default. While it’s enabled,
use the arrows in **Manage buttons** to move it among the other shortcuts.
The popup widens to fit the shortcuts. At its width limit, the left group wraps
and the QR, vault and overlay buttons stay together on the right.
Click it to copy the page’s visible content with headings, lists, code and
absolute links. Conversion runs locally with [Turndown 7.2.2](https://github.com/mixmark-io/turndown)
([MIT license](tweaks/website/vendor/turndown/LICENSE)). Uncheck **Copy page as Markdown** to hide it.

The seven default destinations are Redlib, Genius, shitter.privacy2026.st,
Apple Maps, archive.ph, Kagi Translate and Google discussions.
Only shortcuts that match the current page appear. **Monochrome icons** is on
by default and uses theme-colored outlines for presets and grayscale custom favicons. Choose **Manage
buttons** to add, edit, reorder, turn off or delete buttons. Clicking a
button opens its destination in a new tab. Presets include Wayback Machine,
archive.ph, Old Reddit, shitter.privacy2026.st for X and Twitter, and github.dev.
**Translate** defaults to Kagi Translate. You can switch to Google Translate
or Yandex Translate under **Open in**. Both default to English. To change
the target language, edit `tl=en` for Google or `lang=en` for Yandex.

New buttons start with **Favicon only** checked. Uncheck it to show a
text label. Icons share a row in the toolbar. Hover to see the name and
destination. Saved buttons keep their existing style.
The [preset icons](settings/icons/sites/SOURCES.md) are bundled. For a
custom site, saving an icon-only button requests `/favicon.ico` from its
destination without cookies, a referrer or the current page URL. The icon
is cached locally until its last icon-only button is removed or changed.
If the icon is unavailable, the button shows its initial.

- **Genius** and **Music streaming** search by track title and artist when
  available. Choose a destination and uncheck any sources you want to skip.
  The supported services are Spotify, SoundCloud, Apple Music, YouTube Music,
  YouTube, Deezer, TIDAL, Amazon Music and Bandcamp. On regular YouTube,
  the video must be identified as music by the player or Music category.
  Genius opens the lyrics directly when it finds one exact artist and title
  match. Otherwise it opens the search page.
- **Redlib**, **Invidious** and **Nitter / Shitter** offer a choice of public
  instances. Pick one you trust. Availability varies.
- **Substack publication** looks up a reader or inbox post ID on Substack
  when clicked and opens the original publication, including custom domains.
  This and the music shortcuts are manual.
- **Find discussions** searches for the full URL in double quotes. Choose
  Google, DuckDuckGo, Bing, Brave Search or Kagi under **Search engine**. Avoid searching for private links.
- **Wappalyzer** looks up the technologies used by the current hostname.
  The lookup excludes the page path, query and fragment.
- **VirusTotal** searches for the full URL. Avoid submitting private links.
- **YouTube Shorts → regular video** opens a Short in the regular player
  and keeps timestamps, playlists and the fragment.
- **Maps** lets you choose Apple Maps or Google Maps. It converts
  searches, pins, map centers and directions, including stops and travel
  modes when available. The Google preset matches `google.com` by default.
  Add regional domains such as `google.co.uk` under **Show on domains**.
  Conversion uses only the URL. Open shortened links first. A place ID by
  itself cannot identify a location in the other service.

For a custom button, enter a name and an HTTP or HTTPS URL template. Use
one or more placeholders after the destination host. Paste a **Test URL**
to check the destination locally. The editor never saves or visits it.

| Placeholder | Value | Example template |
| --- | --- | --- |
| `%s` | Full page URL | `https://web.archive.org/web/*/%s` |
| `%u` | URL encoded for a query parameter | `https://reader.example/?url=%u` |
| `%p` | Path starting with `/`, including query and fragment | `https://old.reddit.com%p` |
| `%h` | Hostname | `https://lookup.example/?host=%h` |
| `{id}` | Value captured by the source pattern | `https://www.youtube.com/watch?v={id}` |

Open **Match a path or query** to show a button only on matching URLs.
A name in braces captures a whole path segment or query value. Captures
are URL-encoded when inserted into the template. A trailing `/*` allows
more path segments. Query parameters can appear in any order.

| Source pattern | URL template |
| --- | --- |
| `/shorts/{id}` | `https://www.youtube.com/watch?v={id}` |
| `/watch?v={id}` | `https://youtu.be/{id}` |
| `/search?q={term}` | `https://duckduckgo.com/?q={term}` |
| `/users/{author}/posts/*?post={id}` | `https://reader.example/{author}/{id}` |

**Keep extra query parameters and the fragment** carries over any query
parameters the pattern didn't use. Values in the destination template
take priority. Leave **Show on domains** blank for all websites, or list
domains separated by commas. Each includes its subdomains. Buttons skip
URLs with credentials. A same-host rewrite must leave its source pattern
so it can't redirect itself.

**Redirect automatically** requires at least one source domain. For example,
choose Old Reddit, check the box and save to open Reddit links on
`old.reddit.com` in the same tab. The first matching automatic rule wins on
each new top-level visit, including in-page navigation. Redirects skip
embedded frames and avoid immediate loops. Turning off Open in pauses all
buttons and redirects.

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
Picture-in-Picture. Uncheck **Show Picture-in-Picture button** under Video Speed
Controller to hide that button on open and future videos. Entering PiP clears the video’s opt-out flag. Browser and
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

Run `node tests/open-in.cjs` to check URL templates, path and query matching,
translation and Maps conversions without a browser. Run `node tests/live.cjs`
to replay delivery timing and jitter.
With `playwright-core` available to Node.js and `CHROME_PATH` set to a
Chromium binary that supports unpacked extensions, run `node tests/website.cjs`,
`node tests/actions.cjs`, `node tests/backups.cjs`, `node tests/screentime.cjs`, `node tests/dashboard.cjs`, `node tests/youtube.cjs` and `node tests/videospeed.cjs`.
The actions suite covers signed-in Reddit scrolling, dialogs, mobile swipes, One Tap,
favicon loading and privacy, button editing, URL previews, in-page navigation
and redirect loops. The last test uses
FFmpeg with libvpx to create temporary fixed-rate and variable-rate videos. Set `FFMPEG` if the executable
is outside your PATH. The tests use local fixtures and temporary profiles.
The controller test enables incognito access only in its temporary profile
to check isolation and cleanup across private windows. Both browser suites
run `tests/content.cjs` to check YouTube speed memory across video types
and in-page navigation.

Run `node tests/firefox-server.cjs` after packaging to test encrypted server
sync with two disposable Firefox profiles and a temporary Python 3 server on
loopback. This checks password rejection, note edits and deletions, screen
time restore, automatic sync and disconnect without using live credentials.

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
