import { useCallback, useEffect, useState } from "react"
import { useApps } from "@/lib/apps"
import { useRoute } from "@/lib/route"
import { Loader } from "@/components/Loader"
import { SiteHeader } from "@/components/SiteHeader"
import { SiteFooter } from "@/components/SiteFooter"
import { Home } from "@/pages/Home"
import { AppPage } from "@/pages/AppPage"

// Fetch the hero (three.js) while the loader writes, so it is ready when the loader lifts.
if (!window.location.hash.startsWith("#/app")) void import("@/components/ui/halo-ring-hero")

// The writing plays once per visit, and only when the visit starts on the home page.
let played = false

export function App() {
  const route = useRoute()
  const { apps, failed } = useApps()
  const [loading, setLoading] = useState(() => !played && route.name === "home")
  const [lifted, setLifted] = useState(!loading)
  const onLift = useCallback(() => setLifted(true), [])
  const onGone = useCallback(() => {
    played = true
    setLoading(false)
  }, [])

  // the hero's intro belongs to the first visit to the home page; coming back from an app skips it
  const [introDone, setIntroDone] = useState(false)
  useEffect(() => {
    if (route.name !== "home") setIntroDone(true)
  }, [route.name])

  if (failed) return <p className="p-8 text-ink-2">The app list could not be loaded. The downloads are on GitHub: github.com/Archit-Jain05</p>

  return (
    <>
      {loading && <Loader onLift={onLift} onGone={onGone} />}
      {apps && <SiteHeader route={route} />}
      {!apps ? null : route.name === "app" ? (
        (() => {
          const app = apps.find((a) => a.slug === route.slug)
          return app ? (
            <AppPage app={app} others={apps.filter((a) => a.slug !== app.slug)} />
          ) : (
            <p className="p-8 text-ink-2">
              No app called "{route.slug}". <a className="underline" href="#/apps">See all apps</a>
            </p>
          )
        })()
      ) : (
        <Home apps={apps} intro={route.name === "home" && !introDone} play={lifted} />
      )}
      {apps && <SiteFooter apps={apps} />}
    </>
  )
}
