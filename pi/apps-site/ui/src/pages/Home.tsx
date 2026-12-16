import { lazy, Suspense, useMemo } from "react"
import { type App } from "@/lib/apps"
import logo from "@/assets/logo-a.svg"
import sky from "@/assets/sky.webp" // its name carries a content hash, so a new sky is never served from a cache
import { AppCarousel } from "@/components/AppCarousel"
import { Guide } from "@/components/Guide"
import { HomeSections, Reach } from "@/components/HomeSections"

// three.js is the heavy part: it loads on its own, after the page's text.
const Hero = lazy(() => import("@/components/ui/halo-ring-hero"))

/** One card list for the ring: the apps take turns, so no two neighbours are the same app. */
function ringCards(apps: App[]) {
  const lists = apps.map((a) => a.cards).filter((c) => c.length)
  const out: string[] = []
  for (let i = 0; out.length < 20 && lists.length; i++) for (const l of lists) if (out.length < 20) out.push(l[i % l.length])
  return out
}

export function Home({ apps, intro, play }: { apps: App[]; intro: boolean; play: boolean }) {
  const cards = useMemo(() => ringCards(apps), [apps])
  const stats = useMemo(
    () => [
      { value: apps.length, label: "Apps" },
      { value: new Set(apps.flatMap((a) => a.platforms)).size, label: "Platforms" },
      { value: apps.reduce((n, a) => n + a.history.length + 1, 0), label: "Releases" },
    ],
    [apps],
  )

  return (
    <>
      {intro && cards.length > 2 && (
        <Suspense fallback={<div style={{ height: "100svh" }} />}>
          <Hero
            name="Apps"
            nameSuffix=" by Archit"
            cards={cards}
            sky={sky}
            play={play}
            nav={false}
            markImage={logo}
            loadingLabel="Loading apps"
            links={[
              { label: "Apps", href: "#apps-section" },
              { label: "Install", href: "#install" },
              { label: "GitHub", href: "https://github.com/Archit-Jain05" },
            ]}
            headline={[
              [{ text: "Tools I built for my " }, { text: "phone", underline: true }, { text: ", my " }, { text: "desktop", underline: true }],
              [{ text: "and my " }, { text: "home server", underline: true }, { text: ". Free to download." }],
            ]}
            stats={stats}
          />
        </Suspense>
      )}

      <main>
        <section id="apps-section" aria-labelledby="pick" className={"pb-16 md:pb-24 " + (intro ? "pt-16 md:pt-24" : "pt-28 md:pt-36")}>
          <div className="mx-auto mb-8 max-w-6xl px-5 md:px-10">
            <h2 id="pick" className="text-3xl font-semibold tracking-tight md:text-5xl">
              Choose an app
            </h2>
            <p className="mt-3 max-w-xl text-ink-2">Open one to see what it does, what changed in the latest release, and to download it.</p>
            <p className="mt-4"><a href="#/apps" className="text-sm underline hover:text-white">See all apps, with search and filters</a></p>
          </div>
          <div className="mx-auto max-w-[1400px]">
            <AppCarousel apps={apps} />
          </div>
        </section>

        <HomeSections apps={apps} />
        <Guide />
        <Reach />
      </main>
    </>
  )
}
