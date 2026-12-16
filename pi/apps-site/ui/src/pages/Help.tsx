import { useTitle } from "@/lib/route"
import { Page, PageHead, Section } from "@/components/bits"

const PLATFORMS: { id: string; title: string; text: string; steps: string[] }[] = [
  {
    id: "android",
    title: "Android",
    text: "For PocketDesk and Homelab.",
    steps: [
      "Open the download on your phone. Your browser downloads the .apk.",
      "Open the file. Android asks once to let your browser install apps; allow it.",
      "Tap Install. If Play Protect asks, choose to install anyway: the app comes from GitHub, not from Google Play.",
      "Open the app. Both apps can update themselves from inside: Check for updates in their settings.",
    ],
  },
  {
    id: "windows",
    title: "Windows",
    text: "For LiveWall and PocketDesk's Desk program.",
    steps: [
      "Download the installer and run it. It asks for administrator.",
      "The installers aren't code-signed, so Windows says \"Windows protected your PC\". Choose More info, then Run anyway.",
      "Follow the installer. LiveWall asks about its lock screen service and starting at sign-in; both are on by default.",
      "To update, run the newer installer. To remove, use Windows Settings, Installed apps.",
    ],
  },
  {
    id: "rainmeter",
    title: "Rainmeter",
    text: "For the Pulse widgets.",
    steps: [
      "Install Rainmeter 4.5 or later first. Pulse is a skin for it.",
      "Download the .rmskin file and double-click it. Keep Apply included layout ticked.",
      "Install the optional parts you want (the media plugin, the font, the helper). The app's Install tab lists them.",
      "To update, open the newer .rmskin the same way. Your Homelab address and key are kept.",
    ],
  },
]

const FAQ: [string, string][] = [
  ["Where do the downloads come from?", "Straight from each app's release on GitHub. This site lists them, shows what changed and records each file's checksum; it doesn't host the files itself."],
  ["Why does Windows warn me?", "The Windows installers aren't code-signed, so SmartScreen doesn't know them. Check the file on the Verify page, then choose More info, then Run anyway."],
  ["Why does Android ask to allow installs?", "Android only installs apps from outside Google Play if you allow the app that opens the file (your browser) to do so. It asks once, and you can switch it off again afterwards."],
  ["Do the apps track me?", "None of them shows ads, and each app's Privacy tab lists every service it connects to and what it sends. Most of them talk only to your own devices."],
  ["How do I update an app?", "PocketDesk and Homelab check GitHub from inside the app and install the update for you. For LiveWall, run its newer installer; for Pulse, open the newer .rmskin file."],
  ["Can I get an older version?", "Yes. Each app's Releases tab keeps every published version, with its notes and files."],
  ["Is the source available?", "Yes. Every app page has a Source button that opens its GitHub repository."],
  ["I found a bug, or I want something added", "Open an issue on the app's GitHub page. Please leave passwords and keys out of it."],
]

/** How to install on each platform, and the questions people ask. */
export function Help() {
  useTitle("Install and help")
  return (
    <Page>
      <PageHead title="Install and help" lead="The same few steps work for every app. Each app's Install tab adds what is specific to it." />

      <div className="grid gap-5 md:grid-cols-3">
        {PLATFORMS.map((p) => (
          <a key={p.id} href={`#${p.id}`} className="rounded-2xl border border-line p-5 transition-colors hover:border-line-strong hover:bg-well">
            <h2 className="text-lg font-semibold">{p.title}</h2>
            <p className="mt-1 text-sm text-ink-2">{p.text}</p>
          </a>
        ))}
      </div>

      {PLATFORMS.map((p) => (
        <Section key={p.id} id={p.id} title={`Installing on ${p.title}`}>
          <ol className="grid max-w-2xl gap-4">
            {p.steps.map((s, i) => (
              <li key={s} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-4">
                <span className="grid size-9 place-items-center rounded-full border border-line-strong font-mono text-sm text-ink-2">{i + 1}</span>
                <p className="pt-1 text-ink-2">{s}</p>
              </li>
            ))}
          </ol>
        </Section>
      ))}

      <Section id="verify" title="Check a download first">
        <p className="max-w-2xl text-ink-2">
          Every file has a checksum you can compare against the one you get on your own PC. It takes half a minute. <a className="underline hover:text-ink" href="#/verify">Open the checksum page</a>.
        </p>
      </Section>

      <Section id="faq" title="Questions">
        <div className="divide-y divide-line rounded-2xl border border-line">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group p-4">
              <summary className="cursor-pointer list-none font-medium marker:content-none">
                <span className="mr-2 inline-block text-ink-3 transition-transform group-open:rotate-90">›</span>
                {q}
              </summary>
              <p className="mt-2 max-w-2xl pl-5 text-ink-2">{a}</p>
            </details>
          ))}
        </div>
      </Section>
    </Page>
  )
}
