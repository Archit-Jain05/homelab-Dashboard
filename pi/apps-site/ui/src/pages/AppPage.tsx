import { useEffect, useState } from "react"
import { Check, Copy, Download as DownloadIcon, ExternalLink } from "lucide-react"
import { type App, type Download, bestDownload, day, href, mb } from "@/lib/apps"

function Section({ id, title, children, first }: { id: string; title: string; children: React.ReactNode; first?: boolean }) {
  return (
    <section aria-labelledby={id} className={(first ? "" : "border-t border-line ") + "py-10"}>
      <h2 id={id} className="mb-5 text-xl font-semibold tracking-tight md:text-2xl">
        {title}
      </h2>
      {children}
    </section>
  )
}

function Sha({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(value).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    })
  }
  return (
    <div className="flex items-start gap-2">
      <code className="min-w-0 break-all font-mono text-xs leading-relaxed text-ink-3">{value}</code>
      <button type="button" onClick={copy} aria-label="Copy SHA-256" className="grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-bench hover:text-ink">
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
    </div>
  )
}

function Facts({ app, main }: { app: App; main: Download }) {
  const rows: [string, string][] = [
    ["Version", main.version === app.version ? app.version : app.version],
    ["Size", mb(main.bytes)],
    ["For", app.platforms.join(", ")],
    ["Updated", day(app.released)],
  ]
  return (
    <dl className="grid grid-cols-2 gap-y-5 border-y border-line py-5 sm:grid-cols-4 sm:gap-y-0 sm:divide-x sm:divide-line">
      {rows.map(([k, v]) => (
        <div key={k} className="px-0 sm:px-5 sm:first:pl-0">
          <dt className="text-xs text-ink-3">{k}</dt>
          <dd className="mt-1 font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export function AppPage({ app, others }: { app: App; others: App[] }) {
  const main = bestDownload(app)
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = `${app.name} · Apps by Archit Jain`
    return () => {
      document.title = "Apps by Archit Jain"
    }
  }, [app])

  return (
    <div className="mx-auto max-w-5xl px-5 pb-20 pt-24 md:px-10 md:pt-28">

      <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-8">
        <img src={app.icon} alt="" width={112} height={112} className="size-24 rounded-[1.4rem] bg-bench object-cover sm:size-28" />
        <div className="min-w-0 flex-1">
          <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">{app.name}</h1>
          <p className="mt-1 text-ink-2">{app.tagline}</p>
          <p className="mt-1 text-sm text-ink-3">
            Archit Jain · {app.category}
          </p>
        </div>
      </div>

      <div className="mt-7 flex flex-wrap items-center gap-3">
        <a
          href={href(main)}
          className="inline-flex min-h-12 items-center gap-2 rounded-full bg-burgundy px-7 font-medium text-white transition-colors hover:bg-burgundy-hi"
        >
          <DownloadIcon className="size-5" /> Download for {main.platform}
        </a>
        <a href={app.source} className="inline-flex min-h-12 items-center gap-2 rounded-full border border-line-strong px-6 text-ink-2 transition-colors hover:text-ink hover:bg-bench">
          Source <ExternalLink className="size-4" />
        </a>
      </div>

      <div className="mt-8">
        <Facts app={app} main={main} />
      </div>

      {app.screens.length > 0 && (
        <section aria-label="Screenshots" className="mt-8">
          <ul className="strip -mx-5 flex gap-3 px-5 md:-mx-10 md:gap-4 md:px-10" style={{ scrollPaddingInline: "1.25rem" }}>
            {app.screens.map((s, i) => (
              <li key={s.src} className="shrink-0">
                <img
                  src={s.src}
                  alt={s.alt}
                  width={s.w}
                  height={s.h}
                  loading={i < 2 ? "eager" : "lazy"}
                  decoding="async"
                  className={"rounded-2xl border border-line bg-well " + (s.w > s.h ? "h-auto w-[min(85vw,40rem)]" : "h-[min(62svh,440px)] w-auto")}
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={app.screens.length ? "mt-10" : "mt-4"}>
        <Section id="about" title="About this app" first={app.screens.length === 0}>
          <div className="grid max-w-3xl gap-4 text-ink-2">
            {app.about.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
          <ul className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {app.features.map((f) => (
              <li key={f.title}>
                <h3 className="font-semibold">{f.title}</h3>
                <p className="mt-1 text-ink-2">{f.text}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="new" title={`What's new in ${app.version}`}>
          <p className="mb-4 text-sm text-ink-3">{day(app.released)}</p>
          <ul className="grid max-w-3xl list-disc gap-2 pl-5 text-ink-2 marker:text-ink-3">
            {app.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Section>

        <Section id="get" title="Downloads">
          <ul className="grid gap-4">
            {app.downloads.map((d) => (
              <li key={d.file} className="rounded-2xl border border-line p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {d.label} <span className="font-mono text-sm font-normal text-ink-3">{d.version}</span>
                    </p>
                    <p className="mt-1 text-sm text-ink-3">
                      {d.requires} · {mb(d.bytes)}
                    </p>
                  </div>
                  <a href={href(d)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-burgundy px-6 font-medium text-white transition-colors hover:bg-burgundy-hi">
                    <DownloadIcon className="size-4" /> Download
                  </a>
                </div>
                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-ink-3 hover:text-ink">SHA-256</summary>
                  <div className="mt-2">
                    <Sha value={d.sha256} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Section>

        {app.history.length > 0 && (
          <Section id="older" title="Older versions">
            <ul className="grid max-w-md divide-y divide-line">
              {app.history.map((h) => (
                <li key={h.version}>
                  <a href={`${app.source}/releases/tag/${h.tag ?? "v" + h.version}`} className="flex min-h-11 items-center justify-between gap-4 py-2 hover:text-white">
                    <span className="font-mono text-sm">{h.version}</span>
                    <span className="text-sm text-ink-3">{day(h.date)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {others.length > 0 && (
          <Section id="more" title="More apps">
            <ul className="grid gap-3 sm:grid-cols-3">
              {others.map((o) => (
                <li key={o.slug}>
                  <a href={`#/app/${o.slug}`} className="flex items-center gap-3 rounded-2xl border border-line p-4 transition-colors hover:border-line-strong hover:bg-well">
                    <img src={o.icon} alt="" width={48} height={48} loading="lazy" className="size-12 rounded-xl bg-bench object-cover" />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{o.name}</span>
                      <span className="block truncate text-sm text-ink-3">{o.tagline}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </div>
  )
}
