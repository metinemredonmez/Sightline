import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { Obligation } from "@/lib/types";
import { ObligationsView } from "./view";

export const metadata: Metadata = { title: "Yükümlülükler" };

export default async function ObligationsPage() {
  return <ObligationsView rows={await load<Obligation[]>("/obligations?days=120")} />;
}
