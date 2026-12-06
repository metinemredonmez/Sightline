import "server-only";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

/** Oturum jetonu yalnız sunucuda okunur (httpOnly, SameSite=Strict). Tarayıcı jetonu hiç görmez. */
export const SESSION_COOKIE = "sl_session";
const API_URL = process.env.API_URL ?? "http://127.0.0.1:4000";
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN ?? "dev-internal-token-not-for-production";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** NET: X-Forwarded-For yalnız güvenilir vekil arkasında okunur; API de bunu yalnız iç jetonla kabul eder. */
async function clientIp() {
  if (process.env.TRUST_PROXY !== "true") return null;
  const xff = (await headers()).get("x-forwarded-for");
  return xff?.split(",").at(-1)?.trim() || null;
}

export async function sessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
  const token = init.token !== undefined ? init.token : await sessionToken();
  const h: Record<string, string> = { "x-internal-token": INTERNAL_TOKEN };
  const ip = await clientIp();
  if (ip) h["x-client-ip"] = ip;
  if (token) h.authorization = `Bearer ${token}`;
  if (init.body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(API_URL + path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: h,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = (await r.json().catch(() => ({}))) as { error?: string; message?: string };
  if (!r.ok) throw new ApiError(r.status, data.error ?? "error", data.message ?? "İstek tamamlanamadı.");
  return data as T;
}

/** Sayfa verisi: oturum yoksa girişe, kayıt yoksa 404'e gider. */
export async function load<T>(path: string): Promise<T> {
  try {
    return await api<T>(path);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect("/login");
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}
