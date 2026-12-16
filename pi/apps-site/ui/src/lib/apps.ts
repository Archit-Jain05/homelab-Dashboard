import { useEffect, useState } from "react"

export type Download = {
  label: string
  platform: string
  version: string
  file: string
  requires: string
  url?: string
  bytes: number
  sha256: string
}

export type Screen = { src: string; w: number; h: number; alt: string }

export type App = {
  slug: string
  name: string
  tagline: string
  text: string
  about: string[]
  features: { title: string; text: string }[]
  category: string
  icon: string
  platforms: string[]
  version: string
  released: string
  notes: string[]
  source: string
  downloads: Download[]
  history: { version: string; tag?: string; date: string }[]
  screens: Screen[]
  cards: string[]
  cover: string
}

export function useApps() {
  const [apps, setApps] = useState<App[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const ctl = new AbortController()
    fetch("/data.json", { signal: ctl.signal, cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d: App[]) => setApps(d))
      .catch((e) => {
        if (!ctl.signal.aborted) {
          console.error("data.json", e)
          setFailed(true)
        }
      })
    return () => ctl.abort()
  }, [])
  return { apps, failed }
}

export const mb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB")

export function day(iso: string) {
  const d = new Date(iso + "T00:00:00Z")
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
}

/** The download that suits this device first: an Android phone gets the .apk, Windows the installer. */
export function bestDownload(app: App): Download {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent
  const want = /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : ""
  return app.downloads.find((d) => d.platform === want) ?? app.downloads[0]
}

export const href = (d: Download) => d.url ?? "/dl/" + d.file
