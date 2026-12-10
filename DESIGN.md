# Design

Redesigned 2026-12-10 at Archit's request ("too empty"; take the look from MoneyMind/Montrack): MoneyMind's dark world, bento tiles, one cyan accent. It replaces the violet trading-dashboard look approved 2026-11-29; `design/*.dc.html` are those old mockups, kept for history only.

## Tokens (`web/app/globals.css`, `mobile/lib/theme.dart`: change together)
| Role | Value |
| :--- | :--- |
| ground / surface / raised | `#0b0b0c` `#141416` `#1c1c1f` |
| line / edge | `#26262a` `#3a3a40` |
| ink / muted / idle | `#f2f2f0` `#a3a3a9` `#5a5a61` |
| accent | `#33dbf5` |
| ok / warn / bad | `#4ade80` `#f9a53f` `#fb8a8a` |
| app series (memory bar, `web/lib/homelab.ts`) / system / Claude sessions | `#33dbf5` `#7b8cff` `#c08bff` `#9fb3c8` / `#55555c` / `#d7c49e` |

One accent: cyan marks the live line, the current page, focus, the primary button and hovered links. State colours carry state only, and the state is always written beside them.

## Type
- Rubik (400, 500, 600) for the interface. Geist Mono with tabular numbers for readings, sizes, addresses and times. Both self-hosted with `next/font/local` from `web/app/fonts/` (OFL, licences beside the files), so no font request leaves the Pi. No display face.
- Web sizes: 14 px body, 12 px captions, 13 px tile titles (muted, 500), 22 px readings. One hero figure, memory free: 56 px Geist Mono (48 on phones, 40 on short screens). Sentence case.

## Surfaces
- Ground: MoneyMind's faint dot grid (16 px), still behind the scrolling content.
- Tiles (`.tile`): radius 20 (18 on short screens), 16 px padding, MoneyMind's smoked glass: a grey sheen across the top left, a little cyan light leaving at the bottom right, a hairline rim lit the same way. No drop shadows. A tile you can act on brightens its rim on hover.
- Inside a tile, rows are separated by hairlines. No tiles inside tiles.
- Controls: pills (round ends) for buttons, fields and segmented filters; round icon buttons with no border until hovered; text inputs radius 12. The primary button is solid cyan with dark text.

## Rules
- Targets: 32 px with a mouse, at least 44 px on touch screens (`pointer: coarse`). Phone app: at least 44 px.
- A state is always written, never colour alone.
- Icons: Lucide only, on web and phone. Web row actions are icon buttons with a name for screen readers and a hover title. On the phone, icons sit beside written labels (tabs, buttons, card headings). The launcher icon is the server mark from `web/app/icon.svg`.
- Stop and restart ask for confirmation: "Confirm stop" appears beside the button without moving the row, screen readers hear "Press again to stop X", Escape cancels, and it lapses after 4 seconds unless the button has focus. After an action, focus stays in the same row. Tailscale cannot be stopped from the dashboard.
- Web frame: real pages in one frame: Overview `/`, Apps, Sessions, Alerts, Terminal, Files (Widgets is linked from the overview). The frame follows the room, not the device:
  - portrait phones (below 640 px wide): a top bar (brand, live light, log out) and a tab bar of the six pages at the bottom, in thumb reach;
  - tablets, short windows and phones on their side (landscape, up to 520 px tall): a slim 68 px rail of icons on the left, so a turned phone gets the desktop dashboard, not the portrait view stretched;
  - 1200 px and wider (and taller than 520 px): the rail with names (208 px).
  One highlight slides to the current page. Nav badges count problems (apps not running, alerts needing attention) and running sessions. A skip link goes to the content. Nothing scrolls sideways at any size.
- Bento: each page is a size container. The overview grid has 2, 4 or 6 equal columns (from 600 and 960 px of page width), edges lined up both ways, later small tiles filling holes. Short landscape screens keep the same grid with tighter tiles and gaps.
- Overview, top to bottom:
  1. No headline (removed 2026-12-10 at Archit's request): what's wrong now and the Pi's alerts go to the notification drawer. A bell on the top bar (phones) and in the rail above Log out (cyan unread count) slides a 400 px drawer in from the right (full width on phones, 320 ms ease-out, scrim behind; Escape, the scrim or the close button shut it and focus returns to the bell). Problems now come first (stopped apps with a Start button, services down, low memory, heat, disk errors, a failed backup), then the alerts, newest first. Each row has an unread dot and a Mark as read / Mark as unread button; Mark all as read sits in the header. Read marks are kept in the browser (`localStorage`), and a problem that clears and comes back is unread again. Reduced motion: no slide or pop.
  2. Readings: memory free (the hero, two by two: a live line of every 5-second reading, the memory bar and its legend), temperature, processor (load as a share of the cores, with the three load averages), storage, network in and out (two lines on one scale), uptime, last backup (with a backup button) and Claude windows (the daily hi, with send now). Each reading with history has a line of the last hour.
  3. Apps as tiles. The whole tile opens the app in a new tab (its public address, else `http://<host>:<port>`) and shows state and memory; the corner button opens logs, start, restart and stop. Two a row on phones, three on tablets and turned phones, as many as fit on wide screens; a lone last tile widens to fill its row. Logs open under the tiles.
  4. Claude sessions, the latest three alerts, services (Cloudflare tunnel, Docker, SSH, file sharing; only the first three warn when stopped, file sharing may be off on purpose), this Pi (model, system, kernel, cores), and Manage: the management sites from `web/lib/portals.ts` (generic addresses only) grouped as Network, Cloud and Code, each a Lucide icon, name and address, opening in a new tab. No remote favicons.
  5. One line linking Terminal, Files and Widgets.
  Fields an older helper leaves out (host, services, network, load and network trends, Claude windows) hide their tiles.
- Other pages are narrow (1080 px at most): a title, a line of what matters, then one tile of rows. Apps has search, filter, open links, logs under the row and every action (on phones the actions take a second line under the name). Sessions adds the 5-hour window sender. Terminal and Files ask for the password again in a tile.
- Memory bar: every app has its own segment in id order with a fixed colour from the app series, so stopping an app shrinks its segment to nothing instead of recolouring the others. The legend names the three biggest apps, sums the rest, and adds System, Claude sessions and Free.
- Alerts that need attention carry a warning icon labelled "Needs attention", not colour alone.
- Phone (redesigned 2026-12-10, same tokens and fonts as web, from `mobile/lib/theme.dart`): Rubik for text, Geist Mono with tabular figures for readings and the one hero figure (free memory, 44). No dot-matrix font anywhere. Tiles: radius 20, surface fill, a hairline rim lit at the top left, a faint sheen with a touch of cyan at the bottom right; nothing blurred. Below 600 wide: one column with four tabs (Overview, Apps, Sessions, Alerts) in a floating bar that tucks away while scrolling. 600 wide and up: a bento grid (`mobile/lib/bento.dart`); wide and landscape moves navigation to a side rail with the logo and the Live light on top, status and memory side by side, readings three a row (six at 1100+), app tiles four or five a row. Overview: no headline (what's wrong now and the Pi's alerts are in the notification drawer behind the bell, same ids and read rules as web, read marks kept on the phone); free memory with live line and memory bar, readings with sparklines (temperature, CPU load, storage, network, uptime, last backup), app tiles, sessions with the Claude hi status, latest alerts, services, Manage (portal links by group) and host facts. Tapping an app tile opens it (public address first, else the Tailscale port); holding it, or its menu button on Apps, opens Start, Restart, Stop and Logs. The Live light shows the connection only. Every screen pulls to refresh; "Server down" (no connection within 8 s) is its own screen, and a stale reading is dimmed under a banner.
- Account panel (web and phone, 2026-12-11): a person icon at the top right of the header (web: beside the bell, top right of the page on tablets and wider, in the top bar on phones; phone app: in the header beside the Live light, in the rail under it on its side) opens a panel from the right like the notifications. You: session length, the authenticator (on/off, backup codes left; set up on the Pi), Change password (current password, a code when the authenticator is on, the new one twice; it signs out every browser and phone, widgets keep working). Server: name, model, system, kernel, uptime; shortcuts to the daily Claude hi, widget keys, terminal and files; Reboot the Pi (confirmed twice on web, a dialog on the phone). Sign out sits at the bottom. The rail no longer has Log out or a bell.
- Phone motion: tabs fade through (300 ms); values roll in when they change; the Live light sends out one ring per fresh reading (the Pi's heartbeat) and stops when the server is down; each app's slice of the memory bar grows or shrinks with a stable colour; buttons cross-fade to a spinner. The system "remove animations" setting turns all of it into instant changes.
- Widgets (read-only key, `/api/widget`): Android home-screen widget (`mobile/android/.../HomelabWidget.kt`, 4 x 3 cells); the Pulse Rainmeter card (2x2, stacked with To Do) and strip (4x1) and the LiveWall lock-screen widget live in their own projects.

## Motion (web)
Motion only explains a change (expo ease-out, `cubic-bezier(0.16, 1, 0.3, 1)`, throughout):
- The one authored moment is the Pi's heartbeat: the live memory line draws in once per visit, and its end sends out one ring per fresh reading.
- Overview tiles arrive once per visit with a short, capped stagger (460 ms, 30 ms apart, at most ten steps); coming back to the overview does not replay it. Other pages fade in with a 6 px rise (260 ms).
- The nav highlight slides to the page you chose (320 ms). A value that changes rolls in with a slight blur (380 ms). The memory bar grows and shrinks per app (600 ms).
- Otherwise: press feedback (buttons 0.95, app tiles 0.985), the app tile's arrow nudges on hover, a spinner while an action runs, a pulsing ring on a dot while something is starting or the server is unreachable, and a short reveal for logs and confirmations.

`prefers-reduced-motion` removes all of the movement and keeps the feedback (states, spinners, a static ring).

## Login screen (web)
Revised 2026-12-10 at Archit's request ("crazy"): a safe dial (`web/components/Dial.tsx`). Each typed character turns the tick ring one notch, the text ring turns the other way, and a bolt slides home (16 bolts). Checking spins both rings; a wrong password flashes the bolts red and shakes the dial; success turns them green (they light cyan while typing), retracts them and swaps the lock for an open one. The dial is decorative (`aria-hidden`); a hidden h1, the password field, the show/hide button, a polite status line ("Type your password") and a separate alert for errors carry the meaning. Typing clears the error; success holds 500 ms before the dashboard. Reduced motion removes all movement. The text on the ring says what this is: Tailscale only.
