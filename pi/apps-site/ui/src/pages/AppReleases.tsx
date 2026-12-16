import { ExternalLink } from "lucide-react"
import { type App, day, releaseUrl, releasesOf } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { AppHead } from "@/components/AppHead"
import { Chip, FileRow, Notes, OUTLINE, Page } from "@/components/bits"

/** Every version of one app, newest first, each with what changed and the files it carried. */
export function AppReleases({ app }: { app: App }) {
  useTitle(`${app.name} releases`)
  const all = releasesOf(app)
  return (
    <Page>
      <AppHead app={app} tab="releases" />
      <p className="mt-8 max-w-2xl text-ink-2">
        Every version of {app.name} that is still published, with its notes and its files. Older versions stay downloadable here in case a newer one doesn't suit you.
      </p>
      <ol className="mt-8 grid gap-4">
        {all.map((r, i) => (
          <li key={r.tag} className="rounded-3xl border border-line p-5 md:p-7">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
              <h2 className="flex flex-wrap items-center gap-3 text-2xl font-semibold tracking-tight">
                <span className="font-mono">{r.version}</span>
                {r.latest && <Chip>Latest</Chip>}
              </h2>
              <p className="text-sm text-ink-3">{day(r.date)}</p>
            </div>
            <div className="mt-4">
              <Notes notes={r.notes} />
            </div>
            {r.downloads.length > 0 ? (
              <details className="mt-5" open={i < 2}>
                <summary className="cursor-pointer text-sm text-ink-2 hover:text-ink">
                  {r.downloads.length === 1 ? "1 file" : `${r.downloads.length} files`}
                </summary>
                <ul className="mt-3 grid gap-3">
                  {r.downloads.map((d) => (
                    <FileRow key={d.file} d={d} />
                  ))}
                </ul>
              </details>
            ) : (
              <p className="mt-5 text-sm text-ink-3">This release carries no file for {app.name}. Look at the version before or after it.</p>
            )}
            <p className="mt-4">
              <a href={releaseUrl(r)} className={OUTLINE + " min-h-10 px-4 text-sm"}>
                On GitHub <ExternalLink className="size-4" />
              </a>
            </p>
          </li>
        ))}
      </ol>
    </Page>
  )
}
