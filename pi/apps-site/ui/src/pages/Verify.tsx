import { type App, latestFiles, mb } from "@/lib/apps"
import { useTitle } from "@/lib/route"
import { Page, PageHead, Section, Sha } from "@/components/bits"

const HOW: [string, string, string][] = [
  ["Windows (PowerShell)", "Get-FileHash .\\file.exe -Algorithm SHA256", "Run it in the folder the file is in. The line that says Hash is the checksum."],
  ["Windows (Command Prompt)", "certutil -hashfile file.exe SHA256", "The long line under the file name is the checksum."],
  ["Linux or macOS", "sha256sum file", "On macOS, shasum -a 256 file does the same."],
]

/** The checksum of every current file in one table, and how to check a download against it. */
export function Verify({ apps }: { apps: App[] }) {
  useTitle("Verify a download")
  const files = latestFiles(apps)
  return (
    <Page>
      <PageHead
        title="Verify a download"
        lead="A checksum is a fingerprint of a file. If the one you compute matches the one here, you have exactly the file that was published."
      />

      <Section id="how" title="How to check" first>
        <ol className="grid gap-5 md:grid-cols-3">
          {HOW.map(([os, cmd, note]) => (
            <li key={os} className="rounded-2xl border border-line p-4">
              <h3 className="font-semibold">{os}</h3>
              <code className="mt-3 block break-all rounded-lg bg-bench px-3 py-2 font-mono text-xs text-ink">{cmd}</code>
              <p className="mt-3 text-sm text-ink-2">{note}</p>
            </li>
          ))}
        </ol>
        <p className="mt-5 max-w-3xl text-ink-2">
          Compare the result with the SHA-256 for that file below, letter for letter (case doesn't matter). If they differ, don't open the file: download it again, and if it still differs, tell me on GitHub.
        </p>
      </Section>

      <Section id="files" title="The current files">
        <ul className="grid gap-3">
          {files.map(({ app, d }) => (
            <li key={d.file} className="rounded-2xl border border-line p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <p className="font-medium">
                  <a href={`#/app/${app.slug}`} className="hover:underline">
                    {app.name}
                  </a>{" "}
                  <span className="text-ink-3">· {d.label}</span>
                </p>
                <p className="font-mono text-xs text-ink-3">
                  {d.file} · {d.version} · {mb(d.bytes)}
                </p>
              </div>
              <div className="mt-3">
                <Sha value={d.sha256} />
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-ink-3">Older versions list their checksums on each app's Releases page.</p>
      </Section>

      <Section id="why" title="Why bother">
        <p className="max-w-3xl text-ink-2">
          Every file is served by GitHub from the release it belongs to, and the checksum is GitHub's own record of that file. Checking it proves the download wasn't corrupted or swapped on the way to you. It doesn't replace common sense: the Windows installers aren't code-signed, which is why Windows warns about them.
        </p>
      </Section>
    </Page>
  )
}
