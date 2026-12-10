# Design

Approved 2026-11-29 from a reference screenshot Archit supplied (dark trading-dashboard style). Source mockups: `design/*.dc.html`.

This look overrides two usual preferences here: it uses several status/series colours (not one accent) and tinted status pills.

## Tokens (`web/app/globals.css`, `mobile/lib/theme.dart`: change together)
| Role | Value |
| :--- | :--- |
| ground / side / panel / raised | `#09090b` `#0c0c0f` `#0f0f13` `#1b1b22` |
| line / edge | `#23232b` `#34343e` |
| ink / muted | `#f4f4f6` `#9a9aa6` |
| accent (memory) / warm (processor, attention) / teal (disk) | `#8b8cf6` `#f9a53f` `#4fd6cf` |
| ok / bad (on their dark pill grounds) | `#4ade80` `#fb8a8a` |
| app series (memory bar, web) / system / armed border | `#8b8cf6` `#4fd6cf` `#d58cf0` `#5ab8ff` / `#6c6c7c` / `#7a4f1c` |

## Rules
- Font: Inter Tight on web (system font on phone for now). Sentence case. Tabular numbers.
- Soft violet-grey glow at the top left only. No other decorative gradients except card depth.
- Web is a quiet control panel (revised 2026-12-10): 13 px text, 24 px status heading (the largest text on the overview), 22 px readings. Few boxes: readings and lists are separated by hairlines, not cards. Radius: controls 8, pills round. No shadows. Icon buttons have no border until hovered.
- Targets: 30-32 px with a mouse, at least 44 px on touch screens (`pointer: coarse`). Phone app: at least 44 px.
- A state is always written, never colour alone.
- Icons: Lucide only, on web and phone. Web row actions are icon buttons with a name for screen readers and a hover title. On the phone, icons sit beside written labels (tabs, buttons, card headings). The launcher icon is the server mark from `web/app/icon.svg`.
- Stop and restart ask for confirmation: "Confirm stop" appears beside the button without moving the row, screen readers hear "Press again to stop X", Escape cancels, and it lapses after 4 seconds unless the button has focus. After an action, focus stays in the same row. Tailscale cannot be stopped from the dashboard.
- Web layout (revised 2026-12-10): real pages in one frame: Overview `/`, Apps, Sessions, Alerts, Terminal, Files. A rail on wide screens; below 1024 px a top bar with the brand and one row of nav, where pages other than the current one show as icons below 640 px. Nav badges count problems (apps not running, alerts needing attention) and running sessions. A skip link goes to the content.
- Overview is the summary: the status sentence (with a Start button beside it when one or two apps are stopped), four readings (memory free with a live line, temperature, storage, last backup as "9 h ago" with a backup button), the memory bar, then apps, sessions and the latest three alerts, each linking to its page. The Apps page has search, filter, logs under the row, open links and every action.
- Memory bar: every app has its own segment in id order with a fixed colour from the app series, so stopping an app shrinks its segment to nothing instead of recolouring the others. The legend names the three biggest apps, sums the rest, and adds System, Claude sessions and Free.
- Alerts that need attention carry a warning icon labelled "Needs attention", not colour alone.
- Phone (revised 2026-12-10): four tabs (Overview, Apps, Sessions, Alerts) in a floating bar above the system bar; one highlight slides to the chosen tab, and the bar tucks away while scrolling down. Overview holds everything at a glance (status sentence, four readings in one panel, memory bar, apps, sessions, latest alerts), each section leading to its tab. Every screen pulls to refresh; "Server down" (no connection within 8 s) is its own screen, and a stale reading is dimmed under a banner.
- Phone motion: tabs fade through (300 ms); values roll in when they change; the Live light sends out one ring per fresh reading (the Pi's heartbeat) and stops when the server is down; each app's slice of the memory bar grows or shrinks with a stable colour; buttons cross-fade to a spinner. The system "remove animations" setting turns all of it into instant changes.
- Widgets (read-only key, `/api/widget`): Android home-screen widget (`mobile/android/.../HomelabWidget.kt`, 4 x 3 cells); the Pulse Rainmeter card (2x2, stacked with To Do) and strip (4x1) and the LiveWall lock-screen widget live in their own projects.

## Motion (web)
Motion only explains a change (expo ease-out throughout):
- The nav highlight slides to the page you chose (320 ms).
- A page arrives with a short fade and 6 px rise (260 ms); the overview staggers its sections once per visit.
- A value that changes (status sentence, readings) rolls in with a slight blur (380 ms).
- The memory bar grows and shrinks per app (600 ms).
- Otherwise: press feedback, a spinner while an action runs, a pulsing ring on a dot while something is starting or the server is unreachable, and a short reveal for logs and confirmations.

`prefers-reduced-motion` removes all of the movement and keeps the feedback (states, spinners, a static ring).

## Login screen (web)
Revised 2026-12-10 at Archit's request ("crazy"): a safe dial (`web/components/Dial.tsx`). Each typed character turns the tick ring one notch, the text ring turns the other way, and a bolt slides home (16 bolts). Checking spins both rings; a wrong password flashes the bolts red and shakes the dial; success turns them green, retracts them and swaps the lock for an open one. The dial is decorative (`aria-hidden`); a hidden h1, the password field, the show/hide button, a polite status line ("Type your password") and a separate alert for errors carry the meaning. Typing clears the error; success holds 500 ms before the dashboard. Reduced motion removes all movement. The text on the ring says what this is: Tailscale only.

