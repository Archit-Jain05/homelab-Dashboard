import { useMemo, useState } from "react"
import { Download as DownloadIcon, Search } from "lucide-react"
import { type App, bestDownload, day, href, mb } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { Chip, OUTLINE, Page, PageHead, PRIMARY, Toggle } from "@/components/bits"

/** Every app in one place: search, filter by platform, sort, and a direct download on each card. */
export function Catalog({ apps }: { apps: App[] }) {
  useTitle("All apps")
  const [q, setQ] = useState("")
  const [platform, setPlatform] = useState("All")
  const [sort, setSort] = useState<"new" | "name">("new")
  const platforms = useMemo(() => ["All", ...[...new Set(apps.flatMap((a) => a.platforms))].sort()], [apps])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return apps
      .filter((a) => (platform === "All" || a.platforms.includes(platform)) && (!t || `${a.name} ${a.tagline} ${a.text} ${a.category}`.toLowerCase().includes(t)))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : a.released < b.released ? 1 : -1))
  }, [apps, q, platform, sort])

  return (
    <Page wide>
      <PageHead title="All apps" lead="Small tools for a phone, a PC and a home server. Free, with the source on GitHub." />
      <div className="mb-8 grid gap-4">
        <label className="relative block max-w-md">
          <span className="sr-only">Search apps</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search apps"
            className="min-h-11 w-full rounded-full border border-line bg-black pl-11 pr-4 text-ink placeholder:text-ink-3 focus:border-line-strong"
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Platform" className="flex flex-wrap gap-2">
            {platforms.map((p) => (
              <Toggle key={p} on={platform === p} onClick={() => setPlatform(p)}>
                {p}
              </Toggle>
            ))}
          </div>
          <div role="group" aria-label="Sort" className="flex gap-2">
            <Toggle on={sort === "new"} onClick={() => setSort("new")}>Recently updated</Toggle>
            <Toggle on={sort === "name"} onClick={() => setSort("name")}>A to Z</Toggle>
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-2xl border border-line p-8 text-center">
          <p className="text-ink-2">No app matches that. Try another word or platform.</p>
          <button type="button" className={OUTLINE + " mt-4"} onClick={() => { setQ(""); setPlatform("All") }}>
            Clear the filters
          </button>
        </div>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2">
          {shown.map((a) => {
            const main = bestDownload(a)
            return (
              <li key={a.slug} className="flex flex-col rounded-3xl border border-line p-5 transition-colors hover:border-line-strong md:p-6">
                <a href={`#/app/${a.slug}`} className="flex items-center gap-4">
                  <img src={a.icon} alt="" width={64} height={64} loading="lazy" className="size-16 rounded-2xl bg-bench object-cover" />
                  <span className="min-w-0">
                    <span className="block text-xl font-semibold">{a.name}</span>
                    <span className="block text-ink-2">{a.tagline}</span>
                  </span>
                </a>
                <p className="mt-4 line-clamp-3 text-ink-2">{a.text}</p>
                <p className="mt-4 flex flex-wrap gap-2">
                  {a.platforms.map((p) => (
                    <Chip key={p}>{p}</Chip>
                  ))}
                  <Chip>{a.category}</Chip>
                </p>
                <p className="mt-4 font-mono text-xs text-ink-3">
                  {a.version} · {mb(main.bytes)} · updated {day(a.released)}
                </p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <a href={href(main)} className={PRIMARY}>
                    <DownloadIcon className="size-4" /> Download for {main.platform}
                  </a>
                  <a href={`#/app/${a.slug}`} className={OUTLINE}>
                    Details
                  </a>
                </div>
                {a.downloads.length > 1 && (
                  <p className="mt-4 text-sm text-ink-3">
                    Also:{" "}
                    {a.downloads
                      .filter((d) => d.file !== main.file)
                      .map((d, i) => (
                        <span key={d.file}>
                          {i > 0 && ", "}
                          <a href={href(d)} className="text-ink-2 underline hover:text-white">
                            {d.label}
                          </a>{" "}
                          ({mb(d.bytes)})
                        </span>
                      ))}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Page>
  )
}
