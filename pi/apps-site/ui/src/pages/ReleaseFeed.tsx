import { useMemo, useState } from "react"
import { ExternalLink } from "lucide-react"
import { type App, day, feed, releaseUrl } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { Chip, FileRow, Notes, OUTLINE, Page, PageHead, Toggle } from "@/components/bits"

const STEP = 8

/** What changed, everywhere: every app's releases in one list, newest first. */
export function ReleaseFeed({ apps }: { apps: App[] }) {
  useTitle("Releases")
  const [only, setOnly] = useState("")
  const [limit, setLimit] = useState(STEP)
  const all = useMemo(() => feed(apps).filter((r) => !only || r.app.slug === only), [apps, only])
  return (
    <Page>
      <PageHead title="Releases" lead="Every new version of every app, newest first. Open one for its files and its checksum." />
      <div role="group" aria-label="App" className="mb-8 flex flex-wrap gap-2">
        <Toggle on={!only} onClick={() => { setOnly(""); setLimit(STEP) }}>All apps</Toggle>
        {apps.map((a) => (
          <Toggle key={a.slug} on={only === a.slug} onClick={() => { setOnly(a.slug); setLimit(STEP) }}>
            {a.name}
          </Toggle>
        ))}
      </div>
      <ol className="grid gap-4">
        {all.slice(0, limit).map((r) => (
          <li key={r.app.slug + r.tag} className="rounded-3xl border border-line p-5 md:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <a href={`#/app/${r.app.slug}`} className="flex items-center gap-3">
                <img src={r.app.icon} alt="" width={40} height={40} loading="lazy" className="size-10 rounded-xl bg-bench object-cover" />
                <span className="text-lg font-semibold">
                  {r.app.name} <span className="font-mono text-base font-normal text-ink-2">{r.version}</span>
                </span>
                {r.latest && <Chip>Latest</Chip>}
              </a>
              <p className="text-sm text-ink-3">{day(r.date)}</p>
            </div>
            <div className="mt-4">
              <Notes notes={r.notes} />
            </div>
            {r.downloads.length > 0 && (
              <ul className="mt-5 grid gap-3 md:grid-cols-2">
                {r.downloads.map((d) => (
                  <FileRow key={d.file} d={d} />
                ))}
              </ul>
            )}
            <p className="mt-4 flex flex-wrap gap-3 text-sm">
              <a href={`#/app/${r.app.slug}/releases`} className={OUTLINE + " min-h-10 px-4 text-sm"}>
                All {r.app.name} versions
              </a>
              <a href={releaseUrl(r)} className={OUTLINE + " min-h-10 px-4 text-sm"}>
                On GitHub <ExternalLink className="size-4" />
              </a>
            </p>
          </li>
        ))}
      </ol>
      {limit < all.length && (
        <div className="mt-8 text-center">
          <button type="button" className={OUTLINE} onClick={() => setLimit((n) => n + STEP)}>
            Show older releases ({all.length - limit} more)
          </button>
        </div>
      )}
    </Page>
  )
}
