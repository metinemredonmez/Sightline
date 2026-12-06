"use client";
import Link from "next/link";
import { Card, DataTable, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { Empty, Meter, Since, Stat } from "@/components/ui";
import { hours } from "@/lib/format";
import type { Reports } from "@/lib/types";

/** Teslim süresinin aşamalara bölünüşü: ince parçalı çubuk + yanında ad ve değer (dataviz: renk tek başına taşımaz). */
function PhaseSplit({ phases }: { phases: Reports["delivery"]["phases"] }) {
  const parts = [
    { key: "approval", label: "Onay", value: phases.approval ?? 0, color: "var(--sl-series-1)" },
    { key: "technical", label: "Teknik iş", value: phases.technical ?? 0, color: "var(--sl-series-2)" },
    { key: "validation", label: "Doğrulama", value: phases.validation ?? 0, color: "var(--sl-series-3)" },
  ];
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <span className="sl-small">Henüz veri yok</span>;
  return (
    <div className="sl-stack" style={{ gap: 10 }}>
      <div className="sl-seg" role="img" aria-label={parts.map((p) => `${p.label} ${hours(p.value)}`).join(", ")}>
        {parts.filter((p) => p.value > 0).map((p) => <span key={p.key} title={`${p.label}: ${hours(p.value)} (%${Math.round((p.value / total) * 100)})`} style={{ flex: p.value, background: p.color }} />)}
      </div>
      {parts.map((p) => (
        <div key={p.key} className="ig-kpi-row">
          <span><i className="sl-swatch" style={{ background: p.color }} />{p.label}</span>
          <span>{hours(p.value)} · %{Math.round((p.value / total) * 100)}</span>
        </div>
      ))}
    </div>
  );
}

export function ReportsView({ r }: { r: Reports }) {
  const max = Math.max(1, ...r.volume.map((v) => v.n));
  return (
    <>
      <PageHeader title="Raporlar" sub={`Pilotun dört ölçüsü · son ${r.window}. Her sayı kayıtlardan hesaplanır; elle girilmez.`} />
      <div className="ig-kpis">
        <div className="ig-card sl-stat">
          <div className="ig-kpi-label"><I.Clock size={16} />Teslim süresi (medyan)</div>
          <div className="ig-kpi-value">{hours(r.delivery.medianHours)}</div>
          <div className="sl-stat-foot" style={{ marginBottom: 12 }}>p90 {hours(r.delivery.p90Hours)} · {r.delivery.count} teslim</div>
          <PhaseSplit phases={r.delivery.phases} />
        </div>
        <Stat icon={I.FileShield} label="Kanıtla tamamlanan teslim" value={r.evidence.rate === null ? "—" : `%${r.evidence.rate}`}
          foot={<div className="sl-stack" style={{ gap: 8 }}><span>{r.evidence.full}/{r.evidence.total} teslimde bütün kontroller gözlemle geçti{r.evidence.waived ? ` · ${r.evidence.waived} muafiyetli` : ""}</span><Meter value={r.evidence.rate} target={95} label="Kanıt oranı" /></div>} />
        <Stat icon={I.Key} label="Geçici erişim zamanında kaldırıldı" value={r.tempAccess.rate === null ? "—" : `%${r.tempAccess.rate}`}
          foot={<div className="sl-stack" style={{ gap: 8 }}><span>{r.tempAccess.onTime} zamanında · {r.tempAccess.late} geç · {r.tempAccess.stillOpen} hâlâ açık</span><Meter value={r.tempAccess.rate} target={95} label="Zamanında kaldırma oranı" /></div>} />
        <Stat icon={I.Route} label="İlk seferde doğru ekip" value={r.routing.rate === null ? "—" : `%${r.routing.rate}`}
          foot={<div className="sl-stack" style={{ gap: 8 }}><span>{r.routing.right}/{r.routing.total} talep · {r.routing.planned} planlı aktarım hata sayılmadı</span><Meter value={r.routing.rate} target={90} label="Doğru yönlendirme oranı" /></div>} />
      </div>
      <div className="ig-grid-2">
        <Card title="Türe göre teslim süresi" sub="Medyan ve p90">
          <DataTable rows={r.delivery.byType.map((x) => ({ ...x, id: x.type }))} pageSize={8} columns={[
            { key: "type", label: "Tür", render: (x) => <span className="ig-strong">{x.type}</span> },
            { key: "count", label: "Teslim", render: (x) => <span className="sl-bar-val">{x.count}</span>, sort: (x) => x.count },
            { key: "median", label: "Medyan", render: (x) => <span className="sl-bar-val">{hours(x.medianHours)}</span>, sort: (x) => x.medianHours },
            { key: "p90", label: "p90", render: (x) => <span className="sl-bar-val">{hours(x.p90Hours)}</span>, sort: (x) => x.p90Hours },
          ]} />
        </Card>
        <Card title="Talep hacmi" sub="Aile bazında, açık olanlar ayrıca">
          {r.volume.length === 0 ? <Empty>Veri yok.</Empty> : (
            <div className="sl-bars">
              {r.volume.map((v) => (
                <div key={v.family} className="sl-bar-row" title={`${v.family}: ${v.n} talep, ${v.open} açık`}>
                  <span className="sl-small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.family}</span>
                  <span className="sl-bar-track"><span className="sl-bar" style={{ width: `${(v.n / max) * 100}%` }} /></span>
                  <span className="sl-bar-val">{v.n} <span className="sl-faint">({v.open} açık)</span></span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      <div className="ig-grid-3">
        <Card title="Bekleyen onaylar" sub="En eskiden başlayarak">
          {r.pendingApprovals.length === 0 && <Empty>Yok.</Empty>}
          {r.pendingApprovals.map((p, i) => (
            <Link key={i} href={`/talepler/${p.number}`} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{p.ref} · {p.label}</span><span className="sl-small">{p.who}</span></div><span className="sl-small"><Since at={p.since} /></span></Link>
          ))}
        </Card>
        <Card title="Ekiplerde bekleyen iş" sub="Hazır ya da sürmekte">
          {r.waitingByTeam.length === 0 && <Empty>Yok.</Empty>}
          {r.waitingByTeam.map((w) => <div key={w.team} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{w.team}</span><span className="sl-small">en eskisi <Since at={w.oldest} /></span></div><Pill tone="neutral">{w.count}</Pill></div>)}
        </Card>
        <Card title="Doğrulaması süren kontroller" sub="Teslim bunları bekliyor">
          {r.lateControls.length === 0 && <Empty>Yok.</Empty>}
          {r.lateControls.map((c, i) => <Link key={i} href={`/talepler/${c.number}`} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{c.ref} · {c.label}</span><span className="sl-small">{c.team}</span></div><span className="sl-small"><Since at={c.since} /></span></Link>)}
        </Card>
      </div>
      <div className="ig-grid-2">
        <Card title="Onaylanan ile gözlenen farklı" sub="Sapma: elle değişiklik ya da süresi geçmiş aktif kaynak">
          {r.drift.length === 0 && <Empty>Sapma yok.</Empty>}
          {r.drift.map((x) => (
            <Link key={x.id} href={`/varliklar/${x.id}`} className="sl-item">
              <div className="sl-item-main"><span className="ig-strong">{x.code} · {x.name}</span><span className="sl-small">{x.items.map((d) => `${d.key}: ${String(d.approved)} → ${String(d.observed)}`).join(" · ")}</span></div>
              <Pill tone="neg"><I.X size={12} /> {x.items.length}</Pill>
            </Link>
          ))}
        </Card>
        <Card title="Sahipsiz varlıklar" sub="Sahibi ayrılmış ya da hiç atanmamış">
          {r.ownerless.length === 0 && <Empty>Yok.</Empty>}
          {r.ownerless.map((x) => <Link key={x.id} href={`/varliklar/${x.id}`} className="sl-item"><div className="sl-item-main"><span className="ig-strong">{x.code} · {x.name}</span><span className="sl-small">{x.owner ? `${x.owner} ayrıldı` : "Sahip atanmamış"}</span></div><Pill tone="warn">Sahip ata</Pill></Link>)}
        </Card>
      </div>
    </>
  );
}
