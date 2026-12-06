"use client";
import { useState } from "react";
import { Card, FieldRow, Icons as I, PageHeader, Pill } from "@/components/ingot/shell/kit";
import { mfaEnable, mfaSetup } from "@/app/actions";
import { useAction } from "@/components/ui";
import type { Me } from "@/lib/types";

// Kaynak: apps/api/src/domain/context.ts ROLE_LABELS
const ROLE_TR: Record<string, string> = {
  admin: "Platform yöneticisi", auditor: "Denetçi", portfolio: "Portföy yöneticisi", cm: "Değişiklik yöneticisi (CM)",
  netsec_approver: "Ağ güvenliği yetkilisi", ciso: "Bilgi güvenliği yöneticisi", budget_owner: "Bütçe sahibi", iam_approver: "Kimlik ve erişim yetkilisi",
};

export function SettingsView({ me }: { me: Me }) {
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState("");
  const { run, pending, error } = useAction();
  const u = me.user;
  return (
    <>
      <PageHeader title="Ayarlar" sub={`${me.org} · ${me.product}`} />
      <div className="ig-grid-2">
        <Card title="Profil">
          <FieldRow label="Ad" value={u.name} />
          <FieldRow label="E-posta" value={u.email} />
          <FieldRow label="Unvan" value={u.title ?? "—"} />
          <FieldRow label="Roller" value={u.roles.length ? u.roles.map((r) => ROLE_TR[r] ?? r).join(", ") : "Talep sahibi"} />
          <FieldRow label="Ekipler" value={u.teams.length ? u.teams.map((t) => t.name).join(", ") : "—"} />
        </Card>
        <Card title="İki adımlı doğrulama" sub="Ekip üyeleri, onaycılar ve yöneticiler için zorunlu (AUT-04).">
          {u.mfa ? (
            <Pill tone="pos"><I.Check size={12} /> Açık</Pill>
          ) : !setup ? (
            <div className="sl-stack">
              <p className="sl-text">Doğrulama uygulamasıyla (Authenticator, 1Password vb.) her girişte 6 haneli kod istenir.</p>
              <button className="ig-primary" style={{ alignSelf: "flex-start" }} disabled={pending} onClick={() => void run(() => mfaSetup(), undefined, setSetup)}><I.Key size={16} />Kurulumu başlat</button>
            </div>
          ) : (
            <form className="sl-stack" onSubmit={(e) => { e.preventDefault(); void run(() => mfaEnable(code.trim()), "İki adımlı doğrulama açıldı", () => setSetup(null)); }}>
              <p className="sl-text">Uygulamada yeni hesap ekleyin ve bu anahtarı girin (ya da bağlantıyı açın):</p>
              <code className="sl-mono" style={{ wordBreak: "break-all" }}>{setup.secret}</code>
              <a className="sl-link sl-small" href={setup.uri}>Doğrulama uygulamasında aç</a>
              <label className="ig-label"><span>Uygulamadaki kod</span>
                <input className="ig-field" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required />
              </label>
              {error && <p className="sl-error" role="alert">{error}</p>}
              <button className="ig-primary" style={{ alignSelf: "flex-start" }} disabled={pending || code.length !== 6}>Doğrula ve aç</button>
            </form>
          )}
        </Card>
      </div>
    </>
  );
}
