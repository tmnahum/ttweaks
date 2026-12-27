# Self-hosting ttweaks sync

Use one instance per owner. There is no sign-up or shared account directory.
Generate a new password and verifier in a private directory outside the checkout.
Run these commands from the repository root with Python 3 and Podman installed.

```sh
set -eu
umask 077
base="$HOME/.local/share/ttweaks-server"
mkdir -p "$base/data"
script="$PWD/server/server.py"
(cd "$base" && python3 "$script" init)
podman build -t localhost/ttweaks-backup server
podman unshare chown 10001:10001 "$base/data" "$base/verifier"
podman run -d --name ttweaks-backup --read-only --cap-drop=all \
  --security-opt=no-new-privileges -p 127.0.0.1:32848:8080 \
  -v "$base/data:/data:Z" -v "$base/verifier:/verifier:ro,Z" \
  localhost/ttweaks-backup
```

Proxy HTTPS requests for `/backup` to `http://127.0.0.1:32848/backup`.
Preserve Authorization, ETag and If-Match. Disable caching and request
header logging. Local testing can use the loopback URL directly. The server
accepts up to 95 MB per encrypted snapshot. Configure your proxy accordingly.

Save the generated password from `$base/password` in a password manager.
Keep it off the serving host when possible. Only the verifier and data directory
are mounted. Enter the full endpoint and password in Settings → Backups.
Use different generated credentials on every server. Never share the password.
The latest snapshot replaces the previous one. Back up the data directory
independently for version history. Losing the password makes recovery from
the server impossible. To start over, disconnect all profiles, preserve a local
export, and provision a new instance with an empty directory.
