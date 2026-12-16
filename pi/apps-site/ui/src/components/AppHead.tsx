import { Download as DownloadIcon, ExternalLink } from "lucide-react"
import { type App, bestDownload, href, releasesOf } from "@/lib/apps"
import type { Tab } from "@/lib/route"
import { OUTLINE, PRIMARY } from "@/components/bits"

const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["releases", "Releases"],
  ["install", "Install"],
  ["privacy", "Privacy"],
]

/** Who the app is, its main download, and the tabs that lead to its other pages. Every page of an app starts with it. */
export function AppHead({ app, tab }: { app: App; tab: Tab }) {
  const main = bestDownload(app)
  const count = releasesOf(app).length
  return (
    <header>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
        <img src={app.icon} alt="" width={112} height={112} className="size-24 rounded-[1.4rem] bg-bench object-cover sm:size-28" />
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">{app.name}</h1>
          <p className="mt-1 text-ink-2">{app.tagline}</p>
          <p className="mt-1 text-sm text-ink-3">Archit Jain · {app.category}</p>
        </div>
      </div>
      <div className="mt-7 flex flex-wrap items-center gap-3">
        <a href={href(main)} className={PRIMARY + " min-h-12 px-7"}>
          <DownloadIcon className="size-5" /> Download for {main.platform}
        </a>
        <a href={app.source} className={OUTLINE + " min-h-12 px-6"}>
          Source <ExternalLink className="size-4" />
        </a>
      </div>
      <nav aria-label={`${app.name} pages`} className="strip mt-8 flex gap-1 border-b border-line">
        {TABS.map(([t, label]) => (
          <a
            key={t}
            href={t === "overview" ? `#/app/${app.slug}` : `#/app/${app.slug}/${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={
              "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm transition-colors " +
              (t === tab ? "border-white text-white" : "border-transparent text-ink-3 hover:text-ink")
            }
          >
            {label}
            {t === "releases" && <span className="font-mono text-xs text-ink-3">{count}</span>}
          </a>
        ))}
      </nav>
    </header>
  )
}
