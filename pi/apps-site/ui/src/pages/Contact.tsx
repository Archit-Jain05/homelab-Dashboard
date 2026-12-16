import { ExternalLink } from "lucide-react"
import type { App } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { OUTLINE, Page, PageHead, PRIMARY, Section } from "@/components/bits"

const TIPS = [
  "Which app and which version (it's on the app's page, and in the app's settings).",
  "What you did, what you expected, and what happened instead.",
  "Your device: the phone model and Android version, or the Windows version.",
  "A screenshot if it helps. Leave out passwords, keys and server addresses.",
]

/** How to reach me: a GitHub issue for each app, and my GitHub profile for anything else. */
export function Contact({ apps }: { apps: App[] }) {
  useTitle("Contact")
  return (
    <Page>
      <PageHead title="Contact" lead="The best way to reach me about an app is an issue on its GitHub page. Everything is in the open, so the next person with the same problem finds the answer." />

      <Section id="apps" title="Report a problem or ask for something" first>
        <ul className="grid gap-4 md:grid-cols-2">
          {apps.map((a) => (
            <li key={a.slug} className="flex flex-col rounded-2xl border border-line p-5">
              <a href={`#/app/${a.slug}`} className="flex items-center gap-3">
                <img src={a.icon} alt="" width={44} height={44} loading="lazy" className="size-11 rounded-xl bg-bench object-cover" />
                <span className="font-semibold">{a.name}</span>
              </a>
              <p className="mt-3 text-sm text-ink-2">{a.tagline}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <a href={`${a.source}/issues/new`} className={PRIMARY + " min-h-10 px-5 text-sm"}>
                  New issue <ExternalLink className="size-4" />
                </a>
                <a href={`${a.source}/issues`} className={OUTLINE + " min-h-10 px-4 text-sm"}>
                  Open issues
                </a>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-ink-3">An issue needs a free GitHub account.</p>
      </Section>

      <Section id="tips" title="What helps in a report">
        <ul className="grid max-w-3xl list-disc gap-2 pl-5 text-ink-2 marker:text-ink-3">
          {TIPS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-4 max-w-3xl text-ink-2">
          Many answers are already on the <a className="underline hover:text-white" href="#/help">Install and help</a> page and in each app's Install tab.
        </p>
      </Section>

      <Section id="else" title="Anything else">
        <p className="max-w-2xl text-ink-2">For something that isn't about one app, my GitHub profile is the place. You'll find my other projects there too.</p>
        <a href="https://github.com/Archit-Jain05" className={OUTLINE + " mt-4"}>
          GitHub profile <ExternalLink className="size-4" />
        </a>
      </Section>
    </Page>
  )
}
