"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, FieldRow, Icons as I, Modal, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { addComment, aiSummary, decide, observeControl, ticketAction, workOrderAction } from "@/app/actions";
import { ActionButton, ApprovalStatus, AssetStatus, ControlStatus, Empty, Priority, Since, TicketStatus, useAction, WorkStatus } from "@/components/ui";
import { FieldInput, matches } from "../../portal/[key]/form";
import { fmtDate, fmtDay } from "@/lib/format";
import type { Me, TicketDetail, UserLite, WorkOrder } from "@/lib/types";
import type { Similar } from "./page";

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Evet" : "Hayır") : String(v));

export function TicketView({ d, me, similar, users }: { d: TicketDetail; me: Me; similar: Similar; users: UserLite[] }) {
  const t = d.ticket;
  const p = d.permissions;
  const n = t.number;
  return (
    <>
      <PageHeader
        title={t.title}
        sub={<span className="sl-row"><span>{t.ref} · {t.type}</span><TicketStatus status={t.status} label={t.statusLabel} /><Priority p={t.priority} />{t.overdue && <Pill tone="neg"><I.Clock size={12} /> Hedef süre geçti</Pill>}</span>}
        actions={
          <>
            {p.canClaim && <ActionButton label="Üstlen" icon={I.Hammer} ok="Talep size atandı" onSubmit={() => ticketAction(n, { action: "claim" })} />}
            {p.owner && d.members.length > 0 && (
              <ActionButton label="Ata" icon={I.Users} ok="Atandı" inputs={[{ key: "userId", label: "Kime", type: "select", options: d.members.map((m) => ({ id: m.id, label: m.name })) }]}
                onSubmit={(v) => ticketAction(n, { action: "assign", userId: v.userId })} />
            )}
            {p.canTransfer && (
              <ActionButton label="Aktar" icon={I.Route} ok="Talep aktarıldı" title="Başka ekibe aktar"
                inputs={[
                  { key: "teamKey", label: "Ekip", type: "select", options: d.teams.map((x) => ({ id: x.key, label: x.name })) },
                  { key: "reason", label: "Gerekçe", type: "textarea", required: true },
                  { key: "misroute", label: "Yanlış ekibe yönlendirilmişti (yönlendirme ölçüsüne yazılır)", type: "checkbox" },
                ]}
                onSubmit={(v) => ticketAction(n, { action: "transfer", teamKey: v.teamKey, reason: v.reason, misroute: v.misroute === true })} />
            )}
            {p.canLink && (
              <ActionButton label="Ortak işe bağla" icon={I.PlugConnected} ok="Ortak işe bağlandı" title="Aynı kök neden: ortak işe bağla"
                intro={<p className="sl-small">Kopya iş açılmaz; bu talep bağlandığı iş emrinin durumunu izler ve iş bitince ilerler.</p>}
                inputs={[{ key: "wo", label: "İş emri numarası (İE-)", type: "number", required: true }]}
                onSubmit={(v) => ticketAction(n, { action: "link_work", workOrderNumber: Number(v.wo) })} />
            )}
            {p.canResolve && (
              <ActionButton label="Çözüldü" icon={I.Check} primary ok="Talep sahibine teslim edildi" title="Çözüldü olarak işaretle"
                inputs={[{ key: "reply", label: "Talep sahibine yanıt", type: "textarea", required: true }]}
                onSubmit={(v) => ticketAction(n, { action: "resolve", reply: v.reply })} />
            )}
            {p.canAccept && <ActionButton label="Teslimi kabul et" icon={I.Check} primary ok="Talep kapandı" onSubmit={() => ticketAction(n, { action: "accept" })} />}
            {p.canReopen && <ActionButton label="Yeniden aç" icon={I.Refresh} ok="Talep yeniden açıldı" inputs={[{ key: "reason", label: "Neden", type: "textarea", required: true }]} onSubmit={(v) => ticketAction(n, { action: "reopen", reason: v.reason })} />}
            {p.canChangeScope && t.formFields && <ScopeChange d={d} users={users} />}
            {p.canCancel && <ActionButton label="İptal et" danger icon={I.X} ok="Talep iptal edildi" inputs={[{ key: "reason", label: "Neden", type: "textarea", required: true }]} onSubmit={(v) => ticketAction(n, { action: "cancel", reason: v.reason })} />}
          </>
        }
      />
      <div className="sl-grid-main">
        <div className="sl-stack">
          <StatusCard d={d} />
          {d.approvals.length > 0 && <Approvals d={d} />}
          {d.workOrders.length > 0 && <WorkOrders d={d} meId={me.user.id} />}
          {d.controls.length > 0 && <Controls d={d} />}
          <Timeline d={d} />
        </div>
        <div className="sl-stack">
          <Card title="Ayrıntılar">
            <FieldRow label="Talep sahibi" value={`${t.requester}${t.requesterTitle ? ` · ${t.requesterTitle}` : ""}`} />
            {t.openedBy !== t.requester && <FieldRow label="Açan" value={t.openedBy} />}
            {t.customer && <FieldRow label="Müşteri" value={t.customer} />}
            <FieldRow label="Sorumlu ekip" value={t.ownerTeam} />
            <FieldRow label="Atanan" value={t.assignee ?? "—"} />
            <FieldRow label="Açılış" value={fmtDate(t.createdAt)} />
            <FieldRow label="Hedef" value={fmtDate(t.dueAt)} />
            <FieldRow label="Kaynak" value={t.source === "api" ? "Bağlı uygulama" : t.source === "system" ? "Sistem" : "Portal"} />
            {t.externalRef && <FieldRow label="Dış kayıt" value={<span className="sl-mono">{t.externalRef}</span>} />}
            {t.fields.map((f) => <FieldRow key={f.key} label={f.label} value={<span style={{ whiteSpace: "pre-wrap", textAlign: "right" }}>{f.value}</span>} />)}
            {t.description && <div style={{ paddingTop: 10 }}><p className="sl-small" style={{ marginBottom: 4 }}>Açıklama</p><p className="sl-text">{t.description}</p></div>}
          </Card>
          {d.scopeDiff.length > 0 && (
            <Card title={`Kapsam değişti (sürüm ${t.scopeVersion})`} sub={d.scopes.at(-1)?.reason ?? undefined}>
              <table className="sl-diff"><tbody>
                {d.scopeDiff.map((x) => <tr key={x.key}><td className="sl-small">{t.fields.find((f) => f.key === x.key)?.label ?? x.key}</td><td className="sl-before">{show(x.before)}</td><td className="sl-after">{show(x.after)}</td></tr>)}
              </tbody></table>
              <p className="sl-faint" style={{ marginTop: 8 }}>Önceki onaylar bu kapsam için geçersiz sayıldı; yeni onay istendi.</p>
            </Card>
          )}
          {d.assets.length > 0 && (
            <Card title="Varlıklar" sub="Bu talepten doğan ya da etkilenen kayıtlar">
              {d.assets.map((a) => (
                <Link key={a.id} href={`/varliklar/${a.id}`} className="sl-item">
                  <div className="sl-item-main"><span className="ig-strong">{a.code} · {a.name}</span>{a.expires_at && <span className="sl-small">Bitiş: {fmtDay(a.expires_at)}</span>}</div>
                  <AssetStatus status={a.status} />
                </Link>
              ))}
            </Card>
          )}
          {d.linkedWork.length > 0 && (
            <Card title="Bağlı ortak iş" sub="Bu talep aşağıdaki işin sonucunu bekliyor">
              {d.linkedWork.map((w) => (
                <div key={w.ref} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{w.ref} · {w.title}</span><span className="sl-small">{w.team}{w.ticket ? ` · ${w.ticket}` : ""}</span></div><WorkStatus status={w.status} /></div>
              ))}
            </Card>
          )}
          {d.view === "staff" && (
            <Card title="Benzer açık talepler" sub={similar.provider === "unavailable" ? "Benzerlik servisi şu an kapalı" : "Aynı sorunu tekrar çözmemek için"}>
              {similar.matches.length === 0 && <Empty>Benzer kayıt yok.</Empty>}
              {similar.matches.map((m) => (
                <Link key={m.number} href={`/talepler/${m.number}`} className="sl-item">
                  <div className="sl-item-main"><span className="ig-strong">{m.ref} · {m.title}</span><span className="sl-small">{m.statusLabel} · {m.ownerTeam}</span></div>
                  <Pill tone="neutral">%{Math.round(m.score * 100)}</Pill>
                </Link>
              ))}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function StatusCard({ d }: { d: TicketDetail }) {
  const t = d.ticket;
  const { run, pending } = useAction();
  const [ai, setAi] = useState<{ summary: string; provider: string } | null>(null);
  return (
    <Card title="Durum" sub="Talep sahibinin gördüğü özet" action={<button className="ig-ghost" disabled={pending} onClick={() => run(() => aiSummary(t.number), undefined, setAi)}><I.Sparkles size={14} />{pending ? "Yazıyor…" : "Sade dille özetle"}</button>}>
      <div className="sl-stack" style={{ gap: 12 }}>
        {t.next.kind !== "none" && (
          <div className="sl-next">
            <I.Clock size={16} />
            <div className="sl-stack" style={{ gap: 2 }}>
              <span>Şu an <strong>{t.next.who || "—"}</strong> · {t.next.text}</span>
              {t.next.since && <span className="sl-small"><Since at={t.next.since} suffix=" bekliyor" /></span>}
            </div>
          </div>
        )}
        <p className="sl-text">{d.summary}</p>
        {ai && <div className="sl-note"><strong>{ai.provider === "claude" ? "Claude özeti" : "Özet"}:</strong> {ai.summary}</div>}
      </div>
    </Card>
  );
}

function Approvals({ d }: { d: TicketDetail }) {
  return (
    <Card title="Onaylar" sub="Sırayla; kapsam değişirse yenilenir. Kimse kendi talebini onaylayamaz.">
      {d.approvals.map((a) => (
        <div key={a.id} className="sl-item">
          <div className="sl-item-main">
            <div className="sl-row"><span className="ig-strong">{a.label}</span><ApprovalStatus status={a.status} />{a.scopeVersion > 1 && <span className="sl-faint">kapsam v{a.scopeVersion}</span>}</div>
            <span className="sl-small">
              {a.decidedBy ? `${a.decidedBy} · ${fmtDate(a.decidedAt)}` : a.approver}
              {a.status === "pending" && a.activatedAt && <> · <Since at={a.activatedAt} suffix=" bekliyor" /></>}
            </span>
            {a.reason && <span className="sl-small">“{a.reason}”</span>}
          </div>
          {a.canDecide && (
            <div className="sl-row">
              <ActionButton label="Onayla" primary icon={I.Check} ok="Onaylandı" inputs={[{ key: "reason", label: "Not (isteğe bağlı)", type: "textarea" }]} onSubmit={(v) => decide(a.id, "approve", String(v.reason ?? ""))} />
              <ActionButton label="Bilgi iste" icon={I.Mail} ok="Talep sahibine soruldu" inputs={[{ key: "reason", label: "Ne eksik?", type: "textarea", required: true }]} onSubmit={(v) => decide(a.id, "info", String(v.reason))} />
              <ActionButton label="Reddet" danger icon={I.X} ok="Reddedildi" inputs={[{ key: "reason", label: "Red gerekçesi", type: "textarea", required: true }]} onSubmit={(v) => decide(a.id, "reject", String(v.reason))} />
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}

function WorkOrders({ d, meId }: { d: TicketDetail; meId: string }) {
  const done = d.workOrders.filter((w) => w.status === "done").length;
  const live = d.workOrders.filter((w) => w.status !== "cancelled").length;
  return (
    <Card title="İş emirleri" sub={`${done}/${live} tamamlandı · bağımlı adım, önceki bitince sıraya girer ve çıktısını alır`}>
      {d.workOrders.map((w) => <WorkOrderRow key={w.id} w={w} meId={meId} />)}
    </Card>
  );
}

function WorkOrderRow({ w, meId }: { w: WorkOrder; meId: string }) {
  const outs = Object.entries(w.outputs ?? {});
  const ins = Object.entries(w.inputs ?? {});
  return (
    <div className="sl-item" style={{ opacity: w.status === "cancelled" ? 0.6 : 1 }}>
      <div className="sl-item-main">
        <div className="sl-row"><span className="sl-faint">{w.ref}</span><span className="ig-strong">{w.title}</span><WorkStatus status={w.status} />{w.linkedTickets > 0 && <Pill tone="info">{w.linkedTickets} talep bağlı</Pill>}</div>
        <span className="sl-small">
          {w.team}{w.assignee ? ` · ${w.assignee}` : " · atanmadı"}
          {w.dependsOn.length > 0 && ` · önce: ${w.dependsOn.join(", ")}`}
          {w.status === "in_progress" && w.startedAt && <> · <Since at={w.startedAt} suffix=" önce başladı" /></>}
          {w.status === "done" && w.completedAt && ` · ${fmtDate(w.completedAt)}`}
        </span>
        {w.waitingReason && <span className="sl-small" style={{ color: "var(--ig-warn-ink)" }}>Bekliyor: {w.waitingReason}</span>}
        {ins.length > 0 && w.status !== "done" && <span className="sl-faint">Girdi: {ins.map(([k, v]) => `${k}=${show(v)}`).join(" · ")}</span>}
        {outs.length > 0 && <span className="sl-small">Çıktı: {outs.map(([k, v]) => `${w.outputSpec.find((o) => o.key === k)?.label ?? k}: ${show(v)}`).join(" · ")}</span>}
        {w.result && <span className="sl-small">Not: {w.result}</span>}
      </div>
      {w.canAct && !["done", "cancelled", "blocked"].includes(w.status) && (
        <div className="sl-row">
          {!w.assignee && <ActionButton label="Üstlen" ok="Size atandı" onSubmit={() => workOrderAction(w.id, { action: "assign", userId: meId })} />}
          {w.status === "ready" && <ActionButton label="Başla" icon={I.Play} ok="Başladı" onSubmit={() => workOrderAction(w.id, { action: "start" })} />}
          {w.status === "in_progress" && <CompleteButton w={w} />}
          <ActionButton label="Beklet" icon={I.Pause} ok="Bekleme nedeni yazıldı" inputs={[{ key: "reason", label: "Neyi bekliyor?", required: true }]} onSubmit={(v) => workOrderAction(w.id, { action: "wait", reason: v.reason })} />
          <ActionButton label="Başarısız" danger ok="Başarısız işaretlendi" inputs={[{ key: "reason", label: "Ne oldu?", type: "textarea", required: true }]} onSubmit={(v) => workOrderAction(w.id, { action: "fail", reason: v.reason })} />
        </div>
      )}
    </div>
  );
}

export function CompleteButton({ w }: { w: { id: string; outputSpec: { key: string; label: string; type?: "text" | "number" }[] } }) {
  return (
    <ActionButton label="Tamamla" primary icon={I.Check} ok="İş tamamlandı" title="İşi tamamla"
      intro={w.outputSpec.length ? <p className="sl-small">Çıktılar bağımlı adımlara girdi olarak aktarılır.</p> : undefined}
      inputs={[...w.outputSpec.map((o) => ({ key: "o_" + o.key, label: o.label, type: (o.type === "number" ? "number" : "text") as "number" | "text", required: true })), { key: "note", label: "Not", type: "textarea" as const }]}
      onSubmit={(v) => {
        const outputs = Object.fromEntries(w.outputSpec.map((o) => [o.key, o.type === "number" ? Number(v["o_" + o.key]) : String(v["o_" + o.key]).trim()]));
        return workOrderAction(w.id, { action: "complete", outputs: w.outputSpec.length ? outputs : undefined, note: String(v.note ?? "").trim() || undefined });
      }} />
  );
}

function Controls({ d }: { d: TicketDetail }) {
  return (
    <Card title="Kontroller" sub="İşin bitmesi yetmez: sonuç gözlemle ya da kanıtla doğrulanır">
      {d.controls.map((c) => (
        <div key={c.id} className="sl-item">
          <div className="sl-item-main">
            <div className="sl-row"><span className="ig-strong">{c.label}</span><ControlStatus status={c.status} /></div>
            <span className="sl-small">Beklenen: {c.expected} · {c.team}</span>
            {(c.observed || c.source) && <span className="sl-small">Gözlenen: {c.observed ?? "—"}{c.source ? ` · kaynak: ${c.source}` : ""}{c.checkedAt ? ` · ${fmtDate(c.checkedAt)}` : ""}{c.checkedBy ? ` · ${c.checkedBy}` : ""}</span>}
            {c.evidence && <span className="sl-small">Kanıt: {c.evidence}</span>}
          </div>
          {(c.status === "pending" || c.status === "failed") && (
            <div className="sl-row">
              {c.canAct && <ActionButton label="Doğrulandı" primary ok="Kontrol geçti" inputs={[{ key: "observed", label: "Ne gözlendi?", required: true }, { key: "source", label: "Kaynak (sistem, rapor)", required: true }, { key: "evidence", label: "Kanıt bağlantısı ya da notu", type: "textarea" }]}
                onSubmit={(v) => observeControl(c.id, { status: "passed", observed: String(v.observed), source: String(v.source), evidence: String(v.evidence || "") || undefined })} />}
              {c.canAct && <ActionButton label="Başarısız" danger ok="Kontrol başarısız" inputs={[{ key: "observed", label: "Ne gözlendi?", required: true }, { key: "source", label: "Kaynak", required: true }]}
                onSubmit={(v) => observeControl(c.id, { status: "failed", observed: String(v.observed), source: String(v.source) })} />}
              {c.canWaive && <ActionButton label="Muaf tut" ok="Muafiyet kaydedildi" title="Kontrolden muaf tut" intro={<div className="sl-warnbox">Muafiyet denetim kaydına yazılır ve kanıt oranında ayrı sayılır.</div>}
                inputs={[{ key: "evidence", label: "Gerekçe ve telafi edici kontrol", type: "textarea", required: true }]}
                onSubmit={(v) => observeControl(c.id, { status: "waived", evidence: String(v.evidence) })} />}
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}

function Timeline({ d }: { d: TicketDetail }) {
  const p = d.permissions;
  const [body, setBody] = useState("");
  const [internal, setInternal] = useState(false);
  const { run, pending, error } = useAction();
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    if (await run(() => addComment(d.ticket.number, body.trim(), internal ? "internal" : "public"), internal ? "İç not eklendi" : "Yanıt gönderildi")) setBody("");
  };
  return (
    <Card title="Geçmiş ve yazışma" sub={d.view === "staff" ? "İç notlar talep sahibine görünmez" : undefined}>
      <div className="sl-tl">
        {d.timeline.map((e) => (
          <div key={e.id} className="sl-tl-item" data-kind={e.type} data-internal={e.internal}>
            <span className="sl-tl-dot" aria-hidden />
            <div>
              <div className="sl-row" style={{ gap: 6 }}>
                <span className="ig-strong" style={{ fontSize: 13 }}>{e.actor || "Sistem"}</span>
                {e.internal && <Pill tone="warn">İç</Pill>}
                <span className="sl-faint">{fmtDate(e.at)}</span>
              </div>
              {e.type === "comment" ? <div className="sl-bubble"><p className="sl-text">{e.text}</p></div> : <p className="sl-small" style={{ margin: "2px 0 0" }}>{e.text}</p>}
            </div>
          </div>
        ))}
      </div>
      {p.canComment && (
        <form className="sl-form" onSubmit={send} style={{ marginTop: 8 }}>
          <textarea className="ig-field sl-area" value={body} onChange={(e) => setBody(e.target.value)} maxLength={8000} aria-label="Mesaj" placeholder={internal ? "Ekip içi not" : "Mesajınız"} />
          {error && <div className="sl-error" role="alert">{error}</div>}
          <div className="sl-between">
            {p.canInternal ? <label className="sl-check"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />İç not (talep sahibi görmez)</label> : <span />}
            <button className="ig-primary" disabled={pending || !body.trim()}><I.Mail size={15} />{internal ? "Not ekle" : "Gönder"}</button>
          </div>
        </form>
      )}
    </Card>
  );
}

function ScopeChange({ d, users }: { d: TicketDetail; users: UserLite[] }) {
  const defs = d.ticket.formFields ?? [];
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, unknown>>(d.ticket.rawFields ?? {});
  const [reason, setReason] = useState("");
  const { run, pending, error } = useAction();
  const visible = defs.filter((f) => matches(f.showIf, values));
  const submit = async () => {
    const fields = Object.fromEntries(visible.filter((f) => values[f.key] !== undefined).map((f) => [f.key, values[f.key]]));
    if (await run(() => ticketAction(d.ticket.number, { action: "change_scope", fields, reason: reason.trim() }), "Kapsam güncellendi; onaylar yenilendi")) setOpen(false);
  };
  return (
    <>
      <button className="ig-btn" onClick={() => { setValues(d.ticket.rawFields ?? {}); setOpen(true); }}><I.Settings size={15} />Kapsamı değiştir</button>
      {open && (
        <Modal title="Kapsamı değiştir" onClose={() => setOpen(false)}
          footer={<><button className="ig-btn" onClick={() => setOpen(false)}>Vazgeç</button><button className="ig-primary" disabled={pending || reason.trim().length < 3} onClick={submit}>{pending ? "Kaydediliyor…" : "Kaydet"}</button></>}>
          <div className="sl-warnbox">Onay kapsamındaki bir alan değişirse verilmiş onaylar geçersiz sayılır ve onaycılara farkla birlikte yeniden sorulur.</div>
          <div className="sl-stack" style={{ maxHeight: "50vh", overflow: "auto", paddingRight: 4 }}>
            {visible.map((f) => <FieldInput key={f.key} f={f} value={values[f.key]} users={users} onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))} />)}
          </div>
          <label className="ig-label">Değişiklik nedeni<span className="sl-req"> *</span><textarea className="ig-field sl-area" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></label>
          {error && <div className="sl-error" role="alert">{error}</div>}
        </Modal>
      )}
    </>
  );
}
