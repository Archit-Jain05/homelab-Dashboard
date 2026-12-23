#!/usr/bin/env bash
# On the PC: build the web app and pack everything the Pi needs into dist/homelab-dash.tgz. Nothing is built on the Pi.
set -eu
cd "$(dirname "$0")/.."
(cd web && npm run build >/dev/null)
rm -rf dist/bundle dist/homelab-dash.tgz && mkdir -p dist/bundle   # not all of dist: dist/apps holds the apps page downloads
cp -r web/.next/standalone dist/bundle/web
rm -rf dist/bundle/web/node_modules/sharp dist/bundle/web/node_modules/@img   # PC-only image binaries, unused
mkdir -p dist/bundle/web/.next && cp -r web/.next/static dist/bundle/web/.next/static
cp pi/helper.py pi/userd.py pi/notifyd.py pi/homelab-dash pi/install.sh pi/claude-hi pi/clean-stop.py dist/bundle/
sed -i 's/\r$//' dist/bundle/helper.py dist/bundle/userd.py dist/bundle/notifyd.py dist/bundle/homelab-dash dist/bundle/install.sh dist/bundle/claude-hi dist/bundle/clean-stop.py
tar -C dist/bundle -czf dist/homelab-dash.tgz .
echo "dist/homelab-dash.tgz $(du -h dist/homelab-dash.tgz | cut -f1)"
