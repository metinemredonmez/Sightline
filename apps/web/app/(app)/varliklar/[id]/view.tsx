"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, FieldRow, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { obligationAction, observeAsset } from "@/app/actions";
import { ActionButton, ApprovalStatus, AssetStatus, ControlStatus, Empty, WorkStatus } from "@/components/ui";
import { fmtDate, fmtDay } from "@/lib/format";
import type { AssetCard } from "@/lib/types";

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Evet" : "Hayır") : String(v));

export function AssetView({ d }: { d: AssetCard }) {
  const a = d.asset;
  const router = useRouter();
  const keys = [...new Set([...Object.keys(a.approved), ...Object.keys(a.observed)])];
  const drifted = new Set(d.drift.map((x) => x.key));
  const expiry = d.drift.find((x) => x.key === "süre");
  return (
    <>
      <PageHeader
        title={`${a.code} · ${a.name}`}
        sub={<span className="sl-row"><span>{a.kindLabel}{a.environment ? ` · ${a.environment}` : ""}</span><AssetStatus status={a.status} />{d.drift.length > 0 && <Pill tone="neg"><I.X size={12} /> {d.drift.length} sapma</Pill>}</span>}
        actions={
          <>
            {a.canObserve && a.status === "active" && Object.keys(a.approved).length > 0 && (
              <ActionButton label="Gözlem gir" icon={I.Eye} ok="Gözlem kaydedildi" title="Gözlenen değerleri gir"
                intro={<p className="sl-small">Bağlayıcı yoksa ya da elle doğrulandıysa gözlenen değeri yazın; onaylanandan farklıysa sapma olarak işaretlenir.</p>}
                inputs={[...Object.keys(a.approved).map((k) => ({ key: "v_" + k, label: k, initial: show(a.observed[k] ?? a.approved[k]) })), { key: "source", label: "Kaynak", required: true, initial: "Elle doğrulama" }]}
                onSubmit={(v) => observeAsset(a.id, Object.fromEntries(Object.keys(a.approved).map((k) => { const raw = String(v["v_" + k]).trim(); return [k, typeof a.approved[k] === "number" && raw !== "" && !Number.isNaN(Number(raw)) ? Number(raw) : raw]; })), String(v.source))} />
            )}
            {a.canManage && a.expires_at && (
              <>
                <ActionButton label="Süreyi yenile" icon={I.Refresh} ok="Yenileme talebi açıldı" title="Yenileme: yeni karar"
                  intro={<p className="sl-small">Yenileme otomatik uzatma değildir; gerekçeyle yeni onaya gider.</p>}
                  inputs={[{ key: "until", label: "Yeni bitiş tarihi", type: "date", required: true }, { key: "reason", label: "Neden hâlâ gerekli?", type: "textarea", required: true }]}
                  onSubmit={async (v) => { const r = await obligationAction(a.id, { action: "renew", until: String(v.until), reason: String(v.reason) }); if (r.ok) router.push(`/talepler/${r.data.number}`); return r; }} />
                <ActionButton label="Kaldır" danger icon={I.Trash} ok="Kaldırma işi açıldı" title="Kaldırma işi aç"
                  intro={<p className="sl-small">Sorumlu ekibe kaldırma iş emri açılır; varlık iş bitip doğrulanınca kaldırılmış sayılır.</p>}
                  confirm="Kaldırma işi aç" inputs={[]}
                  onSubmit={async () => { const r = await obligationAction(a.id, { action: "remove" }); if (r.ok) router.push(`/talepler/${r.data.number}`); return r; }} />
              </>
            )}
          </>
        }
      />
      {expiry && <div className="sl-warnbox" role="alert">Onaylanan süre {show(expiry.approved)} tarihinde doldu, kaynak hâlâ aktif.</div>}
      <div className="sl-grid-main">
        <div className="sl-stack">
          <Card title="Onaylanan ↔ gözlenen" sub={a.observed_at ? `Son gözlem: ${fmtDate(a.observed_at)} · ${a.observed_source ?? ""}` : "Henüz gözlem yok"}>
            {keys.length === 0 ? <Empty>Karşılaştırılacak değer yok.</Empty> : (
              <table className="sl-diff">
                <thead><tr><td className="sl-small">Alan</td><td className="sl-small">Onaylanan</td><td className="sl-small">Gözlenen</td><td /></tr></thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k}>
                      <td className="sl-small">{k}</td>
                      <td>{show(a.approved[k])}</td>
                      <td className={drifted.has(k) ? "sl-before" : undefined} style={drifted.has(k) ? { textDecoration: "none", fontWeight: 600 } : undefined}>{show(a.observed[k])}</td>
                      <td>{drifted.has(k) ? <Pill tone="neg"><I.X size={12} /> Sapma</Pill> : a.observed[k] !== undefined ? <Pill tone="pos"><I.Check size={12} /> Uyumlu</Pill> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card title="Neden var?" sub="Kaynak talep ve verilen kararlar">
            {!d.origin ? <Empty>Bu varlık bir talepten doğmadı (içe aktarılmış).</Empty> : (
              <div className="sl-stack" style={{ gap: 10 }}>
                <span><Link className="sl-link" href={`/talepler/${d.origin.number}`}>{d.origin.ref}</Link> · {d.origin.title} · {d.origin.requester} · {fmtDay(d.origin.createdAt)}</span>
                {d.origin.justification && <p className="sl-text">{d.origin.justification}</p>}
                {d.origin.decisions.map((x, i) => <span key={i} className="sl-row sl-small"><ApprovalStatus status={x.status} />{x.label} · {x.by} · {fmtDate(x.at)}</span>)}
              </div>
            )}
          </Card>
          {d.controls.length > 0 && (
            <Card title="Kontroller">
              {d.controls.map((c, i) => (
                <div key={i} className="sl-item">
                  <div className="sl-item-main"><span className="ig-strong">{c.label}</span><span className="sl-small">{c.observed ?? "—"}{c.source ? ` · ${c.source}` : ""}{c.checkedAt ? ` · ${fmtDate(c.checkedAt)}` : ""}</span></div>
                  <ControlStatus status={c.status} />
                </div>
              ))}
            </Card>
          )}
        </div>
        <div className="sl-stack">
          <Card title="Kayıt">
            <FieldRow label="Sahip" value={a.ownerActive ? a.owner : <Pill tone="warn">{a.owner ? `${a.owner} (ayrıldı)` : "Sahipsiz"}</Pill>} />
            <FieldRow label="Sorumlu ekip" value={a.team} />
            {a.hostname && <FieldRow label="Hostname" value={<span className="sl-mono">{a.hostname}</span>} />}
            {a.ip && <FieldRow label="IP" value={<span className="sl-mono">{a.ip}</span>} />}
            {a.service && <FieldRow label="Hizmet" value={a.service} />}
            {a.external_id && <FieldRow label="Dış kimlik" value={<span className="sl-mono">{a.external_id}</span>} />}
            <FieldRow label="Oluşturma" value={fmtDay(a.created_at)} />
            <FieldRow label="Bitiş" value={fmtDay(a.expires_at)} />
            {a.retired_at && <FieldRow label="Kaldırılma" value={fmtDay(a.retired_at)} />}
          </Card>
          <Card title="İlgili talepler">
            {d.related.length === 0 && <Empty>Yok.</Empty>}
            {d.related.map((r) => <Link key={r.number} href={`/talepler/${r.number}`} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{r.ref} · {r.title}</span></div><Pill tone="neutral">{r.statusLabel}</Pill></Link>)}
          </Card>
          {d.openWork.length > 0 && (
            <Card title="Açık işler">
              {d.openWork.map((w) => <div key={w.ref} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{w.ref} · {w.title}</span><span className="sl-small">{w.team}</span></div><WorkStatus status={w.status} /></div>)}
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
