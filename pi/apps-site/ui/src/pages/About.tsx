import { ExternalLink } from "lucide-react"
import type { App } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { OUTLINE, Page, PageHead, Section } from "@/components/bits"

/** Who makes these, how this site works, and what it does with your visit. */
export function About({ apps }: { apps: App[] }) {
  useTitle("About")
  return (
    <Page>
      <PageHead title="About" lead="I'm Archit Jain. I build small tools for my own phone, PC and home server, and I publish them here for free." />

      <Section id="apps" title="What's here" first>
        <ul className="grid gap-4 md:grid-cols-2">
          {apps.map((a) => (
            <li key={a.slug}>
              <a href={`#/app/${a.slug}`} className="flex items-center gap-4 rounded-2xl border border-line p-4 transition-colors hover:border-line-strong hover:bg-well">
                <img src={a.icon} alt="" width={48} height={48} loading="lazy" className="size-12 rounded-xl bg-bench object-cover" />
                <span className="min-w-0">
                  <span className="block font-semibold">{a.name}</span>
                  <span className="block truncate text-sm text-ink-3">{a.tagline}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="how" title="How this site works">
        <div className="grid max-w-3xl gap-4 text-ink-2">
          <p>It is a static page. The apps' files live on GitHub, in each app's own release, and the buttons here download them from there.</p>
          <p>The page is served from a Raspberry Pi at home. When I publish a release on GitHub, GitHub tells the Pi, and the Pi updates this page with the new version, its notes and the file's checksum. If the Pi was off at the time, it catches up the next time it starts.</p>
        </div>
      </Section>

      <Section id="privacy" title="What this site does with your visit">
        <div className="grid max-w-3xl gap-4 text-ink-2">
          <p>There are no accounts, no analytics and no cookies set by the page itself. It makes no requests to anyone else while you browse it.</p>
          <p>Visits pass through Cloudflare, which carries the traffic to the Pi. When you download a file, GitHub sees the download the way it does for any file it serves. What each app itself sends is on its Privacy tab.</p>
        </div>
      </Section>

      <Section id="links" title="Elsewhere">
        <div className="flex flex-wrap gap-3">
          <a href="#/contact" className={OUTLINE}>
            Contact me
          </a>
          <a href="https://github.com/Archit-Jain05" className={OUTLINE}>
            GitHub <ExternalLink className="size-4" />
          </a>
        </div>
      </Section>
    </Page>
  )
}
