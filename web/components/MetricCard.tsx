import type { LucideIcon } from "lucide-react";

type Props = {
  title: string;
  note: string;
  label: string;
  value: string;
  pill: string;
  tone: "ok" | "bad" | "warm";
  color: string;
  icon: LucideIcon;
  /** Readings over time, oldest first. Higher is drawn higher. */
  trend: number[];
};

const tones = { ok: "bg-ok-bg text-ok", bad: "bg-bad-bg text-bad", warm: "bg-[#33210d] text-warm" };

export default function MetricCard({ title, note, label, value, pill, tone, color, icon: Icon, trend }: Props) {
  const points = trend.length > 1 ? trend : [trend[0] ?? 0, trend[0] ?? 0]; // history is empty right after a restart
  const max = Math.max(...points);
  const min = Math.min(...points);
  const line = points
    .map((v, i) => `${i ? "L" : "M"}${(i * 300) / (points.length - 1)} ${75 - ((v - min) / (max - min || 1)) * 60}`)
    .join(" ");
  return (
    <section aria-label={title} className="flex flex-col overflow-hidden rounded-[20px] border border-line bg-linear-165 from-[#17171d] to-[#0e0e11]">
      <div className="flex items-center gap-3 px-5 pt-5">
        <span className="flex size-10 items-center justify-center rounded-xl" style={{ color, background: `${color}24` }}>
          <Icon size={20} strokeWidth={1.7} aria-hidden />
        </span>
        <div>
          <div className="text-xs text-muted">{note}</div>
          <h2 className="text-base font-medium">{title}</h2>
        </div>
      </div>
      <div className="relative mt-5 px-5">
        <span aria-hidden className="absolute top-1 left-0 h-[46px] w-0.5" style={{ background: color }} />
        <div className="text-xs text-muted">{label}</div>
        <div className="text-[32px] leading-tight font-semibold">{value}</div>
      </div>
      <div className="px-5 pt-2.5">
        <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs ${tones[tone]}`}>{pill}</span>
      </div>
      <svg viewBox="0 0 300 90" preserveAspectRatio="none" className="mt-2 h-[90px] w-full" aria-hidden>
        <path d={`${line} L300 90 L0 90z`} fill={color} fillOpacity={0.13} />
        <path d={line} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      </svg>
    </section>
  );
}
