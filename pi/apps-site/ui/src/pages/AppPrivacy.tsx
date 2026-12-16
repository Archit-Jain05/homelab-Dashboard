import { ExternalLink } from "lucide-react"
import type { App } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { AppHead } from "@/components/AppHead"
import { OUTLINE, Page, Section } from "@/components/bits"

/** What one app keeps, what it sends and to whom, and what each permission is for. */
export function AppPrivacy({ app }: { app: App }) {
  useTitle(`${app.name} privacy`)
  const p = app.privacy
  return (
    <Page>
      <AppHead app={app} tab="privacy" />
      <p className="mt-8 max-w-3xl rounded-2xl border border-line bg-well p-5 text-lg text-ink-2">{p.summary}</p>

      <Section id="data" title="What it stores">
        <div className="grid gap-6 md:grid-cols-2">
          {p.data.map((d) => (
            <div key={d.title}>
              <h3 className="font-semibold">{d.title}</h3>
              <p className="mt-1 text-ink-2">{d.text}</p>
            </div>
          ))}
        </div>
      </Section>

      <Section id="network" title="Who it talks to">
        <div className="overflow-hidden rounded-2xl border border-line">
          <table className="w-full text-left text-sm">
            <thead className="bg-well text-ink-3">
              <tr>
                <th scope="col" className="hidden p-4 font-normal sm:table-cell">Service</th>
                <th scope="col" className="hidden p-4 font-normal sm:table-cell">What is sent</th>
                <th scope="col" className="hidden p-4 font-normal sm:table-cell">When</th>
                <th scope="col" className="p-4 font-normal sm:hidden">Connections</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {p.network.map((n) => (
                <tr key={n.who} className="block sm:table-row">
                  <th scope="row" className="block p-4 pb-1 text-left font-medium sm:table-cell sm:pb-4">{n.who}</th>
                  <td className="block px-4 py-1 text-ink-2 sm:table-cell sm:p-4">{n.what}</td>
                  <td className="block p-4 pt-1 text-ink-3 sm:table-cell sm:p-4">{n.when}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="permissions" title="Permissions and why">
        <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
          {p.permissions.map((x) => (
            <div key={x.name}>
              <dt className="font-semibold">{x.name}</dt>
              <dd className="mt-1 text-ink-2">{x.why}</dd>
            </div>
          ))}
        </dl>
      </Section>

      {p.policy && (
        <Section id="policy" title="The full policy">
          <p className="max-w-2xl text-ink-2">This page is a summary. The policy the app ships with is the one that counts.</p>
          <a href={p.policy} className={OUTLINE + " mt-4"}>
            Read it on GitHub <ExternalLink className="size-4" />
          </a>
        </Section>
      )}
      <p className="mt-6 text-sm text-ink-3">Written for version {app.version}. If an app changes what it does, this page changes with its release.</p>
    </Page>
  )
}
