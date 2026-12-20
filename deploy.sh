#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

# Generating a new key would change the extension ID.
if [[ ! -s "$HOME/.local/share/ttweaks/signing.pem" ]]; then
    echo "Missing ttweaks signing key. Restore it before deploying." >&2
    exit 1
fi

image=localhost/ttweaks
bash deploy/build.sh
hosting podman tag "$image:live" "$image:rollback"
hosting podman tag "$image:candidate" "$image:live"

verify_deployment() {
    local file
    for file in deploy/index.html ttweaks.zip ttweaks.crx; do
        curl -fsS --retry 5 --retry-connrefused --max-time 5 \
            "http://127.0.0.1:32846/${file##*/}" | cmp - "$file" || return 1
    done
}

if hosting systemctl --user restart ttweaks.service && verify_deployment; then
    echo "Deployed and verified ttweaks."
else
    echo "Deployment failed. Restoring the previous image." >&2
    hosting podman tag "$image:rollback" "$image:live"
    hosting systemctl --user restart ttweaks.service
    exit 1
fi
