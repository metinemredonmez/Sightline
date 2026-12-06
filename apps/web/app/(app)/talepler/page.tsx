import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { Me, TicketRow } from "@/lib/types";
import { TicketList, VIEWS } from "./view";

export const metadata: Metadata = { title: "Talepler" };

export default async function TicketsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>("/auth/me");
  const staff = me.user.teams.length > 0 || me.user.roles.some((r) => ["admin", "auditor", "portfolio"].includes(r));
  const view = VIEWS.some((v) => v.id === sp.view) ? sp.view! : staff ? "team" : "mine";
  const q = (sp.q ?? "").slice(0, 100);
  const rows = await load<TicketRow[]>(`/tickets?view=${view}${q ? `&q=${encodeURIComponent(q)}` : ""}`);
  return <TicketList rows={rows} view={view} q={q} staff={staff} />;
}
