import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { CatalogItem } from "@/lib/types";
import { PortalView } from "./view";

export const metadata: Metadata = { title: "Yeni talep" };

export default async function PortalPage() {
  return <PortalView catalog={await load<CatalogItem[]>("/catalog")} />;
}
