"use client";
import { PageHeader } from "@/components/ingot/shell/kit";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <PageHeader title="Bu sayfa açılamadı" sub="Yetkiniz olmayabilir ya da geçici bir sorun var." />
      <div className="ig-card sl-stack">
        <p className="sl-text">Sorun sürerse bu kodu destek ekibine iletin: <span className="sl-mono">{error.digest ?? "—"}</span></p>
        <div><button className="ig-btn" onClick={reset}>Tekrar dene</button></div>
      </div>
    </>
  );
}
