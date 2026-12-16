import { useState } from "react"
import { Check, Copy, Download as DownloadIcon } from "lucide-react"
import { type App, type Download, day, href, mb } from "@/lib/apps"

/** The column every sub page sits in (clear of the floating header). */
export function Page({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return <main className={"mx-auto px-5 pb-20 pt-24 md:px-10 md:pt-28 " + (wide ? "max-w-6xl" : "max-w-5xl")}>{children}</main>
}

export function PageHead({ title, lead, children }: { title: string; lead?: string; children?: React.ReactNode }) {
  return (
    <header className="mb-10 max-w-3xl">
      <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">{title}</h1>
      {lead && <p className="mt-3 text-lg text-ink-2">{lead}</p>}
      {children}
    </header>
  )
}

export function Section({ id, title, children, first }: { id: string; title: string; children: React.ReactNode; first?: boolean }) {
  return (
    <section aria-labelledby={id} className={(first ? "" : "border-t border-line ") + "py-10"}>
      <h2 id={id} className="mb-5 text-xl font-semibold tracking-tight md:text-2xl">
        {title}
      </h2>
      {children}
    </section>
  )
}

export function Sha({ value }: { value: string }) {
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

export const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-burgundy px-6 font-medium text-white transition-colors hover:bg-burgundy-hi"
export const OUTLINE = "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line-strong px-5 text-ink-2 transition-colors hover:bg-bench hover:text-ink"

export function Chip({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center rounded-full border border-line px-2.5 py-0.5 text-xs text-ink-2">{children}</span>
}

/** A filter button that is on or off. */
export function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={"min-h-10 rounded-full border px-4 text-sm transition-colors " + (on ? "border-white bg-white text-black" : "border-line text-ink-2 hover:border-line-strong hover:text-ink")}
    >
      {children}
    </button>
  )
}

export function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return <p className="text-ink-3">No notes were written for this release.</p>
  return (
    <ul className="grid max-w-3xl list-disc gap-1.5 pl-5 text-ink-2 marker:text-ink-3">
      {notes.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
  )
}

/** One file: what it is, how big, for what, its checksum, and its button. */
export function FileRow({ d, app }: { d: Download; app?: App }) {
  return (
    <li className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            {app && <span className="text-ink-3">{app.name} · </span>}
            {d.label} <span className="font-mono text-sm font-normal text-ink-3">{d.version}</span>
          </p>
          <p className="mt-0.5 text-sm text-ink-3">
            {d.requires} · {mb(d.bytes)}
          </p>
        </div>
        <a href={href(d)} className={PRIMARY + " min-h-10 px-5"}>
          <DownloadIcon className="size-4" /> Download
        </a>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-ink-3 hover:text-ink">SHA-256</summary>
        <div className="mt-2">
          <Sha value={d.sha256} />
        </div>
      </details>
    </li>
  )
}

export const when = day
