// Web-only wording for the overview. Kept out of homelab.ts, which mirrors the phone app's homelab.dart.
import { memory, type Snapshot } from "./homelab";

/** Bytes a second in words: "820 B/s", "182 kB/s", "1.4 MB/s", "18 MB/s". */
export function rate(bps: number) {
  if (bps < 999.5) return `${Math.max(0, Math.round(bps))} B/s`;
  if (bps < 999_500) return `${Math.round(bps / 1000)} kB/s`;
  return bps < 9_950_000 ? `${(bps / 1e6).toFixed(1)} MB/s` : `${Math.round(bps / 1e6)} MB/s`;
}

/** The 1-minute load as a share of all cores: 0.42 on 4 cores is 11%. Above 100% means work is queueing. */
export const loadPct = (load: number, cpus: number) => Math.round((load / Math.max(1, cpus)) * 100);

/** "dash.cloudflare.com" from a full address; the address itself if it isn't one. */
export function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** Services whose stop is worth a line in the status sentence (file sharing may be off on purpose). */
export const CRITICAL: Record<string, string> = { cloudflared: "the Cloudflare tunnel", docker: "Docker", ssh: "SSH" };
