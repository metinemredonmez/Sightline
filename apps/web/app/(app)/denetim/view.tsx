"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { DataTable, Drawer, FieldRow, Icons as I, PageHeader, Pill, Dropdown } from "@/components/ingot/shell/kit";
import { verifyAudit } from "@/app/actions";
import { useAction } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import type { AuditRow } from "@/lib/types";

const PREFIXES = [
  { id: "", label: "Tüm eylemler" },
  { id: "auth", label: "Giriş ve oturum" },
  { id: "ticket", label: "Talepler" },
  { id: "approval", label: "Onaylar" },
  { id: "work_order", label: "İş emirleri" },
  { id: "control", label: "Kontroller" },
  { id: "asset", label: "Varlıklar" },
  { id: "admin", label: "Yönetim" },
  { id: "audit", label: "Denetim okuma" },
];

const OUTCOME: Record<string, string> = { ok: "Başarılı", denied: "Reddedildi", failed: "Başarısız" };

export function AuditView({ rows, action }: { rows: AuditRow[]; action: string }) {
  const router = useRouter();
  const [open, setOpen] = useState<AuditRow | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; checked: number; brokenAt?: string } | null>(null);
  const { run, pending } = useAction();
  return (
    <>
      <PageHeader title="Denetim kaydı" sub="Her kayıt bir öncekinin özetini taşır (hash zinciri); araya ekleme ya da silme doğrulamada görünür."
        actions={<>
          {check && (check.ok ? <Pill tone="pos"><I.Check size={12} /> Zincir sağlam · {check.checked} kayıt</Pill> : <Pill tone="neg"><I.X size={12} /> Zincir kırık · kayıt {check.brokenAt}</Pill>)}
          <button className="ig-btn" disabled={pending} onClick={() => void run(() => verifyAudit(), undefined, (d) => setCheck(d))}><I.Shield size={16} />{pending ? "Doğrulanıyor…" : "Zinciri doğrula"}</button>
        </>} />
      <DataTable rows={rows} pageSize={20}
        searchText={(r) => `${r.action} ${r.actor_label ?? ""} ${r.object_type ?? ""} ${r.object_id ?? ""} ${r.reason ?? ""}`}
        toolbar={<Dropdown label="Eylem türü" value={action} options={PREFIXES} icon={I.Reports} onChange={(v) => router.push(v ? `/denetim?eylem=${v}` : "/denetim")} />}
        onRowClick={setOpen}
        columns={[
          { key: "at", label: "Zaman", render: (r) => <span className="sl-small">{fmtDate(r.at)}</span>, sort: (r) => r.at },
          { key: "actor", label: "Kim", render: (r) => r.actor_label ?? "Sistem" },
          { key: "action", label: "Eylem", render: (r) => <span className="sl-mono">{r.action}</span> },
          { key: "object", label: "Nesne", render: (r) => <span className="sl-small">{r.object_type ?? "—"}{r.object_id ? ` · ${r.object_id.slice(0, 12)}` : ""}</span> },
          { key: "outcome", label: "Sonuç", render: (r) => <Pill tone={r.outcome === "ok" ? "pos" : r.outcome === "denied" ? "warn" : "neg"}>{OUTCOME[r.outcome] ?? r.outcome}</Pill> },
        ]} />
      {open && (
        <Drawer title={<span className="sl-mono">{open.action}</span>} sub={fmtDate(open.at)} onClose={() => setOpen(null)}>
          <FieldRow label="Kim" value={open.actor_label ?? "Sistem"} />
          <FieldRow label="Sonuç" value={OUTCOME[open.outcome] ?? open.outcome} />
          <FieldRow label="Nesne" value={`${open.object_type ?? "—"} ${open.object_id ?? ""}`} />
          {open.reason && <FieldRow label="Gerekçe" value={open.reason} />}
          <FieldRow label="İstek" value={<span className="sl-mono">{open.request_id ?? "—"}</span>} />
          <FieldRow label="IP" value={<span className="sl-mono">{open.ip ?? "—"}</span>} />
          <FieldRow label="Özet" value={<span className="sl-mono" style={{ wordBreak: "break-all" }}>{open.hash}</span>} />
          {open.data != null && <pre className="sl-mono sl-small" style={{ whiteSpace: "pre-wrap", marginTop: 12 }}>{JSON.stringify(open.data, null, 2)}</pre>}
        </Drawer>
      )}
    </>
  );
}
