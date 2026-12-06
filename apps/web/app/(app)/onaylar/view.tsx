"use client";
import Link from "next/link";
import { Card, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { decide } from "@/app/actions";
import { ActionButton, ApprovalStatus, Empty, Since } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import type { ApprovalCard } from "@/lib/types";

export function ApprovalsView({ items }: { items: ApprovalCard[] }) {
  const open = items.filter((x) => x.status === "pending" || x.status === "info_requested");
  const done = items.filter((x) => !open.includes(x));
  return (
    <>
      <PageHeader title="Onaylar" sub="Karar için gereken her şey tek kartta: gerekçe, kapsam, risk, değişen alanlar ve önceki kararlar." />
      {open.length === 0 && <Card><Empty>Kararınızı bekleyen onay yok.</Empty></Card>}
      {open.map((a) => <ApprovalItem key={a.id} a={a} />)}
      {done.length > 0 && (
        <Card title="Son kararlarım" sub="Son 14 gün">
          {done.map((a) => (
            <div key={a.id} className="sl-item">
              <div className="sl-item-main">
                <span className="ig-strong">{a.label}</span>
                <span className="sl-small"><Link className="sl-link" href={`/talepler/${a.ticket.number}`}>{a.ticket.ref}</Link> · {a.ticket.title} · {fmtDate(a.decidedAt)}</span>
                {a.reason && <span className="sl-small">“{a.reason}”</span>}
              </div>
              <ApprovalStatus status={a.status} />
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

function ApprovalItem({ a }: { a: ApprovalCard }) {
  return (
    <Card
      title={<span className="sl-row">{a.label}<ApprovalStatus status={a.status} />{a.asRole && <Pill tone="neutral">{a.asRole} olarak</Pill>}</span>}
      sub={<><Link className="sl-link" href={`/talepler/${a.ticket.number}`}>{a.ticket.ref}</Link> · {a.ticket.title} · talep eden {a.ticket.requester}{a.ticket.openedBy !== a.ticket.requester ? ` (açan ${a.ticket.openedBy})` : ""} · <Since at={a.waitingSince} suffix=" bekliyor" /></>}
      action={
        a.status === "pending" ? (
          <div className="sl-row">
            <ActionButton label="Onayla" primary icon={I.Check} ok="Onaylandı" inputs={[{ key: "reason", label: "Not (isteğe bağlı)", type: "textarea" }]} onSubmit={(v) => decide(a.id, "approve", String(v.reason ?? ""))} />
            <ActionButton label="Bilgi iste" icon={I.Mail} ok="Talep sahibine soruldu" inputs={[{ key: "reason", label: "Ne eksik?", type: "textarea", required: true }]} onSubmit={(v) => decide(a.id, "info", String(v.reason))} />
            <ActionButton label="Reddet" danger icon={I.X} ok="Reddedildi" inputs={[{ key: "reason", label: "Red gerekçesi", type: "textarea", required: true }]} onSubmit={(v) => decide(a.id, "reject", String(v.reason))} />
          </div>
        ) : <Pill tone="info">Talep sahibinin yanıtı bekleniyor</Pill>
      }
    >
      <div className="sl-stack" style={{ gap: 14 }}>
        {a.risks.length > 0 && <div className="sl-row">{a.risks.map((r) => <Pill key={r} tone="warn"><I.Shield size={12} /> {r}</Pill>)}</div>}
        {a.diff.length > 0 && (
          <div className="sl-stack" style={{ gap: 6 }}>
            <span className="sl-h3">Değişen kapsam (v{a.scopeVersion - 1} → v{a.scopeVersion})</span>
            {a.changeReason && <span className="sl-small">Neden: {a.changeReason}</span>}
            <table className="sl-diff"><tbody>{a.diff.map((d) => <tr key={d.label}><td className="sl-small">{d.label}</td><td className="sl-before">{d.before}</td><td className="sl-after">{d.after}</td></tr>)}</tbody></table>
          </div>
        )}
        {a.justification && <div className="sl-stack" style={{ gap: 4 }}><span className="sl-h3">Gerekçe</span><p className="sl-text">{a.justification}</p></div>}
        <div className="ig-grid-2">
          <div className="sl-stack" style={{ gap: 4 }}>
            <span className="sl-h3">Onaylanacak kapsam</span>
            <dl className="sl-kv">{a.scope.map((s) => <div key={s.key} style={{ display: "contents" }}><dt>{s.label}</dt><dd>{s.value}</dd></div>)}</dl>
          </div>
          <div className="sl-stack" style={{ gap: 10 }}>
            {a.affected.length > 0 && (
              <div className="sl-stack" style={{ gap: 4 }}>
                <span className="sl-h3">Etkilenen varlıklar</span>
                {a.affected.map((x) => <span key={x.code} className="sl-small">{x.code} · {x.name}</span>)}
              </div>
            )}
            {a.history.length > 0 && (
              <div className="sl-stack" style={{ gap: 4 }}>
                <span className="sl-h3">Diğer onay adımları</span>
                {a.history.map((h, i) => <span key={i} className="sl-row sl-small"><ApprovalStatus status={h.status} />{h.label} · {h.by}{h.scopeVersion !== a.scopeVersion ? ` · v${h.scopeVersion}` : ""}</span>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}
