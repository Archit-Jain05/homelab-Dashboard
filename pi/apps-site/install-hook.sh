#!/usr/bin/env bash
# Installs the release webhook receiver as a service (runs as the owner of ~/apps/apps-site, never root).
#   sudo bash install-hook.sh        (from ~/apps/apps-site on the Pi)
# Needs ~/.config/apps-hook/secret (the shared secret) and /opt/stacks/proxy/apps (the site folder).
set -eu
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
user=$(stat -c %U "$here")
home=$(getent passwd "$user" | cut -d: -f6)
site=/opt/stacks/proxy/apps
[ -s "$home/.config/apps-hook/secret" ] || { echo "missing $home/.config/apps-hook/secret"; exit 1; }
cat > /etc/systemd/system/apps-hook.service <<UNIT
[Unit]
Description=GitHub release webhook for the apps page
After=network-online.target

[Service]
User=$user
ExecStart=/usr/bin/python3 $here/hook.py $home/.config/apps-hook/secret $site
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=read-only
ReadWritePaths=$site $here
PrivateTmp=yes
MemoryMax=128M

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now apps-hook
sleep 1
echo "service: $(systemctl is-active apps-hook)"
echo "local check, expect 401: $(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:8090/hook)"
