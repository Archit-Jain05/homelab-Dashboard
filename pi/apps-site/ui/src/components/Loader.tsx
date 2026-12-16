import { useEffect, useState } from "react"

// The word "Apps" written by a pen: each stroke draws in its turn (at) for its share (for) of the writing time.
const PEN = [
  { d: "M28 142 C46 104 62 52 78 24 C92 56 110 108 128 142", at: 0, for: 0.2 },
  { d: "M48 102 C68 96 94 97 112 101", at: 0.2, for: 0.08 },
  { d: "M156 74 L156 166", at: 0.3, for: 0.13 },
  { d: "M156 92 C178 62 224 70 224 104 C224 134 182 142 156 116", at: 0.43, for: 0.15 },
  { d: "M234 74 L234 166", at: 0.58, for: 0.12 },
  { d: "M234 92 C256 62 302 70 302 104 C302 134 260 142 234 116", at: 0.7, for: 0.15 },
  { d: "M366 90 C352 68 318 76 322 96 C326 114 364 110 364 130 C364 150 328 154 316 132", at: 0.85, for: 0.15 },
]
const WRITE_MS = 2200
const HOLD_MS = 500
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
          {PEN.map((s, i) => (
            <path key={i} d={s.d} pathLength={1} style={{ ["--at" as string]: s.at, ["--for" as string]: s.for }} />
          ))}
        </svg>
        <p className="font-serif text-lg italic text-ink-2" style={{ animation: "rise .8s ease 1.6s both" }}>
          by Archit Jain
        </p>
      </div>
    </div>
  )
}
