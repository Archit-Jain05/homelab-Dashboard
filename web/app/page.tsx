import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Dashboard from "@/components/Dashboard";
import { COOKIE, loadAuth, validToken } from "@/lib/server/auth";

export default async function Page() {
  if (!validToken(loadAuth(), (await cookies()).get(COOKIE)?.value)) redirect("/login");
  return <Dashboard />;
}
