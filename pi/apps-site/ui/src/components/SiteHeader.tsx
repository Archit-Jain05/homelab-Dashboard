import type { Route } from "@/lib/route"

const LINK = "rounded-full px-3.5 py-2 text-sm text-ink-2 transition-colors hover:bg-white/10 hover:text-white"
const ON = " bg-white/10 text-white"

/** The floating pill: always at the top, over whatever scrolls beneath it. */
export function SiteHeader({ route }: { route: Route }) {
  const home = route.name === "home"
  const item = (name: Route["name"], to: string, label: string, hide = "") => (
    <a href={to} aria-current={route.name === name ? "page" : undefined} className={LINK + (route.name === name ? ON : "") + hide}>
      {label}
    </a>
  )

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-40 flex justify-center px-3 sm:top-4">
      <nav
        aria-label="Primary"
        className="pointer-events-auto flex w-full items-center gap-0.5 rounded-full border border-line bg-black/65 p-1.5 pl-2 shadow-[0_8px_30px_rgb(0_0_0/0.45)] backdrop-blur-md sm:w-[80vw]"
      >
        <a href="#/" className="whitespace-nowrap rounded-full px-3 py-2 font-serif text-base text-white">
          Apps <span className="text-ink-3">by Archit.</span>
        </a>
        <span className="mr-auto" aria-hidden="true" />
        {/* on the home page "Apps" scrolls to the carousel; elsewhere it opens the catalogue */}
        {home ? (
          <a href="#apps-section" className={LINK}>
            Apps
          </a>
        ) : (
          item(route.name === "app" ? "app" : "apps", "#/apps", "Apps")
        )}
        {item("releases", "#/releases", "Releases")}
        {item("help", "#/help", "Help")}
        {item("about", "#/about", "About", " hidden sm:inline-block")}
        {item("contact", "#/contact", "Contact", " hidden sm:inline-block")}
        <a href="https://github.com/Archit-Jain05" className={LINK + " hidden lg:inline-block"}>
          GitHub
        </a>
      </nav>
    </header>
  )
}
