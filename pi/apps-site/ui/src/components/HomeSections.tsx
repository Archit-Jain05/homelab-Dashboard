import { BadgeCheck, Gauge, Hammer, Monitor, Server, ShieldCheck, Smartphone, SquareStack } from "lucide-react"
import { type App, day, releaseUrl, releasesOf } from "@/lib/apps"
import { Chip, OUTLINE, PRIMARY } from "@/components/bits"

const WRAP = "mx-auto max-w-6xl px-5 md:px-10"
const H2 = "text-3xl font-semibold tracking-tight md:text-5xl"

const shot = (apps: App[], slug: string, i = 0) => apps.find((a) => a.slug === slug)?.screens[i]

/** The apps that belong to a tile, as small links. */
function AppLinks({ apps, slugs }: { apps: App[]; slugs: string[] }) {
  return (
    <p className="mt-4 flex flex-wrap gap-2">
      {slugs.map((s) => {
        const a = apps.find((x) => x.slug === s)
        return (
          a && (
            <a key={s} href={`#/app/${s}`} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-line px-3 text-sm text-ink-2 transition-colors hover:border-line-strong hover:text-white">
              <img src={a.icon} alt="" width={20} height={20} loading="lazy" className="size-5 rounded-md object-cover" />
              {a.name}
            </a>
          )
        )
      })}
    </p>
  )
}

const TILE = "relative overflow-hidden rounded-3xl border border-line bg-well p-6 md:p-8"

/** What I make: four kinds of app, in tiles of different shapes, each with a picture of the real thing. */
function WhatIMake({ apps }: { apps: App[] }) {
  const phone = shot(apps, "homelab")
  const win = shot(apps, "livewall")
  const widgets = shot(apps, "pulse")
  return (
    <section id="what" aria-labelledby="what-h" className="border-t border-line py-16 md:py-24">
      <div className={WRAP}>
        <h2 id="what-h" className={H2}>
          Software for the devices I use every day
        </h2>
        <p className="mt-4 max-w-2xl text-lg text-ink-2">
          I'm Archit Jain. I build small, focused tools for my phone, my PC and my home server, mostly because I wanted them to exist. Each one is free, has its source on GitHub and says plainly what it does with your data.
        </p>

        <div className="mt-12 grid gap-4 lg:grid-cols-12">
          <article className={TILE + " flex min-h-[30rem] flex-col lg:col-span-5 lg:row-span-2"}>
            <Smartphone className="size-6 text-ink-3" aria-hidden="true" />
            <h3 className="mt-4 text-2xl font-semibold tracking-tight">Apps for the phone</h3>
            <p className="mt-2 max-w-md text-ink-2">
              Android apps that reach out to something of mine. PocketDesk turns a spare phone into a control deck for my laptop; Homelab runs my home server from wherever I am.
            </p>
            <AppLinks apps={apps} slugs={["pocketdesk", "homelab"]} />
            {phone && (
              <img
                src={phone.src}
                alt={phone.alt}
                width={phone.w}
                height={phone.h}
                loading="lazy"
                className="mx-auto mt-auto w-[min(72%,17rem)] translate-y-10 rounded-t-3xl border border-b-0 border-line pt-0"
              />
            )}
          </article>

          <article className={TILE + " grid gap-6 lg:col-span-7 md:grid-cols-2 md:items-center"}>
            <div>
              <Monitor className="size-6 text-ink-3" aria-hidden="true" />
              <h3 className="mt-4 text-2xl font-semibold tracking-tight">Programs for the PC</h3>
              <p className="mt-2 text-ink-2">
                LiveWall puts a video behind the desktop and on the lock screen. PocketDesk's Desk program sits in the tray and lets the phone drive the laptop.
              </p>
              <AppLinks apps={apps} slugs={["livewall", "pocketdesk"]} />
            </div>
            {win && <img src={win.src} alt={win.alt} width={win.w} height={win.h} loading="lazy" className="w-full rounded-2xl border border-line" />}
          </article>

          <article className={TILE + " lg:col-span-4"}>
            <SquareStack className="size-6 text-ink-3" aria-hidden="true" />
            <h3 className="mt-4 text-2xl font-semibold tracking-tight">Widgets for the desktop</h3>
            <p className="mt-2 text-ink-2">Pulse is a set of black-glass Rainmeter cards: CPU, memory, weather, the calendar, what's playing, and the state of my home server.</p>
            <AppLinks apps={apps} slugs={["pulse"]} />
            {widgets && <img src={widgets.src} alt={widgets.alt} width={widgets.w} height={widgets.h} loading="lazy" className="mt-5 w-full rounded-2xl border border-line" />}
          </article>

          <article className={TILE + " flex flex-col lg:col-span-3"}>
            <Server className="size-6 text-ink-3" aria-hidden="true" />
            <h3 className="mt-4 text-2xl font-semibold tracking-tight">A server of my own</h3>
            <p className="mt-2 text-ink-2">Homelab is the phone app for the Raspberry Pi 4 at home that runs my own apps and files. The page you're on is served from it too.</p>
            <a href="#/about" className="mt-auto pt-6 text-sm underline hover:text-white">
              How this site works
            </a>
          </article>
        </div>
      </div>
    </section>
  )
}

const PRINCIPLES = [
  { icon: Hammer, title: "Built for my own use first", text: "Every app began as something I wanted on my own devices. If it's useful to you too, that's a bonus." },
  { icon: Gauge, title: "Small and focused", text: "Each does a few things well and stays light: Pulse idles at near-zero CPU, and LiveWall's lock screen service waits using about 6 MB while you're signed in." },
  { icon: ShieldCheck, title: "Private by default", text: "No ads. Each app's Privacy page lists every service it contacts and what it sends." },
  { icon: BadgeCheck, title: "Downloads you can check", text: "Every file has a SHA-256 on the Verify page, and older versions stay available." },
]

function Principles() {
  return (
    <section aria-labelledby="how-h" className="border-t border-line py-16 md:py-24">
      <div className={WRAP}>
        <h2 id="how-h" className={H2}>
          How I make them
        </h2>
        <ul className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {PRINCIPLES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="border-t border-line-strong pt-5">
              <Icon className="size-5 text-ink-3" aria-hidden="true" />
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-ink-2">{text}</p>
            </li>
          ))}
        </ul>
        <p className="mt-10 flex flex-wrap gap-3">
          <a href="#/verify" className={OUTLINE}>
            Verify a download
          </a>
          <a href="#/help" className={OUTLINE}>
            Install and help
          </a>
        </p>
      </div>
    </section>
  )
}

/** The newest release of each app, the most recent first. */
function Latest({ apps }: { apps: App[] }) {
  const recent = apps.map((a) => releasesOf(a)[0]).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  return (
    <section aria-labelledby="new-h" className="border-t border-line py-16 md:py-24">
      <div className={WRAP}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="new-h" className={H2}>
            The latest of each
          </h2>
          <a href="#/releases" className="text-sm underline hover:text-white">
            Every release
          </a>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {recent.map((r) => (
            <li key={r.app.slug + r.tag} className="flex flex-col rounded-3xl border border-line p-6">
              <a href={`#/app/${r.app.slug}`} className="flex items-center gap-3">
                <img src={r.app.icon} alt="" width={40} height={40} loading="lazy" className="size-10 rounded-xl bg-bench object-cover" />
                <span className="font-semibold">{r.app.name}</span>
                <span className="font-mono text-sm text-ink-2">{r.version}</span>
              </a>
              <p className="mt-1 text-sm text-ink-3">{day(r.date)}</p>
              <ul className="mt-4 grid list-disc gap-1.5 pl-5 text-ink-2 marker:text-ink-3">
                {r.notes.slice(0, 2).map((n) => (
                  <li key={n} className="line-clamp-3">
                    {n}
                  </li>
                ))}
              </ul>
              <a href={releaseUrl(r)} className="mt-auto pt-5 text-sm underline hover:text-white">
                Read the release
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

const STACK: Record<string, string[]> = {
  pocketdesk: ["Flutter", "Dart", "C#", ".NET"],
  livewall: ["C++", "C#", ".NET", "Inno Setup"],
  pulse: ["Rainmeter", "C#"],
  homelab: ["Flutter", "Dart", "Next.js", "TypeScript", "Python"],
}

/** What each app is made with, one row each. */
function Stack({ apps }: { apps: App[] }) {
  return (
    <section aria-labelledby="stack-h" className="border-t border-line py-16 md:py-24">
      <div className={WRAP}>
        <h2 id="stack-h" className={H2}>
          What they're made with
        </h2>
        <p className="mt-4 max-w-2xl text-ink-2">Different jobs call for different tools.</p>
        <ul className="mt-10 divide-y divide-line rounded-3xl border border-line">
          {apps.map((a) => (
            <li key={a.slug} className="grid items-center gap-4 p-5 sm:grid-cols-[14rem_minmax(0,1fr)_auto] md:p-6">
              <a href={`#/app/${a.slug}`} className="flex items-center gap-3">
                <img src={a.icon} alt="" width={40} height={40} loading="lazy" className="size-10 rounded-xl bg-bench object-cover" />
                <span className="font-semibold">{a.name}</span>
              </a>
              <p className="flex flex-wrap gap-2">
                {(STACK[a.slug] ?? []).map((t) => (
                  <Chip key={t}>{t}</Chip>
                ))}
              </p>
              <a href={a.source} className="text-sm text-ink-3 underline hover:text-white">
                Source
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** The last word before the install guide: where to go with a problem or an idea. */
function Reach() {
  return (
    <section aria-labelledby="reach-h" className="border-t border-line py-16 md:py-24">
      <div className={WRAP}>
        <div className="rounded-3xl border border-line bg-gradient-to-br from-burgundy/30 via-well to-well p-8 md:p-12">
          <h2 id="reach-h" className={H2 + " max-w-2xl"}>
            Something not working, or an idea for an app?
          </h2>
          <p className="mt-4 max-w-xl text-lg text-ink-2">Tell me on GitHub. Reports are public, so the answer helps the next person too.</p>
          <p className="mt-8 flex flex-wrap gap-3">
            <a href="#/contact" className={PRIMARY + " min-h-12 px-7"}>
              Contact me
            </a>
            <a href="https://github.com/Archit-Jain05" className={OUTLINE + " min-h-12 px-6"}>
              GitHub profile
            </a>
          </p>
        </div>
      </div>
    </section>
  )
}

/** Everything on the home page below the carousel and above the install guide. */
export function HomeSections({ apps }: { apps: App[] }) {
  return (
    <>
      <WhatIMake apps={apps} />
      <Principles />
      <Latest apps={apps} />
      <Stack apps={apps} />
    </>
  )
}

export { Reach }
