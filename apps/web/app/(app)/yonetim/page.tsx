import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { AdminOverview, Me } from "@/lib/types";
import { AdminView } from "./view";

export const metadata: Metadata = { title: "Yönetim" };

export default async function AdminPage() {
  const me = await load<Me>("/auth/me");
  if (!me.user.roles.includes("admin")) {
    return <div className="ig-card"><h1 className="ig-title">Yönetim</h1><p className="sl-text">Bu bölüm yalnız yöneticiler içindir.</p></div>;
  }
  return <AdminView d={await load<AdminOverview>("/admin/overview")} meId={me.user.id} />;
}
