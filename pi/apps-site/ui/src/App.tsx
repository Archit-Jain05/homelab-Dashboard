import { lazy, Suspense, useCallback, useEffect, useState } from "react"
import { type App as AppData, useApps } from "@/lib/apps"
import { type Route, useRoute } from "@/lib/route"
import { Loader } from "@/components/Loader"
import { SiteHeader } from "@/components/SiteHeader"
import { SiteFooter } from "@/components/SiteFooter"
import { Home } from "@/pages/Home"
import { NotFound } from "@/pages/NotFound"
const AppPage = lazy(() => import("@/pages/AppPage").then((m) => ({ default: m.AppPage })))
const AppReleases = lazy(() => import("@/pages/AppReleases").then((m) => ({ default: m.AppReleases })))
const AppInstall = lazy(() => import("@/pages/AppInstall").then((m) => ({ default: m.AppInstall })))
const AppPrivacy = lazy(() => import("@/pages/AppPrivacy").then((m) => ({ default: m.AppPrivacy })))
const Catalog = lazy(() => import("@/pages/Catalog").then((m) => ({ default: m.Catalog })))
const ReleaseFeed = lazy(() => import("@/pages/ReleaseFeed").then((m) => ({ default: m.ReleaseFeed })))
const Help = lazy(() => import("@/pages/Help").then((m) => ({ default: m.Help })))
const Verify = lazy(() => import("@/pages/Verify").then((m) => ({ default: m.Verify })))
const Contact = lazy(() => import("@/pages/Contact").then((m) => ({ default: m.Contact })))
const About = lazy(() => import("@/pages/About").then((m) => ({ default: m.About })))

// Fetch the hero (three.js) while the loader writes, so it is ready when the loader lifts.
if (window.location.hash === "" || window.location.hash === "#/") void import("@/components/ui/halo-ring-hero")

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

  const where = route.name === "app" ? `app/${route.slug}/${route.tab}` : route.name
  useEffect(() => {
    if (route.name !== "home") window.scrollTo(0, 0)
  }, [where, route.name])

  if (failed) return <p className="p-8 text-ink-2">The app list could not be loaded. The downloads are on GitHub: github.com/Archit-Jain05</p>

  return (
    <>
      {loading && <Loader onLift={onLift} onGone={onGone} />}
      {apps && <SiteHeader route={route} />}
      {!apps ? null : (
        <Suspense fallback={<div style={{ minHeight: "60svh" }} />}>
          <Body route={route} apps={apps} intro={route.name === "home" && !introDone} play={lifted} />
        </Suspense>
      )}
      {apps && <SiteFooter apps={apps} />}
    </>
  )
}

function Body({ route, apps, intro, play }: { route: Route; apps: AppData[]; intro: boolean; play: boolean }) {
  switch (route.name) {
    case "apps":
      return <Catalog apps={apps} />
    case "releases":
      return <ReleaseFeed apps={apps} />
    case "help":
      return <Help />
    case "verify":
      return <Verify apps={apps} />
    case "about":
      return <About apps={apps} />
    case "contact":
      return <Contact apps={apps} />
    case "app": {
      const app = apps.find((a) => a.slug === route.slug)
      if (!app) return <NotFound what={`No app called "${route.slug}".`} />
      if (route.tab === "releases") return <AppReleases app={app} />
      if (route.tab === "install") return <AppInstall app={app} />
      if (route.tab === "privacy") return <AppPrivacy app={app} />
      return <AppPage app={app} others={apps.filter((a) => a.slug !== app.slug)} />
    }
    default:
      return <Home apps={apps} intro={intro} play={play} />
  }
}
