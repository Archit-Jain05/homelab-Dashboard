#!/usr/bin/env bash
# One entrance for the apps behind the Cloudflare tunnel: Nginx in /opt/stacks/proxy on 127.0.0.1:8088, routing
# homelab. / n8n. / photos. / cloud. / money. / desk. / apps.<domain> (a static downloads page), and dev-<port>.<domain> (ports 5170-5199) to dev servers on the Pi behind a
# password. It also tells Nextcloud and n8n their public names.
#   sudo bash install.sh <your domain>        for example: sudo bash install.sh example.com
# Then in Cloudflare (Zero Trust > Networks > Tunnels > your tunnel > Public hostname): add * on <domain> -> HTTP
# localhost:8088, and point homelab.<domain> at localhost:8088 too. Protect each name with Cloudflare Access.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run it with sudo: sudo bash $0 <domain>"; exit 1; }
domain=${1:-}
[[ $domain =~ ^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$ ]] || { echo "Usage: sudo bash $0 <your domain>, for example example.com"; exit 1; }
here=$(cd "$(dirname "$0")" && pwd)
dest=/opt/stacks/proxy
addr=$(ip -4 -o addr show tailscale0 | awk '{print $4}' | cut -d/ -f1)
[ -n "$addr" ] || { echo "No Tailscale address on this Pi; is Tailscale running?"; exit 1; }

echo "== Nginx in $dest"
install -d -m 755 "$dest"
dre=$(printf '%s' "$domain" | sed 's/\./\\\\./g')   # the domain inside a regular expression: dots escaped
sed -e "s/DOMAIN_RE/$dre/g" -e "s/DOMAIN/$domain/g" -e "s/DASHBOARD_ADDR/$addr/g" "$here/nginx.conf" > "$dest/nginx.conf.new"

# The dev servers' password: asked once (kept on later runs), stored hashed. User name: dev.
if [ ! -s "$dest/dev.htpasswd" ]; then
    echo "Choose a password for the dev servers (dev-<port>.$domain, user name: dev). Use a long one: it guards a live dev server."
    while :; do
        read -rsp "  Password: " p1; echo
        read -rsp "  Again:    " p2; echo
        [ ${#p1} -ge 12 ] && [ "$p1" = "$p2" ] && break
        echo "  They differ or it's shorter than 12 characters; try again."
    done
    printf 'dev:%s\n' "$(printf '%s' "$p1" | openssl passwd -apr1 -stdin)" > "$dest/dev.htpasswd"
    unset p1 p2
fi
chown root:101 "$dest/dev.htpasswd" && chmod 640 "$dest/dev.htpasswd"   # 101: nginx inside the container
install -m 644 "$here/compose.yaml" "$dest/compose.yaml"
# the apps page folder belongs to the login user, so new builds can be copied in without sudo (the proxy only reads it)
own=${SUDO_USER:-root}; install -d -m 755 -o "$own" -g "$own" "$dest/apps" "$dest/apps/dl"
docker pull -q nginx:stable-alpine >/dev/null
docker run --rm -v "$dest/nginx.conf.new:/etc/nginx/nginx.conf:ro" -v "$dest/dev.htpasswd:/etc/nginx/dev.htpasswd:ro" nginx:stable-alpine nginx -t -q || { echo "The Nginx settings didn't pass the check; nothing changed."; rm -f "$dest/nginx.conf.new"; exit 1; }
mv "$dest/nginx.conf.new" "$dest/nginx.conf"
(cd "$dest" && docker compose up -d --force-recreate)
sleep 3
for h in homelab n8n photos cloud money desk apps dev-5173; do
    printf '  %-22s -> %s\n' "$h.$domain" "$(curl -s -o /dev/null -m 10 -w 'HTTP %{http_code}' -H "Host: $h.$domain" http://127.0.0.1:8088/)"
done

echo "== Nextcloud: accept cloud.$domain from the proxy"
nc=$(docker ps --format '{{.Names}}' | grep -i nextcloud | grep -viE 'db|redis|cron|postgres|maria|mysql' | head -1 || true)
if [ -n "$nc" ]; then
    occ() { docker exec -u www-data "$nc" php occ "$@"; }
    if occ config:system:get trusted_domains | grep -qx "cloud.$domain"; then echo "  already a trusted name"
    else n=$(occ config:system:get trusted_domains | grep -c .); occ config:system:set trusted_domains "$n" --value="cloud.$domain"; fi
    # the proxy reaches Nextcloud through Docker's network: trust its forwarded https and visitor address
    if ! occ config:system:get trusted_proxies 2>/dev/null | grep -qx "172.16.0.0/12"; then
        n=$(occ config:system:get trusted_proxies 2>/dev/null | grep -c . || true); occ config:system:set trusted_proxies "${n:-0}" --value=172.16.0.0/12
    fi
else
    echo "  no Nextcloud container found: skipped"
fi

echo "== n8n: its public address (compose.override.yaml)"
if [ -d /opt/stacks/n8n ]; then
    if [ -e /opt/stacks/n8n/compose.override.yaml ]; then
        echo "  /opt/stacks/n8n/compose.override.yaml already exists: left as it is. Add N8N_HOST=n8n.$domain, N8N_PROTOCOL=https,"
        echo "  WEBHOOK_URL=https://n8n.$domain/ and N8N_PROXY_HOPS=1 to n8n's environment yourself."
    else
        svc=$(cd /opt/stacks/n8n && docker compose config --services | grep -m1 -i n8n || (cd /opt/stacks/n8n && docker compose config --services | head -1))
        cat > /opt/stacks/n8n/compose.override.yaml <<O
# added by the homelab proxy install: n8n's public address (links and webhook URLs)
services:
  $svc:
    environment:
      N8N_HOST: n8n.$domain
      N8N_PROTOCOL: https
      WEBHOOK_URL: https://n8n.$domain/
      N8N_PROXY_HOPS: "1"
O
        (cd /opt/stacks/n8n && docker compose up -d) && echo "  n8n restarted with its public address"
    fi
else
    echo "  /opt/stacks/n8n not found: skipped"
fi

echo
echo "Done. Next, in Cloudflare: add * on $domain -> HTTP localhost:8088, point homelab.$domain at localhost:8088,"
echo "and protect each name with Access. In Immich: Administration > Settings > Server > External domain: https://photos.$domain"
echo "Dev servers: run them on a port from 5170 to 5199 with --host, allow the name (Vite: server.allowedHosts: ['.$domain']),"
echo "then open https://dev-<port>.$domain and log in as dev. (dev-5173 answers 401 above: the password works before any server runs.)"
