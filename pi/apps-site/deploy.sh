#!/usr/bin/env bash
# Builds the apps page from dist/apps (downloads in dist/apps/dl) and copies it to the Pi. No sudo: the folder is yours (proxy/install.sh).
#   bash pi/apps-site/deploy.sh <ssh host of the Pi>
set -eu
host=${1:?usage: bash deploy.sh <ssh host of the Pi>}
cd "$(dirname "$0")/../.."
dest=/opt/stacks/proxy/apps
py=$(command -v py || command -v python3)   # py first: on Windows python3 can be the Store stub
"$py" pi/apps-site/build.py dist/apps
for f in dist/apps/dl/*; do   # big files: only when missing or a different size
    n=$(basename "$f")
    [ "$(ssh "$host" "stat -c %s '$dest/dl/$n' 2>/dev/null" || true)" = "$(stat -c %s "$f")" ] || { echo "copying $n"; scp -q "$f" "$host:$dest/dl/"; }
done
tar -C dist/apps --exclude=dl -czf - . | ssh "$host" "tar -xzf - -C $dest"
echo "deployed"
