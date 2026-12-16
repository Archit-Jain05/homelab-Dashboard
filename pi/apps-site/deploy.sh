#!/usr/bin/env bash
# Builds the apps page (ui/) on this PC and copies it to the Pi, then has the Pi write its data.json from its release cache.
# No sudo: the folders are yours (proxy/install.sh made the site folder). The proxy must send a policy that allows the page's
# own script (pi/proxy/nginx.conf, installed with sudo), or the page stays blank.
#   bash pi/apps-site/deploy.sh <ssh host of the Pi>
set -eu
host=${1:?usage: bash deploy.sh <ssh host of the Pi>}
cd "$(dirname "$0")"
dest=/opt/stacks/proxy/apps
(cd ui && npm run build)
# keep the live site as it was, to go back with: tar -xzf ~/apps/apps-site-backup-<date>.tgz -C /opt/stacks/proxy/apps
ssh "$host" "mkdir -p ~/apps && tar -czf ~/apps/apps-site-backup-$(date +%Y%m%d-%H%M).tgz -C $dest ."
# the pages' files; data.json is left out, the Pi writes its own from the releases it has read
tar -C ui/dist --exclude=data.json -czf - . | ssh "$host" "tar -xzf - -C $dest"
tar --exclude=__pycache__ --exclude=releases.json --exclude=boot-check.log -czf - sync.py build.py hook.py install-hook.sh test_build.py apps.json |
    ssh "$host" "mkdir -p ~/apps/apps-site && tar -xzf - -C ~/apps/apps-site && python3 ~/apps/apps-site/sync.py $dest"
echo "deployed"
