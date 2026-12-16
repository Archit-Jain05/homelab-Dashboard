import { ArrowLeft } from "lucide-react"
import type { Route } from "@/lib/route"

const LINK = "rounded-full px-3.5 py-2 text-sm text-ink-2 transition-colors hover:bg-white/10 hover:text-white"

/** The floating pill: always at the top, over whatever scrolls beneath it. */
export function SiteHeader({ route }: { route: Route }) {
  const home = route.name === "home"

  return (
    <header
      className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3 sm:top-4"
    >
      <nav
        aria-label="Primary"
        className="pointer-events-auto flex w-full items-center gap-0.5 rounded-full sm:w-[80vw] border border-line bg-black/65 p-1.5 pl-2 shadow-[0_8px_30px_rgb(0_0_0/0.45)] backdrop-blur-md"
      >
        <a href="#/" className="whitespace-nowrap rounded-full px-3 py-2 font-serif text-base text-white">
          Apps <span className="text-ink-3">by Archit.</span>
        </a>
        <span className="mr-auto" aria-hidden="true" />
        {route.name === "app" ? (
          <a href="#/apps" className={LINK + " inline-flex items-center gap-1.5"}>
            <ArrowLeft className="size-4" /> <span className="hidden sm:inline">All apps</span>
            <span className="sm:hidden">Apps</span>
          </a>
        ) : (
          <>
            <a href={home ? "#apps-section" : "#/apps"} className={LINK}>
              Apps
            </a>
            <a href={home ? "#install" : "#/apps"} className={LINK + (home ? "" : " hidden sm:inline-block")}>
              Install
            </a>
          </>
        )}
        <a href="https://github.com/Archit-Jain05" className={LINK + " hidden sm:inline-block"}>
          GitHub
        </a>
      </nav>
    </header>
  )
}
