import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { AuditRow, Me } from "@/lib/types";
import { AuditView } from "./view";

export const metadata: Metadata = { title: "Denetim kaydı" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ eylem?: string }> }) {
  const me = await load<Me>("/auth/me");
  if (!me.user.roles.some((r) => r === "admin" || r === "auditor")) {
    return <div className="ig-card"><h1 className="ig-title">Denetim kaydı</h1><p className="sl-text">Denetim kaydı yönetici ve denetçi içindir.</p></div>;
  }
  const { eylem } = await searchParams;
  const action = eylem && /^[a-z_.]{1,60}$/.test(eylem) ? eylem : undefined;
  const rows = await load<AuditRow[]>(`/audit?limit=300${action ? `&action=${encodeURIComponent(action)}` : ""}`);
  return <AuditView rows={rows} action={action ?? ""} />;
}
