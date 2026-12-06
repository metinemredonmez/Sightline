"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Card, Icons as I } from "@/components/ingot/shell/kit";
import { demoLogin, login, verifyMfa } from "@/app/actions";
import { initials } from "@/lib/format";

export type Persona = { email: string; name: string; title: string; persona: string | null };

export function LoginView({ personas, mfa: mfaStart }: { personas: Persona[]; mfa: boolean }) {
  const router = useRouter();
  const [mfa, setMfa] = useState(mfaStart);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [all, setAll] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      if (mfa) {
        const r = await verifyMfa(code.trim());
        if (!r.ok) return setError(r.error);
        router.replace("/");
        return;
      }
      const r = await login(email.trim(), password);
      if (!r.ok) return setError(r.error);
      if (r.data.mfaRequired) setMfa(true);
      else router.replace("/");
    });
  };
  const asPersona = (p: Persona) =>
    start(async () => {
      setError(null);
      const r = await demoLogin(p.email);
      if (!r.ok) return setError(r.error);
      router.replace("/");
      router.refresh();
    });

  const featured = personas.filter((p) => p.persona);
  const shown = all ? personas : featured;
  return (
    <div className="ig-app">
      <main className="sl-login">
        <div className="sl-login-box">
          <div className="sl-stack">
            <div className="ig-brand" style={{ fontSize: 18 }}><span className="ig-brand-mark" aria-hidden>S</span>Sightline</div>
            <Card title={mfa ? "İki adımlı doğrulama" : "Giriş yap"} sub={mfa ? "Doğrulama uygulamanızdaki 6 haneli kodu yazın." : "Kurum hesabınızla girin."}>
              <form className="sl-form" onSubmit={submit}>
                {mfa ? (
                  <label className="ig-label">Kod
                    <input className="ig-field" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
                  </label>
                ) : (
                  <>
                    <label className="ig-label">E-posta
                      <input className="ig-field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
                    </label>
                    <label className="ig-label">Parola
                      <input className="ig-field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
                    </label>
                  </>
                )}
                {error && <div className="sl-error" role="alert">{error}</div>}
                <button className="ig-primary" style={{ justifyContent: "center" }} disabled={pending}>{pending ? "Bekleyin…" : mfa ? "Doğrula" : "Giriş yap"}</button>
              </form>
            </Card>
            <p className="sl-small">Sightline: talep, onay, iş emri, kontrol ve varlık kaydını tek akışta tutar. Kim neyi bekliyor, her talepte görünür.</p>
          </div>
          {personas.length > 0 && !mfa && (
            <Card
              title="Demo: bir kişi olarak gir"
              sub="Örnek kurum ve kurgusal kişiler. Her kişi kendi yetkisiyle görür; rol değiştirip aynı talebi farklı gözle izleyin."
              action={<button className="ig-ghost" onClick={() => setAll((x) => !x)}>{all ? "Öne çıkanlar" : `Tümü (${personas.length})`}</button>}
            >
              <div className="sl-stack" style={{ gap: 2 }}>
                {shown.map((p) => (
                  <button key={p.email} className="sl-persona" disabled={pending} onClick={() => asPersona(p)}>
                    <span className="ig-avatar">{initials(p.name)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span className="ig-strong" style={{ display: "block" }}>{p.name} <span className="sl-small">· {p.title}</span></span>
                      {p.persona && <span className="sl-small">{p.persona}</span>}
                    </span>
                    <I.ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </main>
    </div>
  );
}
