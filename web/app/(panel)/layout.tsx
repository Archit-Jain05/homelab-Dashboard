import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { HomelabProvider } from "@/components/panel/Data";
import Frame from "@/components/panel/Frame";
import { COOKIE, loadAuth, validToken } from "@/lib/server/auth";

/** Every page after login shares one frame and one poll of the Pi. */
export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  if (!validToken(loadAuth(), (await cookies()).get(COOKIE)?.value)) redirect("/login");
  return (
    <HomelabProvider>
      <Frame>{children}</Frame>
    </HomelabProvider>
  );
}
