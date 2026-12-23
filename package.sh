#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
umask 022
export TZ=UTC

# Both archives are complete extensions. Copy shared files into a clean
# staging directory so Firefox never ships the Chromium manifest or CRX.
mkdir -p build
stage=$(mktemp -d build/.package.XXXXXXXX)
trap 'rm -rf "$stage"' EXIT
mkdir "$stage/addon"
cp -R shared settings tweaks README.md LICENSE manifest.json "$stage/addon/"
archive() {
    # Stable metadata and ordering keep checked-in downloads reproducible.
    (
        cd "$stage/addon"
        find . -type f -exec touch -t 200001010000 {} +
        find . -type f -print | LC_ALL=C sort | zip -Xq9 "../$1" -@
    )
    mv "$stage/$1" "$1"
    printf 'Created %s\n' "$1"
}
archive ttweaks.zip
cp firefox/manifest.json firefox/dislike-permission.js "$stage/addon/"
archive ttweaks-firefox.zip

# Leave a standalone source tree for about:debugging and web-ext.
rm -rf build/firefox
mv "$stage/addon" build/firefox
