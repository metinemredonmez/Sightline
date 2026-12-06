"use client";
/** Sayfaların ortak parçaları: durum etiketleri, süre, stat kutusu, ölçer, eylem kancası ve onaylı eylem penceresi. */
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Icons as I, Modal, Pill, useToast } from "@/components/ingot/shell/kit";
import type { Result } from "@/app/actions";
import { APPROVAL, ASSET, CONTROL, PRIORITY_TONE, since, TICKET_TONE, WORK, type Tone } from "@/lib/format";

export function TicketStatus({ status, label }: { status: string; label: string }) {
  return <Pill tone={TICKET_TONE[status] ?? "neutral"}>{label}</Pill>;
}
const make = (map: Record<string, [string, Tone]>) =>
  function StatusPill({ status }: { status: string }) {
    const [label, tone] = map[status] ?? [status, "neutral" as Tone];
    return <Pill tone={tone}>{label}</Pill>;
  };
export const ApprovalStatus = make(APPROVAL);
export const WorkStatus = make(WORK);
export const ControlStatus = make(CONTROL);
export const AssetStatus = make(ASSET);
export const Priority = ({ p }: { p: string }) => <Pill tone={PRIORITY_TONE[p] ?? "neutral"}>{p}</Pill>;

/** Geçen süre. Sunucu ile tarayıcı saniye farkı uyarı üretmesin diye hidrasyon uyarısı bastırılır. */
export function Since({ at, suffix = "" }: { at: string | null | undefined; suffix?: string }) {
  if (!at) return null;
  return <span suppressHydrationWarning>{since(at)}{suffix}</span>;
}

export function NextStepLine({ who, text, at }: { who: string; text: string; at: string | null }) {
  if (!who && !text) return null;
  return (
    <span className="sl-small">
      {who && <strong style={{ color: "var(--ig-ink)", fontWeight: 500 }}>{who}</strong>}
      {who && " → "}
      {text}
      {at && <> · <Since at={at} /></>}
    </span>
  );
}

/** Stat kutusu (dataviz: etiket, değer, isteğe bağlı açıklama; renk tek başına anlam taşımaz). */
export function Stat({ icon: Ic, label, value, foot }: { icon: (p: { size?: number }) => ReactNode; label: string; value: ReactNode; foot?: ReactNode }) {
  return (
    <div className="ig-card sl-stat">
      <div className="ig-kpi-label"><Ic size={16} />{label}</div>
      <div className="ig-kpi-value">{value}</div>
      {foot && <div className="sl-stat-foot">{foot}</div>}
    </div>
  );
}

/** Oran ölçeri: dolgu düzeyi taşır, iz aynı rampanın açık tonu. Durum ayrıca metinle yazılır. */
export function Meter({ value, target, label }: { value: number | null; target: number; label: string }) {
  if (value === null) return <span className="sl-small">Henüz veri yok</span>;
  const level = value >= target ? "ok" : value >= target - 15 ? "warn" : "crit";
  return (
    <div className="sl-stack" style={{ gap: 6 }}>
      <div className="sl-meter" data-level={level} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
      <span className="sl-small">
        {level === "ok" ? <Pill tone="pos"><I.Check size={12} /> Hedefte</Pill> : <Pill tone={level === "warn" ? "warn" : "neg"}><I.X size={12} /> Hedefin altında</Pill>} hedef %{target}
      </span>
    </div>
  );
}

/** Sunucu eylemini çağırır, sonucu bildirir, sayfayı tazeler. */
export function useAction() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = <T,>(fn: () => Promise<Result<T>>, ok?: string, after?: (data: T) => void) =>
    new Promise<boolean>((resolve) =>
      start(async () => {
        setError(null);
        const r = await fn();
        if (!r.ok) {
          setError(r.error);
          toast(r.error);
          resolve(false);
          return;
        }
        if (ok) toast(ok);
        after?.(r.data);
        router.refresh();
        resolve(true);
      }),
    );
  return { run, pending, error, setError };
}

export type Input = { key: string; label: string; type?: "text" | "textarea" | "number" | "date" | "select" | "checkbox"; required?: boolean; options?: { id: string; label: string }[]; placeholder?: string; help?: string; initial?: string | boolean };

/**
 * Gerekçe ya da çıktı isteyen eylemler için pencere. Zorunlu alanlar boşken gönderilmez.
 * onSubmit değerleri alır, eylem sonucunu döndürür.
 */
export function ActionButton({ label, title, icon: Ic, primary, danger, inputs = [], intro, confirm = "Gönder", ok, onSubmit, disabled }: {
  label: string; title?: string; icon?: (p: { size?: number }) => ReactNode; primary?: boolean; danger?: boolean; inputs?: Input[]; intro?: ReactNode;
  confirm?: string; ok?: string; onSubmit: (v: Record<string, string | boolean>) => Promise<Result<unknown>>; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending, error, setError } = useAction();
  const init = () => Object.fromEntries(inputs.map((i) => [i.key, i.initial ?? (i.type === "checkbox" ? false : i.options?.[0]?.id ?? "")]));
  const [v, setV] = useState<Record<string, string | boolean>>(init);
  const missing = inputs.some((i) => i.required && (typeof v[i.key] === "string" ? !(v[i.key] as string).trim() : !v[i.key]));
  const submit = async () => {
    if (await run(() => onSubmit(v), ok)) setOpen(false);
  };
  const cls = primary ? "ig-primary" : "ig-btn" + (danger ? " ig-danger" : "");
  if (!inputs.length && !intro) {
    return <button className={cls} disabled={pending || disabled} onClick={() => run(() => onSubmit({}), ok)}>{Ic && <Ic size={15} />}{label}</button>;
  }
  return (
    <>
      <button className={cls} disabled={disabled} onClick={() => { setV(init()); setError(null); setOpen(true); }}>{Ic && <Ic size={15} />}{label}</button>
      {open && (
        <Modal
          title={title ?? label}
          onClose={() => setOpen(false)}
          footer={<><button className="ig-btn" onClick={() => setOpen(false)}>Vazgeç</button><button className={danger ? "ig-btn ig-danger" : "ig-primary"} disabled={pending || missing} onClick={submit}>{pending ? "Gönderiliyor…" : confirm}</button></>}
        >
          {intro}
          {inputs.map((i) => <InputField key={i.key} input={i} value={v[i.key]} onChange={(x) => setV((s) => ({ ...s, [i.key]: x }))} />)}
          {error && <div className="sl-error" role="alert">{error}</div>}
        </Modal>
      )}
    </>
  );
}

export function InputField({ input: i, value, onChange }: { input: Input; value: string | boolean | undefined; onChange: (v: string | boolean) => void }) {
  if (i.type === "checkbox") {
    return <label className="sl-check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{i.label}</label>;
  }
  const label = <>{i.label}{i.required && <span className="sl-req"> *</span>}</>;
  return (
    <label className="ig-label">
      <span>{label}</span>
      {i.type === "textarea" ? (
        <textarea className="ig-field sl-area" value={String(value ?? "")} placeholder={i.placeholder} onChange={(e) => onChange(e.target.value)} maxLength={2000} />
      ) : i.type === "select" ? (
        <select className="ig-field" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {i.options?.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      ) : (
        <input className="ig-field" type={i.type ?? "text"} value={String(value ?? "")} placeholder={i.placeholder} onChange={(e) => onChange(e.target.value)} maxLength={500} />
      )}
      {i.help && <span className="sl-help">{i.help}</span>}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="ig-empty" style={{ padding: 18 }}>{children}</p>;
}
