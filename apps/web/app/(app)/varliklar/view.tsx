"use client";
import { useRouter } from "next/navigation";
import { DataTable, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { AssetStatus } from "@/components/ui";
import { fmtDay } from "@/lib/format";
import type { AssetRow } from "@/lib/types";

export function AssetsView({ rows }: { rows: AssetRow[] }) {
  const router = useRouter();
  const kinds = [...new Set(rows.map((r) => r.kindLabel))];
  const drifted = rows.filter((r) => r.drift.length).length;
  const orphan = rows.filter((r) => r.status === "active" && !r.ownerActive).length;
  return (
    <>
      <PageHeader title="Varlıklar" sub={`Taleplerden doğan kaynaklar: kim istedi, kim onayladı, şu an ne gözleniyor. ${drifted} kayıtta sapma, ${orphan} kayıtta sahip yok.`} />
      <DataTable
        rows={rows}
        pageSize={15}
        tabs={{ label: "Tür", value: (r) => r.kindLabel, options: kinds }}
        searchText={(r) => `${r.code} ${r.name} ${r.hostname ?? ""} ${r.ip ?? ""} ${r.owner ?? ""} ${r.team}`}
        onRowClick={(r) => router.push(`/varliklar/${r.id}`)}
        columns={[
          { key: "code", label: "Kod", width: 90, render: (r) => <span className="sl-faint">{r.code}</span>, sort: (r) => r.code },
          { key: "name", label: "Varlık", render: (r) => (
            <div className="sl-stack" style={{ gap: 2 }}>
              <span className="ig-strong">{r.name}</span>
              <span className="sl-faint">{r.kindLabel}{r.environment ? ` · ${r.environment}` : ""}{r.hostname ? ` · ${r.hostname}` : ""}{r.ip ? ` · ${r.ip}` : ""}</span>
            </div>
          ) },
          { key: "owner", label: "Sahip", render: (r) => (r.ownerActive ? <span className="sl-small">{r.owner}</span> : <Pill tone="warn"><I.Users size={12} /> {r.owner ? `${r.owner} ayrıldı` : "Sahipsiz"}</Pill>) },
          { key: "team", label: "Ekip", render: (r) => <span className="sl-small">{r.team}</span> },
          { key: "status", label: "Durum", render: (r) => <AssetStatus status={r.status} /> },
          { key: "drift", label: "Onaylanan ↔ gözlenen", render: (r) => (r.drift.length ? <Pill tone="neg"><I.X size={12} /> {r.drift.length} sapma</Pill> : <Pill tone="pos"><I.Check size={12} /> Uyumlu</Pill>), sort: (r) => -r.drift.length },
          { key: "exp", label: "Bitiş", render: (r) => <span className="sl-small">{fmtDay(r.expiresAt)}</span>, sort: (r) => r.expiresAt ?? "9" },
          { key: "origin", label: "Kaynak talep", render: (r) => <span className="sl-small">{r.originTicket ?? "—"}</span> },
        ]}
      />
    </>
  );
}
