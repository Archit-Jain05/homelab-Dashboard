# Spec: homelab dashboard

Status: **version 1 built and installed on the Pi (2026-11-29).** CasaOS removed the same day.

## Why
One dashboard shaped around this Pi (apps, health, Claude sessions), usable from a phone, instead of CasaOS.

## Version 1
| Section | See | Do |
| :--- | :--- | :--- |
| Health | CPU temperature, memory, disk errors, last backup, alerts, trend lines (last hour) | run a backup |
| Apps | running / stopped / unhealthy, memory, last log lines | start, stop, restart (Tailscale: start only) |
| Claude sessions | which projects run, memory | start, stop (nothing starts at boot) |
| Home | links to the apps | open |

Later: editing compose files, system updates, reboot, terminal, push notifications (Discord alerts stay meanwhile).

## How it is built
```
browser / phone --Tailscale, HTTP--> homelab-dash-web (Next.js, unprivileged DynamicUser)
                                        | unix socket /run/homelab-dash/helper.sock (group homelab-dash)
                                     homelab-dash-helper (Python, root, fixed action list)
```
- The web app binds to the Pi's Tailscale address only, port 80 (`/etc/homelab-dash/web.env`).
- Login: one password, scrypt hash and signing secret in `/etc/homelab-dash/auth.json`, set with `sudo homelab-dash password`. Browser: HttpOnly SameSite=Strict cookie, same-origin check on actions. Phone: bearer token in secure storage. Five wrong passwords lock logins for five minutes. Tokens last 30 days; changing the password ends them all.
- The helper accepts only: `snapshot`, `app.start|stop|restart|logs`, `session.start|stop`, `backup.run`; targets must be names it discovered. Nothing goes through a shell.
- Trend history lives in the helper's memory (one reading a minute), so no extra disk writes.
- Never install or build on the Pi: `pi/bundle.sh` builds on the PC.

## Deploy / update
```
bash pi/bundle.sh
scp dist/homelab-dash.tgz archit@<pi>:/tmp/
ssh -t archit@<pi> 'mkdir -p /tmp/hd && tar -xzf /tmp/homelab-dash.tgz -C /tmp/hd && sudo bash /tmp/hd/install.sh'
```

## Apps without CasaOS
Compose files: `/opt/stacks/<project>/compose.yaml` (root only, they hold passwords); `cd` there and `sudo docker compose up -d`. Project names, data folders (`/DATA/AppData`) and volumes are unchanged. MoneyMind stays in `/home/archit/apps/moneymind`. The migration scripts are in `pi/migrate/`; pre-removal copies are on the Pi in `/DATA/backups/keep-casaos-20261129/`.

## Known limits
- Plain HTTP; safe only because traffic stays inside Tailscale. Public access needs HTTPS first.
- `pi-heal` starts every app in `/opt/stacks` after an unclean boot, including one stopped from the dashboard.
- The phone app is signed with the debug key (fine for personal installation).
