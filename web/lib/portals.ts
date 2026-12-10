import type { Portal } from "./homelab";

/** Management sites shown on the dashboard and the phone app (served in /api/snapshot, so both use this one list).
 *  Generic addresses only: nothing account-specific or private goes in the repo. */
export const PORTALS: Portal[] = [
  { id: "cloudflare", name: "Cloudflare", url: "https://dash.cloudflare.com", group: "Network" },
  { id: "zerotrust", name: "Zero Trust", url: "https://one.dash.cloudflare.com", group: "Network" },
  { id: "tailscale", name: "Tailscale", url: "https://login.tailscale.com/admin/machines", group: "Network" },
  { id: "vercel", name: "Vercel", url: "https://vercel.com/dashboard", group: "Cloud" },
  { id: "neon", name: "Neon", url: "https://console.neon.tech", group: "Cloud" },
  { id: "github", name: "GitHub", url: "https://github.com", group: "Code" },
  { id: "claude", name: "Claude usage", url: "https://claude.ai/settings/usage", group: "Code" },
  { id: "playconsole", name: "Play Console", url: "https://play.google.com/console", group: "Code" },
];

/** Portals by group, groups in the order they first appear. */
export function groupPortals(list: Portal[]) {
  const groups = new Map<string, Portal[]>();
  for (const p of list) groups.set(p.group, [...(groups.get(p.group) ?? []), p]);
  return [...groups].map(([group, items]) => ({ group, items }));
}
