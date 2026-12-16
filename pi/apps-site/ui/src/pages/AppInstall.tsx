import { type App, bestDownload, href } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { AppHead } from "@/components/AppHead"
import { Page, PRIMARY, Section } from "@/components/bits"
import { Download as DownloadIcon } from "lucide-react"

/** How to get one app running: what it needs, the steps in order, what to do when something goes wrong, and how to remove it. */
export function AppInstall({ app }: { app: App }) {
  useTitle(`Install ${app.name}`)
  const i = app.install
  const main = bestDownload(app)
  return (
    <Page>
      <AppHead app={app} tab="install" />
      <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-14">
        <div>
          <Section id="steps" title="Steps" first>
            <ol className="grid gap-6">
              {i.steps.map((s, n) => (
                <li key={s.title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-4">
                  <span className="grid size-9 place-items-center rounded-full border border-line-strong font-mono text-sm text-ink-2">{n + 1}</span>
                  <div>
                    <h3 className="font-semibold">{s.title}</h3>
                    <p className="mt-1 max-w-2xl text-ink-2">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Section>

          <Section id="trouble" title="If something goes wrong">
            <div className="divide-y divide-line rounded-2xl border border-line">
              {i.help.map((h) => (
                <details key={h.q} className="group p-4">
                  <summary className="cursor-pointer list-none font-medium marker:content-none">
                    <span className="mr-2 text-ink-3 transition-transform group-open:rotate-90 inline-block">›</span>
                    {h.q}
                  </summary>
                  <p className="mt-2 max-w-2xl pl-5 text-ink-2">{h.a}</p>
                </details>
              ))}
            </div>
          </Section>

          <Section id="remove" title="Removing it">
            <p className="max-w-2xl text-ink-2">{i.uninstall}</p>
          </Section>
        </div>

        <aside className="order-first lg:order-none lg:sticky lg:top-28 lg:self-start">
          <div className="rounded-2xl border border-line p-5">
            <h2 className="font-semibold">You need</h2>
            <ul className="mt-3 grid list-disc gap-2 pl-5 text-sm text-ink-2 marker:text-ink-3">
              {i.requirements.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <a href={href(main)} className={PRIMARY + " mt-5 w-full"}>
              <DownloadIcon className="size-4" /> Download for {main.platform}
            </a>
            <p className="mt-3 text-xs text-ink-3">
              Version {app.version}. <a className="underline hover:text-ink" href="#/verify">Check the file</a> before you open it.
            </p>
          </div>
        </aside>
      </div>
    </Page>
  )
}
