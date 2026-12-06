import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { AssetRow } from "@/lib/types";
import { AssetsView } from "./view";

export const metadata: Metadata = { title: "Varlıklar" };

export default async function AssetsPage() {
  return <AssetsView rows={await load<AssetRow[]>("/assets")} />;
}
