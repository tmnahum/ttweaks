# ttweaks

A collection of small website tweaks for Chrome and Firefox. Click the toolbar
icon or open the extension’s options page to manage tweaks by site. Changes
are saved locally in the browser profile and applied to open tabs immediately.
Reload existing site tabs once after installing or reloading the extension.

## Included tweaks

**YouTube · Collapse related videos** adds a show/hide button to recommendations
on watch pages. Each video starts collapsed by default. Choose “Start expanded”
to reverse that behavior. The tweak leaves playlists, chat and queues alone.

**YouTube · None filter for related videos** adds None before the native filters.
Choose None to hide recommendations or any YouTube filter to restore them.
Each new video starts with None selected, even when the sidebar starts open.
Reopening the sidebar preserves the selected filter for that video. None
keeps promotions above the filters visible. Closing the sidebar hides them.
If YouTube omits the filter row, None hides recommendations and Related shows them.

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
