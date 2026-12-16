import { useCallback, useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { type App, mb } from "@/lib/apps"

// Lines the row up with the heading above it (a 72rem column, 2.5rem in), and lets the cards run off the right edge.
const EDGE = "max(1.25rem, calc((100vw - 72rem) / 2 + 2.5rem))"

/** A sideways row of app cards: swipe, scroll, or use the arrows. Choosing a card opens that app's page. */
export function AppCarousel({ apps }: { apps: App[] }) {
  const ref = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: false })

  const measure = useCallback(() => {
    const el = ref.current
    if (el) setEdge({ start: el.scrollLeft < 8, end: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 })
  }, [])

  useEffect(() => {
    measure()
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [measure, apps])

  const move = (dir: 1 | -1) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: "smooth" })
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-end gap-2" style={{ paddingInline: EDGE }}>
        {([-1, 1] as const).map((dir) => (
          <button
            key={dir}
            type="button"
            onClick={() => move(dir)}
            disabled={dir === -1 ? edge.start : edge.end}
            aria-label={dir === -1 ? "Previous apps" : "Next apps"}
            className="grid size-11 place-items-center rounded-full border border-line text-ink transition-colors hover:border-line-strong hover:bg-bench disabled:opacity-30 disabled:hover:border-line disabled:hover:bg-transparent"
          >
            {dir === -1 ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
          </button>
        ))}
      </div>
      <ul
        ref={ref}
        onScroll={measure}
        className="strip flex gap-4 pb-2 md:gap-6"
        style={{ paddingInline: EDGE, scrollPaddingInline: EDGE }}
        aria-label="Apps"
      >
        {apps.map((app) => (
          <li key={app.slug} className="w-[min(80vw,340px)] shrink-0">
            <a
              href={`#/app/${app.slug}`}
              className="group relative block aspect-[3/4] overflow-hidden rounded-3xl border border-line bg-well transition-[border-color,transform] duration-300 hover:border-line-strong focus-visible:border-white motion-safe:hover:-translate-y-1"
            >
              {app.cover && (
                <img
                  src={app.cover}
                  alt=""
                  width={432}
                  height={768}
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 size-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-[1.04]"
                />
              )}
              <div className="absolute inset-0 bg-linear-to-t from-black from-0% via-black/70 via-30% to-transparent to-60%" />
              <div className="absolute inset-x-0 bottom-0 grid gap-3 p-5">
                <div className="flex items-center gap-3">
                  <img src={app.icon} alt="" width={48} height={48} className="size-12 rounded-xl bg-bench object-cover" />
                  <div className="min-w-0">
                    <h3 className="truncate text-xl font-semibold leading-tight">{app.name}</h3>
                    <p className="truncate text-sm text-ink-2">{app.tagline}</p>
                  </div>
                </div>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-ink-3">
                  <span>{app.version}</span>
                  <span>{app.platforms.join(" · ")}</span>
                  <span>{mb(app.downloads[0].bytes)}</span>
                </p>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
