import { Lock, LockOpen } from "lucide-react";

export type DialState = "idle" | "busy" | "error" | "open";

const BOLTS = 16;
const TICKS = 72;
const TEXT = "HOMELAB · TAILSCALE ONLY · NOTHING ELSE GETS IN · ".repeat(2);
const polar = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  const round = (n: number) => Math.round(n * 100) / 100; // server and browser must print identical numbers
  return [round(160 + r * Math.cos(a)), round(160 + r * Math.sin(a))] as const;
};

/** A safe dial that turns one notch per typed character; a bolt slides home for each of the first 16. Decorative only. */
export default function Dial({ length, state }: { length: number; state: DialState }) {
  return (
    <svg viewBox="0 0 320 320" aria-hidden className="dial block w-full" data-state={state}>
      <defs>
        <path id="dial-text" d="M160,160 m-148,0 a148,148 0 1,1 296,0 a148,148 0 1,1 -296,0" fill="none" />
      </defs>

      <g className="dial-turn dial-enter" style={{ transform: `rotate(${-length * 15 * 0.5}deg)` }}>
        <g className="dial-spin-slow">
          <text className="dial-text" textLength={930} lengthAdjust="spacing">
            <textPath href="#dial-text">{TEXT}</textPath>
          </text>
        </g>
      </g>

      <g className="dial-turn dial-enter" style={{ transform: `rotate(${length * 15}deg)` }}>
        <g className="dial-spin">
          {Array.from({ length: TICKS }, (_, i) => {
            const long = i % 6 === 0;
            const [x1, y1] = polar((360 / TICKS) * i, long ? 112 : 118);
            const [x2, y2] = polar((360 / TICKS) * i, 128);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={long ? "dial-tick-major" : "dial-tick"} />;
          })}
        </g>
      </g>

      <circle cx="160" cy="160" r="100" className="dial-rim" />
      {Array.from({ length: BOLTS }, (_, i) => {
        const [x1, y1] = polar((360 / BOLTS) * i, 70);
        const [x2, y2] = polar((360 / BOLTS) * i, 92);
        const on = i < length;
        return (
          <g key={i}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="bolt-slot" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} className="bolt" data-on={on} style={{ transitionDelay: state === "open" ? `${i * 22}ms` : "0ms" }} />
          </g>
        );
      })}

      <circle cx="160" cy="160" r="54" className="dial-hub" />
      {state === "open" ? <LockOpen x={142} y={142} width={36} height={36} className="dial-icon" /> : <Lock x={142} y={142} width={36} height={36} className="dial-icon" />}
    </svg>
  );
}
