#!/usr/bin/env bash
# Everything under one name behind the Cloudflare tunnel: Nginx in /opt/stacks/proxy (127.0.0.1:8088, and the Pi's
# Tailscale address :8088) serving homelab.<domain>/ (dashboard), /n8n/ and /cloud/ (Nextcloud). It also gives n8n and
# Nextcloud their path. Immich can't run under a path and stays on Tailscale.
#   sudo bash install.sh <your domain>        for example: sudo bash install.sh example.com
# Then in Cloudflare (Zero Trust > Networks > Tunnels > your tunnel > Public hostname): point homelab.<domain> at
# HTTP localhost:8088, and keep Cloudflare Access in front of it.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash $0 <domain>"; exit 1; }
domain=${1:-}
[[ $domain =~ ^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$ ]] || { echo "Usage: sudo bash $0 <your domain>, for example example.com"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
dest=/opt/stacks/proxy
addr=$(ip -4 -o addr show tailscale0 | awk '{print $4}' | cut -d/ -f1)
[ -n "$addr" ] || { echo "No Tailscale address on this Pi; is Tailscale running?"; exit 1; }
host="homelab.$domain"

echo "== Nginx in $dest"
install -d -m 755 "$dest"
sed -e "s/DOMAIN/$domain/g" -e "s/DASHBOARD_ADDR/$addr/g" "$here/nginx.conf" > "$dest/nginx.conf.new"
install -m 644 "$here/compose.yaml" "$dest/compose.yaml"
docker pull -q nginx:stable-alpine >/dev/null
docker run --rm --network host -v "$dest/nginx.conf.new:/etc/nginx/nginx.conf:ro" nginx:stable-alpine nginx -t -q || { echo "The Nginx settings didn't pass the check; nothing changed."; rm -f "$dest/nginx.conf.new"; exit 1; }
mv "$dest/nginx.conf.new" "$dest/nginx.conf"
(cd "$dest" && docker compose up -d --force-recreate)

echo "== n8n under /n8n/ (compose.override.yaml)"
if [ -d /opt/stacks/n8n ]; then
    o=/opt/stacks/n8n/compose.override.yaml
    if [ -e "$o" ] && ! grep -q "homelab proxy install" "$o"; then
        echo "  $o already exists and isn't ours: left as it is. Add to n8n's environment yourself:"
        echo "  N8N_PATH=/n8n/  N8N_HOST=$host  N8N_PROTOCOL=https  N8N_EDITOR_BASE_URL=https://$host/n8n/  WEBHOOK_URL=https://$host/n8n/  N8N_PROXY_HOPS=1"
    else
        svc=$(cd /opt/stacks/n8n && { docker compose config --services | grep -m1 -i n8n || docker compose config --services | head -1; })
        cat > "$o" <<O
# added by the homelab proxy install: n8n served at https://$host/n8n/ (and http://$addr:8088/n8n/ on Tailscale)
services:
  $svc:
    environment:
      N8N_PATH: /n8n/
      N8N_HOST: $host
      N8N_PROTOCOL: https
      N8N_EDITOR_BASE_URL: https://$host/n8n/
      WEBHOOK_URL: https://$host/n8n/
      N8N_PROXY_HOPS: "1"
O
        (cd /opt/stacks/n8n && docker compose up -d) && echo "  n8n restarted under /n8n/"
    fi
else
    echo "  /opt/stacks/n8n not found: skipped"
fi

echo "== Nextcloud under /cloud/ (only for requests through this proxy)"
nc=$(docker ps --format '{{.Names}}' | grep -i nextcloud | grep -viE 'db|redis|cron|postgres|maria|mysql' | head -1 || true)
if [ -n "$nc" ]; then
    occ() { docker exec -u www-data "$nc" php occ "$@"; }
    add_list() {   # add a value to a Nextcloud list setting unless it's there
        if occ config:system:get "$1" 2>/dev/null | grep -qxF "$2"; then return; fi
        local n; n=$(occ config:system:get "$1" 2>/dev/null | grep -c . || true)
        occ config:system:set "$1" "${n:-0}" --value="$2" >/dev/null
    }
    add_list trusted_domains "$host"
    add_list trusted_domains "$addr:8088"
    add_list trusted_proxies "172.16.0.0/12"         # the proxy reaches Nextcloud through Docker's network
    occ config:system:set overwritewebroot --value=/cloud >/dev/null
    occ config:system:set overwritecondaddr --value='^172\.(1[6-9]|2[0-9]|3[01])\.' >/dev/null   # only then
    echo "  done: $host/cloud/ (and http://$addr:8088/cloud/ on Tailscale); port 7580 unchanged"
else
    echo "  no Nextcloud container found: skipped"
fi

echo "== check"
sleep 4
for p in / /n8n/ /cloud/ /nothing-here-for-a-stranger; do
    printf '  %-34s -> %s\n' "https://$host$p" "$(curl -s -o /dev/null -m 15 -w 'HTTP %{http_code}' -H "Host: $host" "http://127.0.0.1:8088$p")"
done
printf '  %-34s -> %s\n' "another name" "$(curl -s -o /dev/null -m 10 -w 'HTTP %{http_code}' -H "Host: x.$domain" http://127.0.0.1:8088/ || echo closed)"
echo
echo "Next, in Cloudflare: point $host at HTTP localhost:8088 (instead of the Tailscale address)."
echo "On Tailscale, n8n's editor is now http://$addr:8088/n8n/ (webhooks on port 5678 keep working)."
