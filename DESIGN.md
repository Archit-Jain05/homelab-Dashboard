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

## Rules
- Font: Inter Tight on web (system font on phone for now). Sentence case. Tabular numbers.
- Soft violet-grey glow at the top left only. No other decorative gradients except card depth.
- Radius: cards 18-20, controls 10-14, pills round. Hairline borders, no shadows.
- Targets at least 44 px. A state is always written, never colour alone.
- Icons: Lucide only (web). The phone tabs are text.
- Stop and restart ask for confirmation. Tailscale cannot be stopped from the dashboard.
- Web layout: grouped sidebar, breadcrumb and search, status strip, heading, three metric cards, memory bar, app table, sessions and alerts. Phone: four bottom tabs.
