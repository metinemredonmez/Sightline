/** Tarih, süre ve durum biçimleri. Sunucu ve istemci ortak kullanır. */

const TZ = "Europe/Istanbul";
const dateFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: TZ });
const dayFmt = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short", year: "numeric", timeZone: TZ });

type D = string | number | Date | null | undefined;
const toDate = (d: D) => (d === null || d === undefined ? null : new Date(d));

export const fmtDate = (d: D) => { const x = toDate(d); return x ? dateFmt.format(x) : "—"; };
export const fmtDay = (d: D) => { const x = toDate(d); return x ? dayFmt.format(x) : "—"; };

/** "2 sa 14 dk", "3 gün", "12 dk". */
export function duration(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m} dk`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} sa ${m % 60} dk` : `${h} sa`;
  const d = Math.floor(h / 24);
  return h % 24 && d < 3 ? `${d} gün ${h % 24} sa` : `${d} gün`;
}
export const since = (d: D, now = Date.now()) => { const x = toDate(d); return x ? duration(now - +x) : ""; };
export const hours = (h: number | null | undefined) => (h === null || h === undefined ? "—" : h < 24 ? `${h.toLocaleString("tr-TR")} sa` : `${(Math.round((h / 24) * 10) / 10).toLocaleString("tr-TR")} gün`);

export type Tone = "pos" | "neg" | "warn" | "info" | "neutral";

export const TICKET_TONE: Record<string, Tone> = {
  new: "info", awaiting_approval: "warn", waiting_requester: "warn", in_progress: "info", validating: "info",
  resolved: "pos", closed: "neutral", rejected: "neg", cancelled: "neutral",
};
export const APPROVAL: Record<string, [string, Tone]> = {
  waiting: ["Sırada", "neutral"], pending: ["Bekliyor", "warn"], approved: ["Onaylandı", "pos"], rejected: ["Reddedildi", "neg"],
  info_requested: ["Bilgi istendi", "info"], superseded: ["Geçersiz: kapsam değişti", "neutral"], skipped: ["Gerekmedi", "neutral"],
};
export const WORK: Record<string, [string, Tone]> = {
  ready: ["Sırada", "info"], blocked: ["Önceki adımı bekliyor", "neutral"], in_progress: ["Yapılıyor", "info"], done: ["Bitti", "pos"], cancelled: ["İptal", "neutral"],
};
export const CONTROL: Record<string, [string, Tone]> = {
  pending: ["Bekleniyor", "warn"], passed: ["Doğrulandı", "pos"], failed: ["Başarısız", "neg"], waived: ["Muaf tutuldu", "neutral"],
};
export const ASSET: Record<string, [string, Tone]> = { active: ["Aktif", "pos"], retired: ["Kaldırıldı", "neutral"], pending: ["Kuruluyor", "info"] };
export const PRIORITY_TONE: Record<string, Tone> = { P1: "neg", P2: "warn", P3: "neutral", P4: "neutral" };

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toLocaleUpperCase("tr")).join("");
