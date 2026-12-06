"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Card, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { triage, type Suggestion } from "@/app/actions";
import type { CatalogItem } from "@/lib/types";

export function PortalView({ catalog }: { catalog: CatalogItem[] }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [res, setRes] = useState<{ suggestions: Suggestion[]; provider: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const families = [...new Set(catalog.map((c) => c.family))];

  const ask = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim().length < 3) return;
    start(async () => {
      setError(null);
      const r = await triage(text.trim());
      if (!r.ok) setError(r.error);
      else setRes(r.data);
    });
  };
  const open = (key: string) => router.push(`/portal/${key}?metin=${encodeURIComponent(text.trim().slice(0, 500))}`);

  return (
    <>
      <PageHeader title="Yeni talep" sub="Ne lazım olduğunu kendi cümlenizle yazın ya da katalogdan seçin. Doğru ekip, onay ve iş adımları formdan belirlenir." />
      <Card title="Ne lazım?" sub="Öneri yalnız yol gösterir; seçimi siz yaparsınız.">
        <form className="sl-form" onSubmit={ask}>
          <textarea className="ig-field sl-area" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} aria-label="Talebinizi yazın"
            placeholder="Örnek: Tedarikçi firmaya iki haftalık VPN erişimi lazım · Aylık rapor müşteride boş iniyor · Yeni başlayan arkadaş için laptop" />
          <div className="sl-row">
            <button className="ig-primary" disabled={pending || text.trim().length < 3}><I.Sparkles size={15} />{pending ? "Düşünüyor…" : "Uygun kalemi öner"}</button>
            {res && <span className="sl-small">{res.provider === "claude" ? "Claude önerisi" : res.provider === "unavailable" ? "Öneri servisi şu an kapalı; katalogdan seçin." : "Kural tabanlı öneri (veri kurum dışına çıkmadı)"}</span>}
          </div>
        </form>
        {error && <div className="sl-error" role="alert" style={{ marginTop: 12 }}>{error}</div>}
        {res && res.suggestions.length > 0 && (
          <div className="sl-stack" style={{ marginTop: 14, gap: 8 }}>
            {res.suggestions.map((s, i) => (
              <button key={s.key} className="sl-suggest" onClick={() => open(s.key)}>
                <span className="ig-ico">{i === 0 ? <I.Target size={15} /> : <I.Route size={15} />}</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="ig-strong" style={{ display: "block" }}>{s.name}</span>
                  <span className="sl-small">{s.reason}</span>
                </span>
                <Pill tone={i === 0 ? "info" : "neutral"}>%{Math.round(s.score * 100)} uyum</Pill>
                <I.ChevronRight size={16} />
              </button>
            ))}
          </div>
        )}
        {res && res.suggestions.length === 0 && res.provider !== "unavailable" && <p className="sl-small" style={{ marginTop: 12 }}>Uygun kalem bulunamadı; aşağıdan seçin ya da Genel talep açın.</p>}
      </Card>
      {families.map((f) => (
        <section key={f} className="sl-stack" aria-label={f}>
          <h2 className="ig-card-title">{f}</h2>
          <div className="sl-cards">
            {catalog.filter((c) => c.family === f).map((c) => (
              <Link key={c.key} href={`/portal/${c.key}`} className="sl-cat">
                <span className="ig-strong">{c.name}</span>
                <span className="sl-small" style={{ flex: 1 }}>{c.description}</span>
                <span className="sl-row">
                  {c.team && <Pill tone="neutral">{c.team}</Pill>}
                  <Pill tone={c.approvals ? "warn" : "pos"}>{c.approvals ? `${c.approvals} onay` : "Onaysız"}</Pill>
                  {c.steps > 0 && <Pill tone="info">{c.steps} iş adımı</Pill>}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
