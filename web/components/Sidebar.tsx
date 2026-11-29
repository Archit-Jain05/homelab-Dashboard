import { Bell, Box, Database, ExternalLink, LayoutGrid, LogOut, Server, SquareTerminal, type LucideIcon } from "lucide-react";

type Item = { label: string; href: string; icon: LucideIcon; badge?: number; active?: boolean };

type Props = { apps: number; alerts: number; links: { label: string; href: string }[]; onLogout: () => void };

export default function Sidebar({ apps, alerts, links, onLogout }: Props) {
  const groups: { title: string; items: Item[] }[] = [
    { title: "Overview", items: [{ label: "Dashboard", href: "#top", icon: LayoutGrid, active: true }] },
    {
      title: "Server",
      items: [
        { label: "Apps", href: "#apps", icon: Box, badge: apps },
        { label: "Claude sessions", href: "#sessions", icon: SquareTerminal },
        { label: "Backups", href: "#backup", icon: Database },
      ],
    },
    { title: "Activity", items: [{ label: "Alerts", href: "#alerts", icon: Bell, badge: alerts }] },
  ];
  return (
    <nav
      aria-label="Main"
      className="flex max-w-full shrink-0 grow basis-[260px] flex-col gap-1 border-r border-line bg-side px-[18px] pt-[22px] pb-8"
      style={{ backgroundImage: "radial-gradient(520px 340px at 10% -4%, rgba(150,150,215,.30), rgba(60,60,90,.10) 55%, transparent 100%)" }}
    >
      <div className="flex items-center gap-3 border-b border-edge/70 px-1.5 pb-5">
        <Server size={28} strokeWidth={1.6} aria-hidden />
        <div>
          <div className="text-[15px] font-semibold">homelab</div>
          <div className="text-xs text-muted">Raspberry Pi 4</div>
        </div>
      </div>
      <p className="px-1.5 pt-5 pb-3 text-[26px] leading-tight font-semibold">
        Welcome
        <br />
        back, Archit
      </p>
      {groups.map((g) => (
        <div key={g.title} className="flex flex-col gap-1">
          <div className="px-1.5 pt-3 pb-1 text-xs text-muted">{g.title}</div>
          {g.items.map(({ label, href, icon: Icon, badge, active }) => (
            <a
              key={label}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl border px-3 ${active ? "border-edge bg-linear-to-r from-[#24242c] to-[#131317] font-medium" : "border-transparent text-[#b4b4c0]"}`}
            >
              <Icon size={18} strokeWidth={1.7} aria-hidden />
              <span className="flex-1">{label}</span>
              {badge !== undefined && <span className="rounded-md bg-raised px-2 text-xs">{badge}</span>}
              {active && <span aria-hidden className="h-[18px] w-[3px] rounded-sm bg-white" />}
            </a>
          ))}
        </div>
      ))}
      <div className="flex flex-col gap-1">
        <div className="px-1.5 pt-3 pb-1 text-xs text-muted">Open</div>
        {links.map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-[#b4b4c0]">
            <ExternalLink size={18} strokeWidth={1.7} aria-hidden />
            {l.label}
          </a>
        ))}
        <button type="button" onClick={onLogout} className="mt-3 flex min-h-11 items-center gap-3 rounded-xl px-3 text-[#b4b4c0]">
          <LogOut size={18} strokeWidth={1.7} aria-hidden />
          Log out
        </button>
      </div>
    </nav>
  );
}
