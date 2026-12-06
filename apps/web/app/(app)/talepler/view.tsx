"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DataTable, Icons as I, PageHeader, Pill, Tabs } from "@/components/ingot/shell/kit";
import { NextStepLine, Priority, TicketStatus } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import type { TicketRow } from "@/lib/types";

export const VIEWS = [
  { id: "mine", label: "Benim açtıklarım", staff: false },
  { id: "assigned", label: "Bana atanan", staff: true },
  { id: "team", label: "Ekibim", staff: true },
  { id: "waiting_requester", label: "Bilgi beklenen", staff: false },
  { id: "unowned", label: "Sahipsiz (2+ gün)", staff: true },
  { id: "open", label: "Tüm açık", staff: false },
  { id: "closed", label: "Kapanan", staff: false },
  { id: "all", label: "Tümü", staff: false },
];

export function TicketList({ rows, view, q, staff }: { rows: TicketRow[]; view: string; q: string; staff: boolean }) {
  const router = useRouter();
  const [text, setText] = useState(q);
  const go = (v: string, query = text) => router.push(`/talepler?view=${v}${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`);
  return (
    <>
      <PageHeader title="Talepler" sub="Her satırda işin şu an kimde olduğu ve ne kadardır beklediği yazar." actions={<Link className="ig-primary" href="/portal"><I.Plus size={15} />Yeni talep</Link>} />
      <div className="sl-between" style={{ flexWrap: "wrap" }}>
        <Tabs label="Kayıtlı görünümler" value={view} onChange={(v) => go(v)} items={VIEWS.filter((v) => staff || !v.staff).map((v) => ({ id: v.id, label: v.label }))} />
        <form onSubmit={(e) => { e.preventDefault(); go(view); }} className="ig-mini-search" role="search">
          <I.Search size={14} /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Başlık, TK-numara, müşteri" aria-label="Talep ara" />
        </form>
      </div>
      <DataTable
        rows={rows}
        pageSize={12}
        onRowClick={(t) => router.push(`/talepler/${t.number}`)}
        empty="Bu görünümde talep yok."
        columns={[
          { key: "ref", label: "Kayıt", width: 90, render: (t) => <span className="sl-faint">{t.ref}</span>, sort: (t) => t.number },
          { key: "title", label: "Talep", render: (t) => (
            <div className="sl-stack" style={{ gap: 2, whiteSpace: "normal", minWidth: 260 }}>
              <Link href={`/talepler/${t.number}`} className="ig-strong">{t.title}</Link>
              <span className="sl-faint">{t.type}{t.customer ? ` · ${t.customer}` : ""}{t.requester ? ` · ${t.requester}` : ""}</span>
            </div>
          ) },
          { key: "status", label: "Durum", render: (t) => <TicketStatus status={t.status} label={t.statusLabel} />, sort: (t) => t.statusLabel },
          { key: "next", label: "Sıradaki adım", render: (t) => <div style={{ whiteSpace: "normal", minWidth: 220 }}><NextStepLine who={t.next.who} text={t.next.text} at={t.next.since} /></div> },
          { key: "progress", label: "İlerleme", render: (t) => (t.progress ? <span className="sl-small">{t.progress.done}/{t.progress.total} iş</span> : <span className="sl-faint">—</span>) },
          { key: "priority", label: "Öncelik", render: (t) => <Priority p={t.priority} />, sort: (t) => t.priority },
          { key: "due", label: "Hedef", render: (t) => (t.overdue ? <Pill tone="neg"><I.Clock size={12} /> Gecikti</Pill> : <span className="sl-small">{fmtDay(t.dueAt)}</span>), sort: (t) => t.dueAt ?? "" },
        ]}
      />
    </>
  );
}
