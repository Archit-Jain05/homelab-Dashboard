import type { App } from "@/lib/apps"

/** The same width as the header pill: each app with its page and its releases, one line about the project, the year. */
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
        <ul className="grid grid-cols-2 gap-6 sm:grid-cols-4">
          {apps.map((a) => (
            <li key={a.slug}>
              <a href={`#/app/${a.slug}`} className="inline-block py-1 font-medium text-ink hover:text-white">
                {a.name}
              </a>
              <a href={`${a.source}/releases`} className="block py-1 hover:text-ink">
                Releases
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <p>© {new Date().getFullYear()} Archit Jain. No accounts and no analytics on this page.</p>
        <a href="https://github.com/Archit-Jain05" className="py-1 hover:text-ink">
          GitHub
        </a>
      </div>
    </footer>
  )
}
