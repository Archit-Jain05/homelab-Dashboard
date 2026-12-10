#!/usr/bin/env bash
# Puts the homelab dashboard on a public address through a Cloudflare Tunnel: installs cloudflared from Cloudflare's
# own signed apt repository and runs it as a service with your tunnel's token. Nothing is opened on the router.
#   sudo bash tunnel.sh
# It asks for the tunnel token (Cloudflare Zero Trust > Networks > Tunnels > your tunnel > the install command: the long
# string after "--token"), hidden while you paste. In Cloudflare, point the tunnel's public hostname at
# http://<the Pi's Tailscale address>:80 (the dashboard only listens there) and put Cloudflare Access in front of it
# BEFORE you use the address: the dashboard can open a shell on this Pi.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash $0"; exit 1; }
APT=(apt-get -o DPkg::Lock::Timeout=300)   # wait for another package job (the Claude updater) instead of failing

if ! command -v cloudflared >/dev/null; then
    echo "== installing cloudflared from pkg.cloudflare.com"
    install -d -m 0755 /usr/share/keyrings
    curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
    echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' > /etc/apt/sources.list.d/cloudflared.list
    "${APT[@]}" update -qq
    "${APT[@]}" install -y cloudflared
fi
cloudflared --version

if systemctl is-enabled cloudflared >/dev/null 2>&1; then
    echo "cloudflared already runs as a service. To use another tunnel: sudo cloudflared service uninstall, then run this again."
else
    read -rsp "Paste the tunnel token (it stays hidden), then press Enter: " token; echo
    [[ $token =~ ^[A-Za-z0-9_=+/.-]{40,}$ ]] || { echo "That doesn't look like a tunnel token. Nothing was changed."; exit 1; }
    cloudflared service install "$token"
    unset token
fi

systemctl enable --now cloudflared >/dev/null 2>&1 || true
for _ in $(seq 20); do journalctl -u cloudflared --since "-2 min" --no-pager 2>/dev/null | grep -q "Registered tunnel connection" && break; sleep 2; done
echo "== cloudflared: $(systemctl is-active cloudflared)"
journalctl -u cloudflared --since "-2 min" --no-pager | grep -E "Registered tunnel connection|ERR" | tail -4 || true
echo "Next, in Cloudflare: public hostname -> http://<Tailscale address>:80, then Access (Allow: your email; Bypass: /api/widget)."
