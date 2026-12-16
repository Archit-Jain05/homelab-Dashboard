import { useEffect, useState } from "react"

export type Tab = "overview" | "releases" | "install" | "privacy"
export type Route =
  | { name: "home" }
  | { name: "apps" }
  | { name: "app"; slug: string; tab: Tab }
  | { name: "releases" }
  | { name: "help" }
  | { name: "verify" }
  | { name: "about" }
  | { name: "contact" }

const TABS: Tab[] = ["overview", "releases", "install", "privacy"]

function parse(hash: string): Route | null {
  if (hash === "" || hash === "#" || hash === "#/") return { name: "home" }
  if (!hash.startsWith("#/")) return null // an in-page anchor: the page stays where it is
  const [a, b, c] = hash.slice(2).split("/")
  if (a === "app" && b) return { name: "app", slug: decodeURIComponent(b), tab: TABS.find((t) => t === c) ?? "overview" }
  if (a === "apps" || a === "releases" || a === "help" || a === "verify" || a === "about" || a === "contact") return { name: a }
  return { name: "home" }
}

/** Hash routes (#/app/pocketdesk/releases) so the static server needs no rewrite rules. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parse(window.location.hash) ?? { name: "home" })
  useEffect(() => {
    const on = () => {
      const r = parse(window.location.hash)
      if (r) setRoute(r)
    }
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  return route
}

/** Each page names itself in the browser tab. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · Apps by Archit Jain` : "Apps by Archit Jain"
    return () => {
      document.title = "Apps by Archit Jain"
    }
  }, [title])
}
