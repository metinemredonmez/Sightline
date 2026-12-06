"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Card, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { createTicket } from "@/app/actions";
import type { CatalogDetail, Cond, FieldDef, Me, UserLite } from "@/lib/types";

/** API'deki matches() ile aynı kural: koşulu sağlamayan alan görünmez ve gönderilmez. */
export function matches(c: Cond | null | undefined, v: Record<string, unknown>) {
  if (!c) return true;
  const x = v[c.field];
  if (c.equals !== undefined && x !== c.equals) return false;
  if (c.notEquals !== undefined && x === c.notEquals) return false;
  if (c.in && !c.in.includes(String(x))) return false;
  if (c.gt !== undefined && !(typeof x === "number" && x > c.gt)) return false;
  return true;
}

export function FieldInput({ f, value, onChange, users }: { f: FieldDef; value: unknown; onChange: (v: unknown) => void; users: UserLite[] }) {
  const label = <span>{f.label}{f.required && <span className="sl-req"> *</span>}{f.scope && <span className="sl-faint"> · onay kapsamı</span>}</span>;
  if (f.type === "bool") return <label className="sl-check"><input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} />{f.label}{f.scope && <span className="sl-faint"> · onay kapsamı</span>}</label>;
  let input: React.ReactNode;
  if (f.type === "textarea") input = <textarea className="ig-field sl-area" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} maxLength={4000} />;
  else if (f.type === "select") input = (
    <select className="ig-field" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Seçin</option>
      {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  else if (f.type === "user") input = (
    <select className="ig-field" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">Kişi seçin</option>
      {users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.title ? ` · ${u.title}` : ""}</option>)}
    </select>
  );
  else if (f.type === "number") input = <input className="ig-field" type="number" min={f.min} max={f.max} value={value === undefined ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />;
  else if (f.type === "date") input = <input className="ig-field" type="date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)} />;
  else input = <input className="ig-field" value={String(value ?? "")} onChange={(e) => onChange(e.target.value || undefined)} maxLength={300} />;
  return <label className={"ig-label" + (f.type === "textarea" ? " sl-wide" : "")}>{label}{input}{f.help && <span className="sl-help">{f.help}</span>}</label>;
}

export function RequestForm({ type, users, me, initialText }: { type: CatalogDetail; users: UserLite[]; me: Me; initialText: string }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState(initialText);
  const [requesterId, setRequesterId] = useState("");
  const [customer, setCustomer] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const visible = type.spec.fields.filter((f) => matches(f.showIf, values));
  const missing = visible.filter((f) => f.required && f.type !== "bool" && (values[f.key] === undefined || values[f.key] === ""));
  const approvals = type.spec.approvals.filter((a) => matches(a.when, values));
  const plan = type.spec.plan.filter((p) => matches(p.when, values));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length) return setError(`Zorunlu alanlar: ${missing.map((f) => f.label).join(", ")}`);
    const fields = Object.fromEntries(visible.filter((f) => values[f.key] !== undefined).map((f) => [f.key, values[f.key]]));
    start(async () => {
      setError(null);
      const r = await createTicket({ typeKey: type.key, fields, title: title.trim() || undefined, description: description.trim() || undefined, requesterId: requesterId || undefined, customer: customer.trim() || undefined });
      if (!r.ok) return setError(r.error);
      router.push(`/talepler/${r.data.number}`);
    });
  };

  return (
    <>
      <PageHeader title={type.name} sub={type.description} actions={<button className="ig-btn" onClick={() => router.push("/portal")}>Kataloğa dön</button>} />
      <div className="sl-grid-main">
        <Card title="Talep bilgileri" sub="Onay kapsamı işaretli alanlar sonradan değişirse onaylar yenilenir.">
          <form className="sl-form" onSubmit={submit}>
            <div className="sl-form-grid">
              <label className="ig-label sl-wide"><span>Kısa başlık <span className="sl-faint">· boş bırakılırsa formdan oluşur</span></span>
                <input className="ig-field" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
              </label>
              {visible.map((f) => <FieldInput key={f.key} f={f} value={values[f.key]} users={users} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />)}
              <label className="ig-label sl-wide"><span>Açıklama</span>
                <textarea className="ig-field sl-area" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={8000} />
              </label>
              <label className="ig-label"><span>Talep sahibi <span className="sl-faint">· başkası adına açıyorsanız</span></span>
                <select className="ig-field" value={requesterId} onChange={(e) => setRequesterId(e.target.value)}>
                  <option value="">Ben ({me.user.name})</option>
                  {users.filter((u) => u.id !== me.user.id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label className="ig-label"><span>Müşteri / kurum <span className="sl-faint">· varsa</span></span>
                <input className="ig-field" value={customer} onChange={(e) => setCustomer(e.target.value)} maxLength={120} />
              </label>
            </div>
            {error && <div className="sl-error" role="alert">{error}</div>}
            <div className="sl-row"><button className="ig-primary" disabled={pending}><I.Check size={15} />{pending ? "Gönderiliyor…" : "Talebi gönder"}</button></div>
          </form>
        </Card>
        <div className="sl-stack">
          <Card title="Bu talepte ne olacak?" sub="Seçimlerinize göre güncellenir">
            <div className="sl-stack" style={{ gap: 12 }}>
              <div className="sl-stack" style={{ gap: 6 }}>
                <span className="sl-h3">Onaylar</span>
                {approvals.length ? approvals.map((a, i) => <span key={a.label} className="sl-row sl-small"><Pill tone="warn">{i + 1}</Pill>{a.label}</span>) : <span className="sl-small">Onay gerekmiyor.</span>}
              </div>
              <div className="sl-stack" style={{ gap: 6 }}>
                <span className="sl-h3">İş adımları</span>
                {plan.length ? plan.map((p) => <span key={p.title} className="sl-small">• {p.title}</span>) : <span className="sl-small">Sorumlu ekip doğrudan ele alır.</span>}
              </div>
              {type.spec.controls.length > 0 && (
                <div className="sl-stack" style={{ gap: 6 }}>
                  <span className="sl-h3">Teslimde doğrulanacaklar</span>
                  {type.spec.controls.map((c) => <span key={c} className="sl-small">• {c}</span>)}
                  <span className="sl-faint">İş bitti demek yetmez; kontroller kanıtla kapanır.</span>
                </div>
              )}
              {type.spec.sla?.resolveHours && <span className="sl-small">Hedef süre: {type.spec.sla.resolveHours} saat</span>}
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
