#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
project=${1:-ttweaks}
[[ $project == ttweaks || $project == ttweaks-test ]]
sh package.sh
python3 deploy/sign.py "$project"
stage=$(hosting mktemp -d "/home/hosting/builds/$project.XXXXXXXX")
trap 'hosting rm -rf "$stage"' EXIT
tar cf - deploy manifest.json shared settings tweaks README.md LICENSE package.sh ttweaks.zip ttweaks.crx | hosting tar xf - -C "$stage"
hosting podman build --pull=never -f "$stage/deploy/Containerfile" -t "localhost/$project:candidate" "$stage"
