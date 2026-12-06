import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { load } from "@/lib/api";
import type { Me, TicketDetail, TicketRow, UserLite } from "@/lib/types";
import { TicketView } from "./view";

export async function generateMetadata({ params }: { params: Promise<{ number: string }> }): Promise<Metadata> {
  return { title: `TK-${(await params).number}` };
}

export type Similar = { matches: (TicketRow & { score: number })[]; provider: string };

export default async function TicketPage({ params }: { params: Promise<{ number: string }> }) {
  const n = Number((await params).number);
  if (!Number.isInteger(n) || n <= 0) notFound();
  const [d, me] = await Promise.all([load<TicketDetail>(`/tickets/${n}`), load<Me>("/auth/me")]);
  const [similar, users] = await Promise.all([
    d.view === "staff" ? load<Similar>(`/tickets/${n}/similar`) : Promise.resolve<Similar>({ matches: [], provider: "none" }),
    d.permissions.canChangeScope ? load<UserLite[]>("/users") : Promise.resolve<UserLite[]>([]),
  ]);
  return <TicketView d={d} me={me} similar={similar} users={users} />;
}
