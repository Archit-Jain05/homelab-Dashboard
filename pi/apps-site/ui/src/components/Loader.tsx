import type React from "react"
import { useEffect, useState } from "react"

import { LOGO_MATRIX, LOGO_PIECES } from "@/lib/logoPaths"

// "Apps" with the logo as its A, as on the portfolio: the logo's pieces fly in and assemble, a glow runs through it,
// then a pen writes "pps" beside it. Each pen stroke draws in its turn (at) for its share (for) of the writing time.
const PEN = [
  { d: "M156 74 L156 166", at: 0.5, for: 0.1 },
  { d: "M156 92 C178 62 224 70 224 104 C224 134 182 142 156 116", at: 0.6, for: 0.12 },
  { d: "M234 74 L234 166", at: 0.72, for: 0.09 },
  { d: "M234 92 C256 62 302 70 302 104 C302 134 260 142 234 116", at: 0.81, for: 0.12 },
  { d: "M366 90 C352 68 318 76 322 96 C326 114 364 110 364 130 C364 150 328 154 316 132", at: 0.9, for: 0.1 },
]
// The logo (a 626 box) is scaled to the capital's height and centred where the old handwritten A stood.
const LOGO_SCALE = 0.19
const LOGO_AT = `translate(${75 - 313 * LOGO_SCALE} ${83 - 312.5 * LOGO_SCALE}) scale(${LOGO_SCALE})`
// where each piece starts: scattered, a little above, turned; the same every time
const scatter = (i: number) => ({
  "--dx": `${(((i * 37) % 11) - 5) * 16}px`,
  "--dy": `${(((i * 53) % 9) - 4) * 14 - 34}px`,
  "--r": `${(((i * 29) % 13) - 6) * 7}deg`,
  "--i": i,
})
const WRITE_MS = 2200
const HOLD_MS = 850
const FADE_MS = 600

/**
 * Opening screen: "Apps" writes itself in white on black, a printed line follows, then the screen lifts.
 * `onLift` fires as it starts to fade, so the hero's own intro can begin underneath.
 */
export function Loader({ onLift, onGone }: { onLift: () => void; onGone: () => void }) {
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const total = reduced ? 300 : WRITE_MS + HOLD_MS
    document.documentElement.style.overflow = "hidden"
    const lift = setTimeout(() => {
      setFading(true)
      onLift()
    }, total)
    const gone = setTimeout(() => {
      document.documentElement.style.overflow = ""
      onGone()
    }, total + FADE_MS)
    return () => {
      clearTimeout(lift)
      clearTimeout(gone)
      document.documentElement.style.overflow = ""
    }
  }, [onLift, onGone])

  return (
    <div
      role="status"
      aria-label="Loading"
      className="fixed inset-0 z-50 grid place-items-center bg-black"
      style={{ opacity: fading ? 0 : 1, transition: `opacity ${FADE_MS}ms ease`, pointerEvents: fading ? "none" : "auto" }}
    >
      <div className="grid justify-items-center gap-5">
        <svg
          className="pen w-[min(380px,78vw)] overflow-visible text-white"
          style={{ ["--write" as string]: WRITE_MS / 1000 + "s" }}
          viewBox="0 0 400 190"
          aria-hidden="true"
        >
          <g transform={LOGO_AT} className="logo-glow">
            <g transform={LOGO_MATRIX}>
              {LOGO_PIECES.map((d, i) => (
                <g key={i} className="shard" style={scatter(i) as React.CSSProperties}>
                  <path d={d} fill="currentColor" stroke="none" />
                </g>
              ))}
            </g>
          </g>
          {PEN.map((s, i) => (
            <path key={i} className="nib" d={s.d} pathLength={1} style={{ ["--at" as string]: s.at, ["--for" as string]: s.for }} />
          ))}
        </svg>
        <p className="font-serif text-lg italic text-ink-2" style={{ animation: "rise .8s ease 1.9s both" }}>
          by Archit Jain
        </p>
      </div>
    </div>
  )
}
