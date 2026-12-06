"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { obligationAction } from "@/app/actions";
import { ActionButton, Empty } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import type { Obligation } from "@/lib/types";

const GROUPS: { title: string; sub: string; test: (o: Obligation) => boolean }[] = [
  { title: "Süresi geçmiş", sub: "Onaylanan süre doldu; kaynak hâlâ aktif", test: (o) => o.expired },
  { title: "7 gün içinde", sub: "Şimdi karar verin: yenile ya da kaldır", test: (o) => !o.expired && (o.daysLeft ?? 99) <= 7 },
  { title: "30 gün içinde", sub: "", test: (o) => !o.expired && (o.daysLeft ?? 99) > 7 && (o.daysLeft ?? 99) <= 30 },
  { title: "Daha sonra", sub: "120 güne kadar", test: (o) => !o.expired && (o.daysLeft ?? 99) > 30 },
];

export function ObligationsView({ rows }: { rows: Obligation[] }) {
  const router = useRouter();
  return (
    <>
      <PageHeader title="Yükümlülükler" sub="Süreli erişim, firewall kuralı, risk istisnası ve sertifikalar. Yenileme yeni bir karardır; süre dolunca kaldırma işi kendiliğinden açılır." />
      {GROUPS.map((g) => {
        const list = rows.filter(g.test);
        return (
          <Card key={g.title} title={<span className="sl-row">{g.title}<Pill tone={g.title === "Süresi geçmiş" && list.length ? "neg" : "neutral"}>{list.length}</Pill></span>} sub={g.sub || undefined}>
            {list.length === 0 && <Empty>Kayıt yok.</Empty>}
            {list.map((o) => (
              <div key={o.id} className="sl-item">
                <div className="sl-item-main">
                  <div className="sl-row"><span className="sl-faint">{o.code}</span><Link href={`/varliklar/${o.id}`} className="ig-strong">{o.name}</Link><Pill tone="neutral">{o.kindLabel}</Pill></div>
                  <span className="sl-small">
                    Sorumlu: {o.ownerActive ? o.responsible : <span style={{ color: "var(--ig-warn-ink)" }}>{o.responsible}</span>} · bitiş {fmtDay(o.expiresAt)}
                    {o.expired ? ` · ${Math.abs(o.daysLeft ?? 0)} gün önce doldu` : ` · ${o.daysLeft} gün kaldı`}
                  </span>
                  {o.followup && <span className="sl-small">Açık iş: <Link className="sl-link" href={`/talepler/${o.followup.number}`}>{o.followup.ref}</Link> · {o.followup.statusLabel}</span>}
                </div>
                {o.canManage && !o.followup && (
                  <div className="sl-row">
                    <ActionButton label="Yenile" icon={I.Refresh} ok="Yenileme talebi açıldı" title={`${o.code} süresini yenile`}
                      intro={<p className="sl-small">Yenileme gerekçeyle yeniden onaya gider; otomatik uzatma yoktur.</p>}
                      inputs={[{ key: "until", label: "Yeni bitiş tarihi", type: "date", required: true }, { key: "reason", label: "Neden hâlâ gerekli?", type: "textarea", required: true }]}
                      onSubmit={async (v) => { const r = await obligationAction(o.id, { action: "renew", until: String(v.until), reason: String(v.reason) }); if (r.ok) router.push(`/talepler/${r.data.number}`); return r; }} />
                    <ActionButton label="Kaldır" danger icon={I.Trash} ok="Kaldırma işi açıldı" title={`${o.code} kaldırılsın`} confirm="Kaldırma işi aç"
                      intro={<p className="sl-small">{o.team} ekibine kaldırma iş emri açılır.</p>}
                      onSubmit={async () => { const r = await obligationAction(o.id, { action: "remove" }); if (r.ok) router.push(`/talepler/${r.data.number}`); return r; }} />
                  </div>
                )}
              </div>
            ))}
          </Card>
        );
      })}
    </>
  );
}
