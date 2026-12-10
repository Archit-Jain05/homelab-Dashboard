import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import TerminalView from "@/components/TerminalView";
import { COOKIE, loadAuth, validToken } from "@/lib/server/auth";

export default async function Page() {
  if (!validToken(loadAuth(), (await cookies()).get(COOKIE)?.value)) redirect("/login");
  return <TerminalView />;
}
