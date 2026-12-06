"use server";
/**
 * Sunucu eylemleri: tarayıcıdan gelen her işlem buradan API'ye gider. Next eylemlerde Origin denetimi yapar (CSRF);
 * oturum çerezi SameSite=Strict. Yol parçaları ayrıca doğrulanır; yetki kararı her zaman API'dedir.
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { api, ApiError, SESSION_COOKIE } from "@/lib/api";

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const seg = (v: string) => {
  if (!ID.test(v)) throw new ApiError(400, "bad_request", "Geçersiz kimlik.");
  return v;
};
const num = (v: number) => {
  if (!Number.isInteger(v) || v <= 0) throw new ApiError(400, "bad_request", "Geçersiz numara.");
  return v;
};

async function run<T>(fn: () => Promise<T>, refresh = true): Promise<Result<T>> {
  try {
    const data = await fn();
    if (refresh) revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (e) {
    if (e instanceof ApiError) {
      if (e.status === 401) redirect("/login");
      return { ok: false, error: e.message };
    }
    throw e;
  }
}

async function setSession(token: string) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 12 * 3600,
  });
}
type LoginRes = { token: string; mfaRequired: boolean };

// ---- oturum -----------------------------------------------------------------------------------
export async function login(email: string, password: string): Promise<Result<{ mfaRequired: boolean }>> {
  return run(async () => {
    const r = await api<LoginRes>("/auth/login", { body: { email, password }, token: null });
    await setSession(r.token);
    return { mfaRequired: r.mfaRequired };
  }, false);
}
export async function verifyMfa(code: string) {
  return run(async () => {
    const r = await api<LoginRes>("/auth/mfa/verify", { body: { code } });
    await setSession(r.token);
    return null;
  }, false);
}
export async function demoLogin(email: string) {
  return run(async () => {
    const r = await api<LoginRes>("/auth/demo-login", { body: { email }, token: null });
    await setSession(r.token);
    return null;
  }, false);
}
export async function logout() {
  try {
    await api("/auth/logout", { body: {} });
  } catch {
    /* oturum zaten düşmüş olabilir */
  }
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
export async function mfaSetup() {
  return run(() => api<{ secret: string; uri: string }>("/auth/mfa/setup", { body: {} }), false);
}
export async function mfaEnable(code: string) {
  return run(async () => {
    const r = await api<LoginRes>("/auth/mfa/enable", { body: { code } });
    await setSession(r.token); // SES-02: yetki değişiminde yeni oturum
    return null;
  });
}

// ---- portal ve talepler -----------------------------------------------------------------------
export type Suggestion = { key: string; name: string; score: number; reason: string };
export async function triage(text: string) {
  return run(() => api<{ suggestions: Suggestion[]; provider: string }>("/ai/triage", { body: { text } }), false);
}
export async function createTicket(input: { typeKey: string; fields: Record<string, unknown>; title?: string; description?: string; requesterId?: string; customer?: string }) {
  return run(() => api<{ number: number }>("/tickets", { body: input }));
}
export async function ticketAction(number: number, body: Record<string, unknown>) {
  return run(() => api(`/tickets/${num(number)}/actions`, { body }).then(() => null));
}
export async function addComment(number: number, body: string, visibility: "public" | "internal") {
  return run(() => api(`/tickets/${num(number)}/comments`, { body: { body, visibility } }).then(() => null));
}
export async function aiSummary(number: number) {
  return run(() => api<{ summary: string; provider: string }>(`/tickets/${num(number)}/summary`, { body: {} }), false);
}

// ---- iş emri, onay, kontrol -------------------------------------------------------------------
export async function workOrderAction(id: string, body: Record<string, unknown>) {
  return run(() => api(`/work-orders/${seg(id)}/actions`, { body }).then(() => null));
}
export async function decide(id: string, decision: "approve" | "reject" | "info", reason?: string) {
  return run(() => api(`/approvals/${seg(id)}/decide`, { body: { decision, reason: reason || undefined } }).then(() => null));
}
export async function observeControl(id: string, body: { status: "passed" | "failed" | "waived"; observed?: string; source?: string; evidence?: string }) {
  return run(() => api(`/controls/${seg(id)}/observe`, { body }).then(() => null));
}

// ---- varlık ve yükümlülük ---------------------------------------------------------------------
export async function observeAsset(id: string, observed: Record<string, string | number>, source: string) {
  return run(() => api(`/assets/${seg(id)}/observe`, { body: { observed, source } }).then(() => null));
}
export async function obligationAction(id: string, body: { action: "remove" } | { action: "renew"; until: string; reason: string }) {
  return run(() => api<{ number: number }>(`/obligations/${seg(id)}`, { body }));
}

// ---- denetim ----------------------------------------------------------------------------------
export async function verifyAudit() {
  return run(() => api<{ ok: boolean; checked: number; brokenAt?: string }>("/audit/verify"), false);
}

// ---- yönetim ----------------------------------------------------------------------------------
export async function createProduct(b: { key: string; name: string; description?: string; teamKey: string }) {
  return run(() => api("/admin/products", { body: b }).then(() => null));
}
export async function getRequestType(key: string) {
  return run(() => api<Record<string, unknown>>(`/admin/request-types/${seg(key)}`), false);
}
export async function saveRequestType(b: Record<string, unknown>, existing: boolean) {
  return run(() => api(existing ? `/admin/request-types/${seg(String(b.key ?? ""))}` : "/admin/request-types", { method: existing ? "PUT" : "POST", body: b }).then(() => null));
}
export async function toggleRequestType(key: string) {
  return run(() => api(`/admin/request-types/${seg(key)}/toggle`, { body: {} }).then(() => null));
}
export async function createRule(b: { name: string; productKey?: string; typeKey?: string; field?: string; equals?: string; teamKey: string }) {
  return run(() => api("/admin/rules", { body: b }).then(() => null));
}
export async function toggleRule(id: string) {
  return run(() => api(`/admin/rules/${seg(id)}/toggle`, { body: {} }).then(() => null));
}
export async function createApiClient(name: string) {
  return run(() => api<{ id: string; key: string }>("/admin/api-clients", { body: { name } }));
}
export async function revokeApiClient(id: string) {
  return run(() => api(`/admin/api-clients/${seg(id)}/revoke`, { body: {} }).then(() => null));
}
export async function setRoles(userId: string, roles: string[]) {
  return run(() => api(`/admin/users/${seg(userId)}/roles`, { body: { roles } }).then(() => null));
}
export async function syncConnector(id: string) {
  return run(() => api(`/admin/connectors/${seg(id)}/sync`, { body: {} }).then(() => null));
}
