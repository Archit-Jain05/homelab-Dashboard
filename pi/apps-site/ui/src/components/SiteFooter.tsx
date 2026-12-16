import type { App } from "@/lib/apps"

const LINK = "inline-block py-1 hover:text-ink"

/** The same width as the header pill: the apps, the places that help with them, one line about the project, the year. */
export function SiteFooter({ apps }: { apps: App[] }) {
  return (
    <footer className="mx-auto w-[calc(100%-1.5rem)] border-t border-line py-10 text-sm text-ink-3 sm:w-[80vw]">
      <div className="grid gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div>
          <a href="#/" className="font-serif text-lg text-white">
            Apps <span className="text-ink-3">by Archit.</span>
          </a>
          <p className="mt-2 max-w-sm">Tools I built for my phone, my desktop and my home server. Free to download.</p>
        </div>
        <div className="grid grid-cols-2 gap-6 sm:grid-cols-3">
          <nav aria-label="Apps">
            <h2 className="mb-1 font-medium text-ink">Apps</h2>
            <ul>
              {apps.map((a) => (
                <li key={a.slug}>
                  <a href={`#/app/${a.slug}`} className={LINK}>
                    {a.name}
                  </a>
                </li>
              ))}
              <li>
                <a href="#/apps" className={LINK + " text-ink-2"}>
                  All apps
                </a>
              </li>
            </ul>
          </nav>
          <nav aria-label="Resources">
            <h2 className="mb-1 font-medium text-ink">Resources</h2>
            <ul>
              <li><a href="#/releases" className={LINK}>Releases</a></li>
              <li><a href="#/help" className={LINK}>Install and help</a></li>
              <li><a href="#/verify" className={LINK}>Verify a download</a></li>
              <li><a href="#/about" className={LINK}>About</a></li>
              <li><a href="#/contact" className={LINK}>Contact</a></li>
            </ul>
          </nav>
          <nav aria-label="Source" className="col-span-2 sm:col-span-1">
            <h2 className="mb-1 font-medium text-ink">Source</h2>
            <ul>
              <li><a href="https://github.com/Archit-Jain05" className={LINK}>GitHub</a></li>
              {apps.map((a) => (
                <li key={a.slug}>
                  <a href={`${a.source}/releases`} className={LINK}>
                    {a.name} on GitHub
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
      <p className="mt-8">© {new Date().getFullYear()} Archit Jain. No accounts and no analytics on this page.</p>
    </footer>
  )
}
