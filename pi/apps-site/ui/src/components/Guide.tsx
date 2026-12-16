const STEPS = [
  {
    title: "Android",
    steps: ["Download the .apk on your phone.", "Open it. Android asks once to let your browser install apps; allow it.", "Tap Install."],
  },
  {
    title: "Windows",
    steps: [
      "Download the installer and run it. It asks for administrator.",
      "The installers aren't code-signed, so Windows says \"Windows protected your PC\".",
      "Choose More info, then Run anyway.",
    ],
  },
  {
    title: "Rainmeter",
    steps: ["Install Rainmeter first.", "Download the .rmskin file.", "Double-click it and choose Install."],
  },
]

export function Guide() {
  return (
    <section id="install" aria-labelledby="installing" className="border-t border-line py-16 md:py-24">
      <div className="mx-auto max-w-6xl px-5 md:px-10">
        <h2 id="installing" className="text-3xl font-semibold tracking-tight md:text-4xl">
          Installing
        </h2>
        <div className="mt-8 grid gap-10 md:grid-cols-3">
          {STEPS.map((g) => (
            <div key={g.title}>
              <h3 className="font-semibold">{g.title}</h3>
              <ol className="mt-3 grid list-decimal gap-2 pl-5 text-ink-2 marker:text-ink-3">
                {g.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          ))}
        </div>
        <p className="mt-8"><a href="#/help" className="text-sm underline hover:text-white">The full install guide and questions</a></p>
        <h2 className="mt-16 text-2xl font-semibold tracking-tight">Check a download</h2>
        <p className="mt-3 max-w-2xl text-ink-2">
          Every file lists its SHA-256 on its app's page. After downloading, compute the file's hash and compare:{" "}
          <code className="rounded bg-bench px-1.5 py-0.5 font-mono text-sm">certutil -hashfile file SHA256</code> on Windows,{" "}
          <code className="rounded bg-bench px-1.5 py-0.5 font-mono text-sm">sha256sum file</code> on Linux or macOS. If they differ, don't install it.
        </p>
      </div>
    </section>
  )
}
