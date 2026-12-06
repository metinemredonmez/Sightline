import type { Metadata } from "next";
import { load } from "@/lib/api";
import type { Me } from "@/lib/types";
import { SettingsView } from "./view";

export const metadata: Metadata = { title: "Ayarlar" };

export default async function SettingsPage() {
  return <SettingsView me={await load<Me>("/auth/me")} />;
}
