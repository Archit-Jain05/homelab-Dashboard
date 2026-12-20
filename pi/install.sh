#!/usr/bin/env bash
# Install or update the dashboard on the Pi from an unpacked bundle. Run as root:  bash install.sh [port]
set -eu
[[ $EUID == 0 ]] || { echo "run as root"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
port=${1:-80}
dest=/opt/homelab-dash
bind=$(ip -4 -o addr show tailscale0 | awk '{print $4}' | cut -d/ -f1)
[[ -n $bind ]] || { echo "no tailscale0 address; is the tailscale container running?"; exit 1; }

getent group homelab-dash >/dev/null || groupadd --system homelab-dash
install -d -m 755 $dest
rm -rf $dest/web.new && cp -r "$here/web" $dest/web.new
chown -R root:root $dest/web.new && chmod -R u=rwX,go=rX $dest/web.new
rm -rf $dest/web.old && { [[ -d $dest/web ]] && mv $dest/web $dest/web.old || true; } && mv $dest/web.new $dest/web
install -m 755 "$here/helper.py" $dest/helper.py
install -m 755 "$here/userd.py" $dest/userd.py
install -m 755 "$here/notifyd.py" $dest/notifyd.py
install -m 755 "$here/homelab-dash" /usr/local/bin/homelab-dash
install -d -m 750 -g homelab-dash /etc/homelab-dash
printf 'HOSTNAME=%s\nPORT=%s\n' "$bind" "$port" > /etc/homelab-dash/web.env

cat > /etc/systemd/system/homelab-dash-helper.service <<'U'
[Unit]
Description=homelab dashboard helper (root, fixed list of actions)
After=docker.service

[Service]
ExecStart=/usr/bin/python3 -u /opt/homelab-dash/helper.py
RuntimeDirectory=homelab-dash
RuntimeDirectoryMode=0750
Restart=always
RestartSec=5
ProtectSystem=full
Nice=5

[Install]
WantedBy=multi-user.target
U
# The web terminal and file manager: the login user, never root. It checks the password itself before doing anything.
cat > /etc/systemd/system/homelab-dash-user.service <<'U'
[Unit]
Description=homelab dashboard terminal and file manager (runs as archit)
After=network.target

[Service]
User=archit
SupplementaryGroups=homelab-dash
Environment=HOME=/home/archit USER=archit
ExecStart=/usr/bin/python3 -u /opt/homelab-dash/userd.py
RuntimeDirectory=homelab-dash-user
RuntimeDirectoryMode=0750
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
U
# Phone notifications: an unprivileged service that watches the helper's readings. Its address and key for the outside watcher
# come from watch/setup.mjs; without them it only keeps the history the dashboard shows.
python3 -c 'import cryptography' 2>/dev/null || apt-get install -y python3-cryptography
cat > /etc/systemd/system/homelab-dash-notify.service <<'U'
[Unit]
Description=homelab dashboard notifications (unprivileged)
After=network-online.target docker.service homelab-dash-helper.service
Wants=network-online.target

[Service]
EnvironmentFile=-/home/archit/.config/homelab-dash/notify.env
ExecStart=/usr/bin/python3 -u /opt/homelab-dash/notifyd.py
DynamicUser=yes
SupplementaryGroups=homelab-dash
StateDirectory=homelab-dash-notify
StateDirectoryMode=0700
RuntimeDirectory=homelab-dash-notify
RuntimeDirectoryMode=0750
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
Restart=always
RestartSec=10
Nice=5

[Install]
WantedBy=multi-user.target
U
cat > /etc/systemd/system/homelab-dash-web.service <<'U'
[Unit]
Description=homelab dashboard web app (unprivileged, Tailscale address only)
After=network-online.target docker.service homelab-dash-helper.service
Wants=network-online.target homelab-dash-helper.service
# the Tailscale address appears only once its container is up: keep retrying
StartLimitIntervalSec=0

[Service]
EnvironmentFile=/etc/homelab-dash/web.env
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WorkingDirectory=/opt/homelab-dash/web
ExecStart=/usr/bin/node server.js
DynamicUser=yes
# where used authenticator and backup codes are remembered (each works once)
StateDirectory=homelab-dash-web
Environment=STATE_DIR=/var/lib/homelab-dash-web
SupplementaryGroups=homelab-dash
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
U
# The Claude "hi" sender (Sessions): the script, and a user service that runs it as archit. The helper starts it ("Send
# hi now") and writes a claude-hi-<n>.timer for each account's daily time. Files in archit's home are written as archit.
install -m 755 "$here/claude-hi" /usr/local/bin/claude-hi
runuser -u archit -- mkdir -p /home/archit/.config/systemd/user
runuser -u archit -- tee /home/archit/.config/systemd/user/claude-hi.service >/dev/null <<'U'
[Unit]
Description=Say hi from every Claude account (cswap), starting their 5-hour windows

[Service]
Type=oneshot
ExecStart=/usr/local/bin/claude-hi
TimeoutStartSec=30min
U
# One account at its own time: claude-hi-<n>.timer (written by the helper) starts claude-hi@<n>.service.
runuser -u archit -- tee /home/archit/.config/systemd/user/claude-hi@.service >/dev/null <<'U'
[Unit]
Description=Say hi from Claude account %i (cswap), starting its 5-hour window

[Service]
Type=oneshot
# The Pi has no battery clock: it boots with a stale date and, when the network sets the real time, systemd sees every daily
# time as passed and fires the timers at once. Skip (not fail) a run in the first 10 minutes after boot. "Send hi now" is unaffected.
ExecCondition=/bin/sh -c 'test "$$(cut -d. -f1 /proc/uptime)" -ge 600'
ExecStart=/usr/local/bin/claude-hi %i
TimeoutStartSec=30min
U
runuser -u archit -- env XDG_RUNTIME_DIR=/run/user/1000 systemctl --user daemon-reload || true

systemctl daemon-reload
systemctl enable homelab-dash-helper homelab-dash-user homelab-dash-notify homelab-dash-web >/dev/null 2>&1
systemctl restart homelab-dash-helper homelab-dash-user homelab-dash-notify homelab-dash-web
sleep 6
for u in homelab-dash-helper homelab-dash-user homelab-dash-notify homelab-dash-web; do echo "$u: $(systemctl is-active $u)"; done
echo "address: http://$bind:$port   password set: $([[ -f /etc/homelab-dash/auth.json ]] && echo yes || echo 'NO, run: sudo homelab-dash password')"
