"""Stage a side-by-side test install without modifying the release files."""
import json
import shutil
import subprocess
import sys
from pathlib import Path

out = Path(sys.argv[1])
if any(out.iterdir()):
    raise SystemExit("Expected an empty staging directory")

source = subprocess.check_output(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
for name in source.decode().split("\0"):
    if not name or name in {"ttweaks.zip", "ttweaks-firefox.zip", "ttweaks.crx"}:
        continue
    destination = out / name
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(name, destination)

for path in (out / "manifest.json", out / "firefox/manifest.json"):
    manifest = json.loads(path.read_text())
    manifest["name"] = "ttweaks Dislike Test"
    manifest["action"]["default_title"] = "ttweaks Dislike Test settings"
    if "browser_specific_settings" in manifest:
        manifest["browser_specific_settings"]["gecko"]["id"] = "ttweaks-dislike-test@local"
    path.write_text(json.dumps(manifest, indent=2) + "\n")

# The regular extension may already be controlling the same YouTube sidebar.
with (out / "shared/catalog.js").open("a") as catalog:
    catalog.write('\nttweaks.catalog["youtube.related"].enabled = false;\n')

# The demo runs the same content script with a local sample in module scope.
page = (out / "deploy/test/index.html").read_text()
page = page.replace("{{version}}", manifest["version"])
for suffix in ("js", "css"):
    page = page.replace("/* dislikes." + suffix + " */", (out / f"tweaks/youtube/dislikes.{suffix}").read_text())
(out / "deploy/index.html").write_text(page)
shutil.copyfile(out / "deploy/test/Caddyfile", out / "deploy/Caddyfile")
