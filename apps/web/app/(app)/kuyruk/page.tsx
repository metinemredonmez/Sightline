import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { Me, Queue } from "@/lib/types";
import { QueueView } from "./view";

export const metadata: Metadata = { title: "İş kuyruğu" };

export default async function QueuePage({ searchParams }: { searchParams: Promise<{ gorunum?: string; kapsam?: string }> }) {
  const sp = await searchParams;
  const me = await load<Me>("/auth/me");
  const broad = me.user.roles.some((r) => ["admin", "auditor", "portfolio"].includes(r));
  const scope = sp.kapsam === "tum" && broad ? "all" : me.user.teams.length ? "team" : broad ? "all" : "team";
  const data = await load<Queue>(`/queue?scope=${scope}`);
  return <QueueView data={data} board={sp.gorunum === "pano"} scope={scope} broad={broad} hasTeam={me.user.teams.length > 0} />;
}
