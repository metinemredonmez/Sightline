import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { load } from "@/lib/api";
import type { AssetCard } from "@/lib/types";
import { AssetView } from "./view";

export const metadata: Metadata = { title: "Varlık" };

export default async function AssetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) notFound();
  return <AssetView d={await load<AssetCard>(`/assets/${id}`)} />;
}
