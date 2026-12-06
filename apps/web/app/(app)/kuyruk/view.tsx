"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DataTable, Icons as I, PageHeader, Pill, Tabs, type RowAction } from "@/components/ingot/shell/kit";
import { ticketAction, workOrderAction } from "@/app/actions";
import { ActionButton, Priority, Since, useAction, WorkStatus } from "@/components/ui";
import { CompleteButton } from "../talepler/[number]/view";
import type { Queue, QueueItem } from "@/lib/types";

const COLS: { id: QueueItem["column"]; label: string }[] = [
  { id: "todo", label: "Yapılacak" },
  { id: "doing", label: "Yapılıyor" },
  { id: "waiting", label: "Bekliyor" },
  { id: "done", label: "Bitti (7 gün)" },
];

export function QueueView({ data, board, scope, broad, hasTeam }: { data: Queue; board: boolean; scope: string; broad: boolean; hasTeam: boolean }) {
  const router = useRouter();
  const { run } = useAction();
  const url = (b: boolean, s: string) => `/kuyruk?${b ? "gorunum=pano&" : ""}${s === "all" ? "kapsam=tum" : ""}`;
  const actions = (x: QueueItem): RowAction[] => {
    if (!x.canAct || x.column === "done") return [];
    if (x.kind === "ticket") return [{ label: "Üstlen", icon: I.Hammer, onClick: () => run(() => ticketAction(x.ticketNumber, { action: "claim" }), "Talep size atandı"), hidden: x.assigneeId === data.me }];
    return [
      { label: "Bana ata", icon: I.Users, onClick: () => run(() => workOrderAction(x.id, { action: "assign", userId: data.me }), "Size atandı"), hidden: x.assigneeId === data.me },
      { label: "Başla", icon: I.Play, onClick: () => run(() => workOrderAction(x.id, { action: "start" }), "Başladı"), hidden: x.status !== "ready" },
      { label: "Talebi aç", icon: I.FileText, onClick: () => router.push(`/talepler/${x.ticketNumber}`) },
    ];
  };
  const counts = Object.fromEntries(COLS.map((c) => [c.id, data.items.filter((i) => i.column === c.id).length]));
  return (
    <>
      <PageHeader
        title="İş kuyruğu"
        sub={scope === "all" ? "Bütün ekiplerin işleri" : `Ekipleriniz: ${data.teams.map((t) => t.name).join(", ") || "—"}`}
        actions={
          <>
            {broad && hasTeam && <Tabs label="Kapsam" value={scope} onChange={(s) => router.push(url(board, s))} items={[{ id: "team", label: "Ekibim" }, { id: "all", label: "Tüm ekipler" }]} />}
            <Tabs label="Görünüm" value={board ? "board" : "list"} onChange={(v) => router.push(url(v === "board", scope))} items={[{ id: "list", label: "Liste" }, { id: "board", label: "Pano" }]} />
          </>
        }
      />
      {board ? (
        <div className="sl-board">
          {COLS.map((c) => (
            <section key={c.id} className="sl-col" aria-label={c.label}>
              <div className="sl-col-head"><span>{c.label}</span><span className="sl-faint">{counts[c.id]}</span></div>
              {data.items.filter((i) => i.column === c.id).map((x) => (
                <article key={x.id} className="sl-kcard">
                  <div className="sl-between"><span className="sl-faint">{x.ref}</span><Priority p={x.priority} /></div>
                  <Link href={`/talepler/${x.ticketNumber}`} className="ig-strong" style={{ fontSize: 13 }}>{x.title}</Link>
                  <span className="sl-faint">{x.kind === "work_order" ? `${x.ticketRef} · ` : ""}{x.team}{x.customer ? ` · ${x.customer}` : ""}</span>
                  {x.waitingReason && <span className="sl-small" style={{ color: "var(--ig-warn-ink)" }}>{x.waitingReason}</span>}
                  <div className="sl-between">
                    <span className="sl-faint">{x.assignee ?? "Atanmadı"} · <Since at={x.since} /></span>
                    {x.overdue && <Pill tone="neg">Gecikti</Pill>}
                  </div>
                  {x.canAct && x.kind === "work_order" && x.status === "in_progress" && <CompleteButton w={x} />}
                  {x.canAct && x.kind === "work_order" && x.status === "ready" && <ActionButton label="Başla" icon={I.Play} ok="Başladı" onSubmit={() => workOrderAction(x.id, { action: "start" })} />}
                </article>
              ))}
            </section>
          ))}
        </div>
      ) : (
        <DataTable
          rows={data.items}
          pageSize={15}
          tabs={{ label: "Sütun", value: (x) => COLS.find((c) => c.id === x.column)!.label, options: COLS.map((c) => c.label) }}
          searchText={(x) => `${x.ref} ${x.title} ${x.ticketRef} ${x.ticketTitle} ${x.customer ?? ""} ${x.assignee ?? ""}`}
          onRowClick={(x) => router.push(`/talepler/${x.ticketNumber}`)}
          actions={actions}
          empty="Kuyrukta iş yok."
          columns={[
            { key: "ref", label: "Kayıt", width: 80, render: (x) => <span className="sl-faint">{x.ref}</span> },
            { key: "title", label: "İş", render: (x) => (
              <div className="sl-stack" style={{ gap: 2, whiteSpace: "normal", minWidth: 240 }}>
                <span className="ig-strong">{x.title}</span>
                <span className="sl-faint">{x.kind === "work_order" ? `${x.ticketRef} · ${x.ticketTitle}` : "Talep: ilk inceleme"}</span>
              </div>
            ) },
            { key: "status", label: "Durum", render: (x) => (x.kind === "work_order" ? <WorkStatus status={x.status} /> : <Pill tone="info">Talep</Pill>) },
            { key: "wait", label: "Bekleme nedeni", render: (x) => <span className="sl-small" style={{ whiteSpace: "normal" }}>{x.waitingReason ?? "—"}</span> },
            { key: "team", label: "Ekip / kişi", render: (x) => <span className="sl-small">{x.team} · {x.assignee ?? "atanmadı"}</span> },
            { key: "since", label: "Süre", render: (x) => <span className="sl-small"><Since at={x.since} /></span>, sort: (x) => -new Date(x.since).getTime() },
            { key: "priority", label: "Öncelik", render: (x) => <span className="sl-row"><Priority p={x.priority} />{x.overdue && <Pill tone="neg">Gecikti</Pill>}</span>, sort: (x) => x.priority },
          ]}
        />
      )}
    </>
  );
}
