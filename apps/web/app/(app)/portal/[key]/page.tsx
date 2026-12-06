import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { CatalogDetail, Me, UserLite } from "@/lib/types";
import { RequestForm } from "./form";

export const metadata: Metadata = { title: "Talep formu" };

export default async function FormPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ metin?: string }> }) {
  const { key } = await params;
  const { metin } = await searchParams;
  if (!/^[a-z][a-z0-9-]{0,60}$/.test(key)) return null;
  const [type, users, me] = await Promise.all([load<CatalogDetail>(`/catalog/${key}`), load<UserLite[]>("/users"), load<Me>("/auth/me")]);
  return <RequestForm type={type} users={users} me={me} initialText={metin?.slice(0, 500) ?? ""} />;
}
