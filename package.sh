#!/usr/bin/env sh
set -eu

archive="ttweaks.zip"
rm -f "$archive"
zip -9 -r "$archive" manifest.json shared settings tweaks README.md LICENSE
printf 'Created %s\n' "$archive"
