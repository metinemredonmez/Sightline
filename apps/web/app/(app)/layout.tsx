import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { load } from "@/lib/api";
import type { Counts, Me, NoticeRow } from "@/lib/types";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await load<Me>("/auth/me");
  if (me.mfaPending) redirect("/login?adim=mfa");
  const [counts, notices] = await Promise.all([load<Counts>("/counts"), load<NoticeRow[]>("/notifications")]);
  return <Shell me={me} counts={counts} notices={notices}>{children}</Shell>;
}
