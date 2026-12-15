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
| Terminal | a shell as the login user | type commands (password asked again) |
| Files | the user's home folder and `/DATA` | browse, upload, download, new folder, rename, move to `~/.trash` (password asked again) |

On the web (2026-12-10) each section is its own page in one frame: the overview `/` summarises health, apps, sessions and the latest alerts, and `/apps`, `/sessions`, `/alerts`, `/terminal` and `/files` hold the details. App links (Home) sit on the Apps page. Code: `web/app/(panel)/`, shared poll and actions in `web/components/panel/Data.tsx`.

Later: editing compose files, system updates, reboot, push notifications (Discord alerts stay meanwhile).

## How it is built
```
browser / phone --Tailscale, HTTP--> homelab-dash-web (Next.js, unprivileged DynamicUser)
                                        | unix socket /run/homelab-dash/helper.sock (group homelab-dash)
                                     homelab-dash-helper (Python, root, fixed action list)
```
- Terminal and files: `homelab-dash-user` (`pi/userd.py`) runs as the login user, not root, on `/run/homelab-dash-user/user.sock`. It checks the password itself (scrypt, five tries per five minutes) and issues an unlock token held in a second HttpOnly cookie; it locks after 30 minutes without input and when the password changes. Web only. Terminal output is fetched in short complete replies, because some browsers hold back an endless stream. At most three shells; leaving the page ends the shell.
- What that means: whoever knows the dashboard password and can reach it over Tailscale can do anything the login user can, including reading its saved keys and logins. `sudo` in the terminal still asks for the Linux password.
- The web app binds to the Pi's Tailscale address only, port 80 (`/etc/homelab-dash/web.env`).
- Login: one password, scrypt hash and signing secret in `/etc/homelab-dash/auth.json`, set with `sudo homelab-dash password`. Optional authenticator app (`sudo homelab-dash totp`, `totp off`): a TOTP secret (RFC 6238, 6 digits, 30 s, one step of drift) and eight one-use backup codes (stored hashed) in the same file. With it on, logging in takes the password only until 5 wrong passwords in a row lock it; then a code (authenticator or backup) must come with the password, and the password isn't checked unless the code is right. A right code clears the lock and a good login resets the count. The count is kept in the web service's StateDirectory (`2fa.json`), so a restart doesn't clear it; `GET /api/login` says whether it's locked. Wrong codes are limited to 5 in 5 minutes; each code works once. Browser: HttpOnly SameSite=Strict cookie, same-origin check on actions. Phone: bearer token in secure storage. Without the authenticator, five wrong passwords lock logins for five minutes. A browser login lasts while a dashboard page is open and ends when the window closes (2026-12-15, the owner's choice; no logout for being idle): the token lasts 3 minutes and the open page renews it every 30 s (`POST /api/session`, `web/components/KeepLogin.tsx`) whether or not anyone touches it; the cookie has no Max-Age, so quitting the browser drops it too. A page left asleep (a laptop lid, a frozen phone tab) for over 3 minutes asks for the password again. The phone app's token lasts 30 days. Changing the password ends all of them.
- Claude "hi" sender (Sessions, web and phone): `pi/claude-hi` (installed to `/usr/local/bin`) says hi from every cswap account to start their 5-hour windows, and records the outcome in `~/.local/state/claude-hi/last`. It runs as the login user from the user service `claude-hi.service`. Actions: `claude.hi` (the helper only starts that service) and `claude.schedule` with `HH:MM` or `off` (the helper writes or removes `claude-hi.timer` as the login user, never as root). The snapshot's `claudeHi` gives the time, the last run and whether it is running.
- Public address (optional): a Cloudflare Tunnel (`pi/tunnel.sh`) sends `*.<domain>` to Nginx on the Pi (`pi/proxy/`: `sudo bash install.sh <domain>`, in `/opt/stacks/proxy`), which listens on 127.0.0.1:8088 only and routes by name: `homelab.` the dashboard, `n8n.`, `photos.` Immich, `cloud.` Nextcloud; any other name gets no answer. Every app's login is limited to 6 tries a minute per visitor (Cloudflare's CF-Connecting-IP). The install also adds Nextcloud's trusted name and proxy and n8n's public URL (`compose.override.yaml`). Put Cloudflare Access in front of each name.
- Opening apps (whole app tiles on the web overview and in the phone app, plus the web Apps page): actions sit behind the tile's menu (web) or a long press (phone). The link is the app's public address when the proxy has one (`url` in the snapshot: the helper reads each server block's `server_name` and the port it proxies to from `/opt/stacks/proxy/nginx.conf`, so nothing about the domain is in the repo), else its port on the Pi. The phone app reads a name typed without a scheme as https when it's an internet name (a dot, not `*.ts.net`), else http.
- Overview extras: the helper adds `host` (model, OS, kernel, cores, load), `services` (cloudflared, docker, ssh, smbd: `systemctl is-active`), `net` (bytes a second, from /proc/net/dev minus loopback and Tailscale) and `trends.load/rx/tx`; the web server adds `portals` (management links, `web/lib/portals.ts`, generic addresses only) to /api/snapshot, so the phone app shows the same list.
- Account (2026-12-11): `GET /api/account` (authenticator on, backup codes left). `POST /api/account/password` {current, code, next}: the current password (and a code when the authenticator is on) first, counted against the login limit; a wrong one answers 403 (401 means signed out to the phone app). The web server hashes the new password and the helper's `auth.password` stores salt:hash (strictly checked) with a new login secret, so every session and phone token ends; widget keys are signed with `wsecret` (set to the old login secret the first time), so they keep working, and `homelab-dash password` keeps it too. `pi.reboot` runs `systemctl --no-block reboot`.
- Apps downloads page (2026-12-15): `apps.<domain>` is a static page of my APKs and installers (PocketDesk, LiveWall, Pulse, the homelab app), served by the proxy from `/opt/stacks/proxy/apps` (owned by the login user, mounted read-only; no sudo to update). `pi/apps-site/`: `apps.json` is the list, `build.py` reads each file's size and SHA-256 and writes the page, `deploy.sh <ssh host>` copies the page and any new files. Download files stay out of git (`dist/apps/dl`). Public, no Access; `noindex`; 4 downloads at a time per visitor; no third-party requests (a test checks).
- Dev servers (2026-12-11): the proxy routes `dev-<port>.<domain>` (ports 5170-5199 only) to `127.0.0.1:<port>` behind HTTP basic auth (user `dev`, password chosen at install, hashed in `/opt/stacks/proxy/dev.htpasswd`), with websockets for hot reload. The covering tunnel entry is the existing `*` wildcard. A dev server must listen beyond localhost (`vite --host`) and accept the name (Vite `server.allowedHosts: ['.<domain>']`).
- Phone fingerprint lock (2026-12-15, `mobile/lib/lock.dart`, off until turned on in the account panel): covers the whole app at every start and after a minute away, until a fingerprint, face or the phone's own PIN unlocks it; turning it on or off needs the same. It guards the screen, not the login token. The app switcher shows a blank card while it's on (Android 13+). "Sign out and use my password" on the lock screen is the way back in if the phone can't unlock it. The home-screen widget stays readable.
- Everything on the Pi (2026-12-15): the lists come from the Pi at every reading, nothing is named in the code except nicer names (`NAMES`). Each app in the snapshot has `containers` [{name, state, memMb}] from `docker ps -a`; a container started on its own (`docker run`) is an app too, and start, stop, restart and logs work on it by name. `liveSessions` is every Claude Code session open on the Pi, from Claude's own `~/.claude/sessions/<pid>.json`, counted only while that process runs and started when the file says; `managed` ones run inside a project's `claude-rc@` server, whose memory already includes them.
- Terminal tabs (2026-12-15, web and phone): each tab is a tmux session on its own tmux server (`tmux -L homelab-dash`, settings written beside userd's socket: mouse on, 50,000 lines of history, no status bar, the latest client's size). userd starts a tab detached, in the login user's systemd manager (`systemd-run --user --scope`) when it can, so restarting userd or updating the dashboard doesn't end it; a page or the phone attaches a tmux client in a PTY of its own. Leaving the page, switching tabs or screens, closing the app or locking only detaches. A tab ends when its shell exits or it is closed (`DELETE term/tab/<n>`, confirmed with a second press). `GET term` lists the tabs (name, the program in it, its folder), `POST term/tab` makes one, `POST term {tab}` attaches. The same tabs show on the web and the phone; you can also attach over SSH: `tmux -L homelab-dash attach -t 1`. Claude Code runs full screen with mouse reporting, so its chat scrolls on the mouse wheel (or touch drags on the phone); the key rows add Scroll up/down, which send wheel turns. The phone app reaches `/api/shell` with its bearer token and sends the unlock token (kept in memory only) in `x-homelab-unlock`.
- Widgets: `GET /api/widget` returns a small flat summary (status, apps and states, uptime, memory, temperature, storage, recent alerts) for the Android, Rainmeter and LiveWall widgets. It takes a widget key ("w.<expires>.<mac>", signed over a different text than a login token, a year long), made on the Widgets page or by the phone app (`POST /api/widget/key`, needs a real login). A widget key reads that summary and nothing else; a login token cannot pass as one, nor the reverse.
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
