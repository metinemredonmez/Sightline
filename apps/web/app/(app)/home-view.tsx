"use client";
import Link from "next/link";
import { Card, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { Empty, NextStepLine, Since, Stat, TicketStatus, WorkStatus } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import type { Home, Me } from "@/lib/types";

export function HomeView({ me, data }: { me: Me; data: Home }) {
  const k = data.kpis;
  const first = me.user.name.split(" ")[0];
  return (
    <>
      <PageHeader
        title={`Merhaba ${first}`}
        sub={`${me.user.title ?? ""}${me.user.teams.length ? " · " + me.user.teams.map((t) => t.name).join(", ") : ""}`}
        actions={<Link className="ig-primary" href="/portal"><I.Plus size={15} />Yeni talep</Link>}
      />
      <div className="ig-kpis">
        <Stat icon={I.FileText} label="Açık talepler" value={k.open.toLocaleString("tr-TR")} foot="Görebildiğiniz açık kayıtlar" />
        <Stat icon={I.Clock} label="Hedef süresi geçen" value={k.overdue.toLocaleString("tr-TR")} foot={k.overdue ? <Pill tone="warn"><I.Clock size={12} /> Gecikmede</Pill> : "Gecikme yok"} />
        <Stat icon={I.Shield} label="Onay bekleyen" value={k.awaitingApproval.toLocaleString("tr-TR")} foot="Onay adımındaki talepler" />
        <Stat icon={I.Check} label="Son 7 günde teslim" value={k.deliveredWeek.toLocaleString("tr-TR")} foot="Çözülen ya da kapanan" />
      </div>
      <div className="ig-grid-2">
        <Card title="Taleplerim" sub="Açtığınız ya da sizin adınıza açılanlar; işin kimde olduğu satırda" action={<Link className="ig-ghost" href="/talepler?view=mine">Tümü<I.ChevronRight size={14} /></Link>}>
          {data.myRequests.length === 0 && <Empty>Açık talebiniz yok.</Empty>}
          {data.myRequests.map((t) => (
            <Link key={t.id} href={`/talepler/${t.number}`} className="sl-item">
              <div className="sl-item-main">
                <div className="sl-row"><span className="sl-faint">{t.ref}</span><span className="ig-strong">{t.title}</span></div>
                <NextStepLine who={t.next.who} text={t.next.text} at={t.next.since} />
              </div>
              <TicketStatus status={t.status} label={t.statusLabel} />
            </Link>
          ))}
        </Card>
        <Card title="Onayımı bekleyenler" sub="Karar sizde" action={<Link className="ig-ghost" href="/onaylar">Onay kutusu<I.ChevronRight size={14} /></Link>}>
          {data.approvals.length === 0 && <Empty>Bekleyen onay yok.</Empty>}
          {data.approvals.map((a) => (
            <Link key={a.id} href="/onaylar" className="sl-item">
              <div className="sl-item-main">
                <span className="ig-strong">{a.label}</span>
                <span className="sl-small">{a.ticket.ref} · {a.ticket.title} · {a.ticket.requester}</span>
                {a.risks.length > 0 && <div className="sl-row">{a.risks.map((r) => <Pill key={r} tone="warn">{r}</Pill>)}</div>}
              </div>
              <span className="sl-small"><Since at={a.waitingSince} suffix=" bekliyor" /></span>
            </Link>
          ))}
        </Card>
      </div>
      <div className="ig-grid-2">
        <Card title="Ekibimin sıradaki işleri" sub="Size atanan ya da sahipsiz, başlamaya hazır işler" action={me.user.teams.length ? <Link className="ig-ghost" href="/kuyruk">Kuyruk<I.ChevronRight size={14} /></Link> : undefined}>
          {!me.user.teams.length && <Empty>Bir ekibe üye değilsiniz.</Empty>}
          {me.user.teams.length > 0 && data.myWork.length === 0 && <Empty>Sırada iş yok.</Empty>}
          {data.myWork.map((w) => (
            <Link key={w.id} href={`/talepler/${w.ticketNumber}`} className="sl-item">
              <div className="sl-item-main">
                <div className="sl-row"><span className="sl-faint">{w.ref}</span><span className="ig-strong">{w.title}</span></div>
                <span className="sl-small">{w.ticketRef} · {w.ticketTitle}{w.waitingReason ? ` · ${w.waitingReason}` : ""}</span>
              </div>
              <div className="sl-stack" style={{ gap: 4, alignItems: "flex-end" }}>
                {w.kind === "work_order" ? <WorkStatus status={w.status} /> : <Pill tone="info">Talep</Pill>}
                <span className="sl-faint"><Since at={w.since} /></span>
              </div>
            </Link>
          ))}
        </Card>
        <Card title="Yaklaşan yükümlülükler" sub="Süreli erişim, kural ve istisnalar: yenile ya da kaldır" action={<Link className="ig-ghost" href="/yukumlulukler">Takvim<I.ChevronRight size={14} /></Link>}>
          {data.obligations.length === 0 && <Empty>30 gün içinde dolan yükümlülük yok.</Empty>}
          {data.obligations.map((o) => (
            <Link key={o.id} href={`/varliklar/${o.id}`} className="sl-item">
              <div className="sl-item-main">
                <div className="sl-row"><span className="sl-faint">{o.code}</span><span className="ig-strong">{o.name}</span></div>
                <span className="sl-small">{o.kindLabel} · sorumlu: {o.responsible}</span>
              </div>
              {o.expired ? <Pill tone="neg"><I.X size={12} /> Süresi doldu</Pill> : <Pill tone={o.daysLeft !== null && o.daysLeft <= 7 ? "warn" : "neutral"}>{fmtDay(o.expiresAt)} · {o.daysLeft} gün</Pill>}
            </Link>
          ))}
        </Card>
      </div>
    </>
  );
}
