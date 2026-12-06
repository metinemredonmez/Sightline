import type { Metadata } from "next";
import { api, ApiError } from "@/lib/api";
import { LoginView, type Persona } from "./view";

export const metadata: Metadata = { title: "Giriş" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ adim?: string }> }) {
  const { adim } = await searchParams;
  let personas: Persona[] = [];
  try {
    personas = await api<Persona[]>("/auth/demo-users", { token: null });
  } catch (e) {
    if (!(e instanceof ApiError)) throw e; // demo kapalıysa liste yok
  }
  return <LoginView personas={personas} mfa={adim === "mfa"} />;
}
