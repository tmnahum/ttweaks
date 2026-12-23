#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

project=ttweaks
port=32846
if [[ $# == 1 && $1 == --test ]]; then
    project=ttweaks-test
    port=32847
    preview=$(mktemp -d)
    trap 'rm -rf "$preview"' EXIT
    python3 deploy/test/prepare.py "$preview"
    cd "$preview"
elif [[ $# != 0 ]]; then
    echo "Usage: ./deploy.sh [--test]" >&2
    exit 2
fi

image=localhost/$project
# Only a new test installation gets a new identity.
if [[ ! -s "$HOME/.local/share/$project/signing.pem" ]] &&
    { [[ $project == ttweaks ]] || hosting podman image exists "$image:live"; }; then
    echo "Missing ttweaks signing key. Restore it before deploying." >&2
    exit 1
fi

verify_deployment() {
    local file
    local prefix=""
    if [[ $project == ttweaks-test ]]; then prefix=/ryd-branch; fi
    for file in deploy/index.html deploy/downloads.js ttweaks.zip ttweaks-firefox.zip ttweaks.crx; do
        curl -fsS --retry 5 --retry-all-errors --max-time 5 \
            "http://127.0.0.1:$1$prefix/${file##*/}" | cmp - "$file" || return 1
    done
}

bash deploy/build.sh "$project"
if [[ $project == ttweaks-test ]]; then
    smoke=$(hosting podman run -d --rm --read-only --cap-drop=all --security-opt=no-new-privileges \
        -p 127.0.0.1::8080 "$image:candidate")
    smoke_port=$(hosting podman port "$smoke" 8080/tcp)
    status=0
    verify_deployment "${smoke_port##*:}" || status=1
    hosting podman stop "$smoke" >/dev/null
    if [[ $status != 0 ]]; then exit 1; fi
fi

if hosting podman image exists "$image:live"; then
    hosting podman tag "$image:live" "$image:rollback"
fi
hosting podman tag "$image:candidate" "$image:live"
if hosting systemctl --user restart "$project.service" && verify_deployment "$port"; then
    echo "Deployed and verified $project."
else
    echo "Deployment failed for $project." >&2
    if hosting podman image exists "$image:rollback"; then
        hosting podman tag "$image:rollback" "$image:live"
        hosting systemctl --user restart "$project.service"
    else
        hosting systemctl --user stop "$project.service"
    fi
    exit 1
fi
