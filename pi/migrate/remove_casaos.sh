#!/usr/bin/env bash
# Point pi-backup and pi-heal at /opt/stacks, then remove CasaOS by hand (NOT with casaos-uninstall, which can delete
# containers, images and app data). Touches no container, image, volume or anything under /DATA/AppData. Run as root.
set -eu
[[ $EUID == 0 ]] || { echo "run as root"; exit 1; }
K=/DATA/backups/keep-casaos-20261129
tar -tzf $K/casaos-files.tgz >/dev/null || { echo "STOP: no readable CasaOS backup in $K"; exit 1; }

# every compose container must already come from a file outside CasaOS
old=$(docker ps -a --format '{{.Names}} {{.Label "com.docker.compose.project.config_files"}}' | grep -c casaos || true)
[[ $old == 0 ]] || { echo "STOP: $old container(s) still use a CasaOS compose file"; exit 1; }
if findmnt -rn -t fuse.mergerfs,fuse.rclone | grep -q .; then echo "STOP: a CasaOS-managed mount is active"; exit 1; fi

echo "== update pi-heal and pi-backup"
cp -a /usr/local/sbin/pi-heal /usr/local/sbin/pi-backup $K/
python3 - <<'PY'
def edit(path, pairs):
    s = open(path).read()
    for old, new in pairs:
        assert old in s, (path, old)
        s = s.replace(old, new)
    open(path, "w").write(s)

edit("/usr/local/sbin/pi-heal", [
    ("APPS=/var/lib/casaos/apps", "APPS=/opt/stacks"),
    ("docker-compose.yml", "compose.yaml"),
    ("recreates missing CasaOS containers.", "recreates missing containers from /opt/stacks."),
    ("#   4 CasaOS containers missing / stopped     -> `AppID=<app> docker compose up -d --no-recreate` per app (idempotent)",
     "#   4 containers missing / stopped            -> `docker compose up -d --no-recreate` per stack in /opt/stacks (idempotent)"),
    ("per CasaOS app", "per stack"),
])
edit("/usr/local/sbin/pi-backup", [
    ("tarit casaos-config /var/lib/casaos /etc/casaos", "tarit stacks-config /opt/stacks /etc/homelab-dash"),
    ("CasaOS config + compose files", "compose files, dashboard login file"),
])
for unit, old, new in [("pi-heal", "Docker, containerd and CasaOS containers", "Docker, containerd and the app containers"),
                       ("pi-backup", "(CasaOS config, ", "(compose files, ")]:
    edit(f"/etc/systemd/system/{unit}.service", [(old, new)])
PY
bash -n /usr/local/sbin/pi-heal && bash -n /usr/local/sbin/pi-backup && echo "scripts parse"
src=/home/archit/scripts/selfheal
install -m 755 -o archit -g archit /usr/local/sbin/pi-heal $src/pi_heal.sh
install -m 755 -o archit -g archit /usr/local/sbin/pi-backup $src/pi_backup.sh
for u in pi-heal pi-backup; do install -m 644 -o archit -g archit /etc/systemd/system/$u.service $src/$u.service; done

echo "== stop CasaOS services"
units="casaos-gateway casaos-message-bus casaos-user-service casaos-local-storage casaos-app-management casaos rclone devmon@devmon"
for u in $units; do systemctl disable --now "$u.service" >/dev/null 2>&1 || true; done

echo "== delete CasaOS files"
# files listed by CasaOS's own manifest (plain files only), then its folders
if [[ -f /var/lib/casaos/manifest ]]; then
    while read -r f; do [[ -f $f && $f != /DATA/* && $f != */docker* ]] && rm -f -- "$f"; done < /var/lib/casaos/manifest
fi
rm -f /usr/bin/casaos /usr/bin/casaos-* /usr/local/bin/casaos /usr/local/bin/casaos-* \
      /usr/lib/systemd/system/casaos*.service /etc/systemd/system/casaos*.service /usr/lib/systemd/system/rclone.service \
      /etc/systemd/system/usb-mount@.service /etc/udev/rules.d/11-usb-mount.rules /etc/casaos.conf
rm -rf /etc/casaos /var/lib/casaos /usr/share/casaos /var/log/casaos /var/run/casaos /casaOS
systemctl daemon-reload
systemctl reset-failed >/dev/null 2>&1 || true
echo "done"
