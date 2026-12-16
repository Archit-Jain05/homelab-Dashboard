import { useEffect, useState } from "react"

export type Route = { name: "home" } | { name: "apps" } | { name: "app"; slug: string }

function parse(hash: string): Route | null {
  if (hash === "" || hash === "#" || hash === "#/") return { name: "home" }
  if (!hash.startsWith("#/")) return null // an in-page anchor: the page stays where it is
  const [a, b] = hash.slice(2).split("/")
  if (a === "apps") return { name: "apps" }
  if (a === "app" && b) return { name: "app", slug: decodeURIComponent(b) }
  return { name: "home" }
}

/** Hash routes (#/app/pocketdesk) so the static server needs no rewrite rules. */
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
