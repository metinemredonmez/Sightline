import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { Me, Reports } from "@/lib/types";
import { ReportsView } from "./view";

export const metadata: Metadata = { title: "Raporlar" };

export default async function ReportsPage() {
  const me = await load<Me>("/auth/me");
  if (!me.user.roles.some((r) => ["admin", "auditor", "portfolio"].includes(r))) {
    return <div className="ig-card"><h1 className="ig-title">Raporlar</h1><p className="sl-text">Raporlar portföy yöneticisi, denetçi ve yöneticiler içindir.</p></div>;
  }
  return <ReportsView r={await load<Reports>("/reports")} />;
}
