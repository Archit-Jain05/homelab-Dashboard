import type React from "react"
import { useEffect, useState } from "react"
import { LOGO_MATRIX, LOGO_PIECES } from "@/lib/logoPaths"

// The A logo as a circuit board: traces grow outward from it, pulses of light run back in along them and light its
// pieces one by one, then it glows and the traces dim to a faint circuit around it. Nothing else is on the screen.
// Coordinates are in a 400 x 300 box with the logo in the middle; each trace starts at the logo and ends at a pad.
const TRACES: [string, [number, number]][] = [
  ["M138 205 H100 L80 185 H40", [40, 185]],
  ["M146 175 H110 V150 H60 L45 135", [45, 135]],
  ["M152 140 H120 L100 120 H70 V95", [70, 95]],
  ["M165 105 H140 L125 90 H95 V60 H70", [70, 60]],
  ["M175 90 V60 H150 L135 45 H100", [100, 45]],
  ["M188 84 V58 H168 L155 45", [155, 45]],
  ["M200 80 V40 H230 L245 25", [245, 25]],
  ["M224 105 H255 L270 90 H310 V70 H335", [335, 70]],
  ["M236 135 H270 V160 H320 L335 175", [335, 175]],
  ["M246 165 H280 L295 180 H340 V210 H360", [360, 210]],
  ["M256 195 H290 V225 H330", [330, 225]],
  ["M252 212 H275 L290 227 H300 V255 H270", [270, 255]],
  ["M165 218 V250 H140 L125 265", [125, 265]],
  ["M200 218 V262 H235", [235, 262]],
]
const LOGO_SCALE = 0.21
const LOGO_AT = `translate(${200 - 313 * LOGO_SCALE} ${150 - 312.5 * LOGO_SCALE}) scale(${LOGO_SCALE})`
const SHOW_MS = 3000
const FADE_MS = 600

const at = (i: number): React.CSSProperties => ({ ["--i" as string]: i })

/**
 * Opening screen: the logo drawn as a circuit board, then the screen lifts.
 * `onLift` fires as it starts to fade, so the hero's own intro can begin underneath.
 */
export function Loader({ onLift, onGone }: { onLift: () => void; onGone: () => void }) {
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const total = reduced ? 300 : SHOW_MS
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
      <svg className="board w-[min(520px,92vw)] overflow-visible" viewBox="0 0 400 300" aria-hidden="true">
        <g className="traces">
          {TRACES.map(([d], i) => (
            <path key={i} className="trace" d={d} pathLength={1} style={at(i)} />
          ))}
          {TRACES.map(([, [x, y]], i) => (
            <circle key={i} className="pad" cx={x} cy={y} r="3.2" style={at(i)} />
          ))}
          {TRACES.map(([d], i) => (
            <path key={i} className="pulse" d={d} pathLength={1} style={at(i)} />
          ))}
        </g>
        <g transform={LOGO_AT} className="logo-glow">
          <g transform={LOGO_MATRIX}>
            {LOGO_PIECES.map((d, i) => (
              <path key={i} className="shard" d={d} style={at(i)} />
            ))}
          </g>
        </g>
      </svg>
    </div>
  )
}
