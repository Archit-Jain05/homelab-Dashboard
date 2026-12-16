import { useTitle } from "@/lib/route"
import { OUTLINE, Page, PageHead, PRIMARY } from "@/components/bits"

/** A page that isn't there, with the way back. */
export function NotFound({ what = "That page isn't here." }: { what?: string }) {
  useTitle("Not found")
  return (
    <Page>
      <PageHead title="Not found" lead={what} />
      <div className="flex flex-wrap gap-3">
        <a href="#/apps" className={PRIMARY}>
          See all apps
        </a>
        <a href="#/" className={OUTLINE}>
          Back to the start
        </a>
      </div>
    </Page>
  )
}
