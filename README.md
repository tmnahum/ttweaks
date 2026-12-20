# ttweaks

A collection of small website tweaks for Chrome and Firefox. Click the toolbar
icon or open the extension’s options page to manage tweaks by site. Changes
are saved locally in the browser profile and applied to open tabs immediately.
Reload existing site tabs once after installing or reloading the extension.

## Included tweaks

**YouTube · Collapse related videos** controls recommendations on watch pages.
Choose Start collapsed (the default) or Start expanded for each new video.

- **Toggle** (default) adds a button to show or hide the whole sidebar.
- **Pill** adds None before YouTube’s filters to hide recommendations. Choose
  a native filter to show them. If no filters are available, choose Related.
- **Both** applies the starting state to both controls. Starting collapsed
  closes the sidebar and selects None. Starting expanded opens the sidebar
  with recommendations visible. Reopening preserves your filter selection.

**YouTube · Return YouTube Dislike** shows estimated dislike counts on watch
pages and Shorts. On watch pages, a bar under the buttons shows the share of
likes and dislikes. Hover over the count for the full numbers.

This switch is off by default. When enabled, ttweaks sends the current video
ID to [Return YouTube Dislike](https://returnyoutubedislike.com/) to look up
the totals. It sends no cookies, page referrer or votes to that service.
YouTube still handles votes. If a lookup fails, the original controls stay
in place.

## Install for development

- Chrome or Chromium — enable Developer mode at `chrome://extensions`, choose
  **Load unpacked**, and select this directory.
- Firefox — open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
  Add-on**, and select `manifest.json`. Temporary installations last until restart.

Run `./package.sh` to create `ttweaks.zip`. Firefox requires signing for regular
permanent installation.

## Add a tweak

1. Add an entry to `shared/catalog.js` with a stable ID, site, title,
   description and enabled default. The panel automatically groups by site.
   An optional `url` adds a Learn more link.
   Optional settings take a label and a default. Boolean defaults create
   checkboxes, strings create text fields, and a choices map creates a dropdown.
   Reserve the name `enabled` for the main switch.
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
   `manifest.json`. For a new site, use only its required URL patterns and load
   `shared/catalog.js` and `shared/runtime.js` before the site scripts.
4. Reload the extension and target tabs. Check toggling, navigation, settings
   persistence and restoration of the original page.
