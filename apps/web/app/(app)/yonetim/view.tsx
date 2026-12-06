"use client";
import { useState } from "react";
import { Card, DataTable, Icons as I, Modal, PageHeader, Pill, Switch, Tabs, useToast } from "@/components/ingot/shell/kit";
import { createApiClient, createProduct, createRule, getRequestType, revokeApiClient, saveRequestType, setRoles, syncConnector, toggleRequestType, toggleRule } from "@/app/actions";
import { ActionButton, Empty, useAction } from "@/components/ui";
import { fmtDate } from "@/lib/format";
import type { AdminOverview } from "@/lib/types";

type Tab = "products" | "catalog" | "rules" | "teams" | "users" | "keys" | "connectors";

const TEMPLATE = {
  key: "yeni-kalem",
  name: "Yeni katalog kalemi",
  family: "Genel",
  description: "Kısa açıklama",
  productKey: "",
  teamKey: "",
  keywords: ["anahtar", "kelime"],
  spec: {
    fields: [{ key: "detay", label: "Ne gerekiyor?", type: "textarea", required: true, scope: true }],
    approvals: [{ key: "manager", label: "Yönetici onayı", kind: "manager" }],
    plan: [{ key: "apply", title: "Talebi uygula", team: "", done: "Talep uygulandı", dueHours: 24 }],
    controls: [],
    sla: { firstResponseHours: 8, resolveHours: 40 },
  },
};

/** Katalog kalemi JSON düzenleyici: tanım sürümlenir, açık kayıtlar kendi sürümüyle sürer. */
function TypeEditor({ initial, existing, onClose }: { initial: string; existing: boolean; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const { run, pending, error, setError } = useAction();
  const save = () => {
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
    } catch {
      setError("JSON okunamadı. Virgül ve tırnakları kontrol edin.");
      return;
    }
    void run(() => saveRequestType(body, existing), existing ? "Tanım kaydedildi; yeni sürüm açılan taleplerde geçerli" : "Katalog kalemi eklendi", onClose);
  };
  return (
    <Modal title={existing ? "Katalog kalemini düzenle" : "Yeni katalog kalemi"} onClose={onClose}
      footer={<><button className="ig-btn" onClick={onClose}>Vazgeç</button><button className="ig-primary" disabled={pending} onClick={save}>{pending ? "Kaydediliyor…" : "Kaydet"}</button></>}>
      <div className="sl-stack">
        <p className="sl-small">Alanlar (text, textarea, select, number, date, bool, user; koşul için showIf), onay adımları (kind: manager, role, service_owner; koşul için when), iş planı (team, after, outputs), kontroller ve SLA bu tanımda durur. Kaydetmek yeni bir sürüm açar.</p>
        <textarea className="ig-field sl-area sl-mono" style={{ minHeight: 360 }} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} maxLength={40000} aria-label="Tanım (JSON)" />
        {error && <p className="sl-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

function RolesEditor({ user, roles, meId, onClose }: { user: AdminOverview["users"][number]; roles: Record<string, string>; meId: string; onClose: () => void }) {
  const [sel, setSel] = useState<string[]>(user.roles);
  const { run, pending, error } = useAction();
  return (
    <Modal title={`${user.name} · roller`} onClose={onClose}
      footer={<><button className="ig-btn" onClick={onClose}>Vazgeç</button><button className="ig-primary" disabled={pending} onClick={() => void run(() => setRoles(user.id, sel), "Roller güncellendi; kullanıcının oturumları kapatıldı", onClose)}>Kaydet</button></>}>
      <div className="sl-stack">
        {Object.entries(roles).map(([k, label]) => (
          <label key={k} className="sl-check">
            <input type="checkbox" checked={sel.includes(k)} disabled={k === "admin" && user.id === meId} onChange={(e) => setSel((s) => (e.target.checked ? [...s, k] : s.filter((x) => x !== k)))} />
            <span>{label}{k === "admin" && user.id === meId ? " (kendi yönetici rolünüzü kaldıramazsınız)" : ""}</span>
          </label>
        ))}
        <p className="sl-small">Rol değişince kullanıcının açık oturumları kapanır; yeniden giriş yapar.</p>
        {error && <p className="sl-error" role="alert">{error}</p>}
      </div>
    </Modal>
  );
}

export function AdminView({ d, meId }: { d: AdminOverview; meId: string }) {
  const [tab, setTab] = useState<Tab>("catalog");
  const [editor, setEditor] = useState<{ text: string; existing: boolean } | null>(null);
  const [rolesFor, setRolesFor] = useState<AdminOverview["users"][number] | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const toast = useToast();
  const { run } = useAction();
  const teamOpts = d.teams.map((t) => ({ id: t.key, label: t.name }));
  const productOpts = d.products.filter((p) => !p.archived).map((p) => ({ id: p.key, label: p.name }));
  const typeOpts = [{ id: "", label: "—" }, ...d.types.map((t) => ({ id: t.key, label: t.name }))];

  const openEdit = async (key: string) => {
    const r = await getRequestType(key);
    if (!r.ok) return toast(r.error);
    const x = r.data as Record<string, unknown>;
    const body = { key: x.key, name: x.name, family: x.family, description: x.description, productKey: x.product_key, teamKey: x.team_key, keywords: x.keywords, spec: x.spec };
    setEditor({ text: JSON.stringify(body, null, 2), existing: true });
  };

  return (
    <>
      <PageHeader title="Yönetim" sub="Ürünler, katalog, yönlendirme, ekipler, kullanıcılar ve bağlı sistemler. Her değişiklik denetim kaydına girer." />
      <Tabs<Tab> value={tab} onChange={setTab} label="Yönetim bölümleri" items={[
        { id: "catalog", label: "Katalog", count: d.types.length },
        { id: "products", label: "Ürünler", count: d.products.length },
        { id: "rules", label: "Yönlendirme", count: d.rules.length },
        { id: "teams", label: "Ekipler", count: d.teams.length },
        { id: "users", label: "Kullanıcılar", count: d.users.length },
        { id: "keys", label: "API anahtarları", count: d.clients.filter((c) => !c.revoked_at).length },
        { id: "connectors", label: "Bağlayıcılar", count: d.connectors.length },
      ]} />

      {tab === "catalog" && (
        <DataTable title="Katalog kalemleri" rows={d.types.map((t) => ({ ...t, id: t.key }))} pageSize={12}
          tabs={{ label: "Aile", value: (t) => t.family, options: [...new Set(d.types.map((t) => t.family))] }}
          searchText={(t) => `${t.name} ${t.key} ${t.family} ${t.product ?? ""}`}
          toolbar={<button className="ig-primary" onClick={() => setEditor({ text: JSON.stringify({ ...TEMPLATE, productKey: productOpts[0]?.id ?? "", teamKey: teamOpts[0]?.id ?? "", spec: { ...TEMPLATE.spec, plan: [{ ...TEMPLATE.spec.plan[0], team: teamOpts[0]?.id ?? "" }] } }, null, 2), existing: false })}><I.Plus size={16} />Yeni kalem</button>}
          columns={[
            { key: "name", label: "Kalem", render: (t) => <div className="sl-stack" style={{ gap: 2 }}><span className="ig-strong">{t.name}</span><span className="sl-faint sl-mono">{t.key} · s{t.version}</span></div>, sort: (t) => t.name },
            { key: "family", label: "Aile", render: (t) => t.family },
            { key: "product", label: "Ürün", render: (t) => t.product ?? "—" },
            { key: "team", label: "Sahip ekip", render: (t) => t.team ?? "—" },
            { key: "flow", label: "Akış", render: (t) => <span className="sl-small">{t.spec.approvals.length} onay · {t.spec.plan.length} iş · {t.spec.controls.length} kontrol</span> },
            { key: "open", label: "Açık", render: (t) => t.open, sort: (t) => t.open },
            { key: "active", label: "Yayında", render: (t) => <Switch on={t.active} label={`${t.name} yayında`} onChange={() => void run(() => toggleRequestType(t.key), t.active ? "Kalem arşivlendi; açık talepler sürüyor" : "Kalem yayında")} /> },
          ]}
          actions={(t) => [{ label: "Tanımı düzenle", icon: I.FileText, onClick: () => void openEdit(t.key) }]} />
      )}

      {tab === "products" && (
        <Card title="Ürünler ve hizmetler" sub="Her talep bir ürüne bağlanır; varsayılan ekip yönlendirmede kullanılır."
          action={<ActionButton label="Ürün ekle" primary icon={I.Plus} ok="Ürün eklendi" title="Yeni ürün" inputs={[
            { key: "key", label: "Anahtar", required: true, placeholder: "ornek-urun", help: "Küçük harf, rakam ve tire" },
            { key: "name", label: "Ad", required: true },
            { key: "description", label: "Açıklama", type: "textarea" },
            { key: "teamKey", label: "Varsayılan ekip", type: "select", options: teamOpts, required: true },
          ]} onSubmit={(v) => createProduct({ key: String(v.key), name: String(v.name), description: String(v.description || "") || undefined, teamKey: String(v.teamKey) })} />}>
          {d.products.length === 0 && <Empty>Ürün yok.</Empty>}
          {d.products.map((p) => (
            <div key={p.id} className="sl-item">
              <div className="sl-item-main"><span className="ig-strong">{p.name} <span className="sl-faint sl-mono">{p.key}</span></span><span className="sl-small">{p.description ?? ""}</span></div>
              <span className="sl-small">{p.team ?? "—"} · {p.owner ?? "sahipsiz"}</span>
              {p.archived && <Pill tone="neutral">Arşiv</Pill>}
            </div>
          ))}
        </Card>
      )}

      {tab === "rules" && (
        <Card title="Yönlendirme kuralları" sub="Yukarıdan aşağı ilk eşleşen kural ekibi belirler; eşleşme yoksa ürünün varsayılan ekibi."
          action={<ActionButton label="Kural ekle" primary icon={I.Plus} ok="Kural eklendi" title="Yeni yönlendirme kuralı" inputs={[
            { key: "name", label: "Kural adı", required: true },
            { key: "productKey", label: "Ürün", type: "select", options: [{ id: "", label: "—" }, ...productOpts] },
            { key: "typeKey", label: "Katalog kalemi", type: "select", options: typeOpts },
            { key: "field", label: "Alan (isteğe bağlı)", placeholder: "ortam" },
            { key: "equals", label: "Değer", placeholder: "Üretim" },
            { key: "teamKey", label: "Ekip", type: "select", options: teamOpts, required: true },
          ]} onSubmit={(v) => createRule({ name: String(v.name), productKey: String(v.productKey) || undefined, typeKey: String(v.typeKey) || undefined, field: String(v.field) || undefined, equals: String(v.equals) || undefined, teamKey: String(v.teamKey) })} />}>
          {d.rules.length === 0 && <Empty>Kural yok.</Empty>}
          {d.rules.map((r) => (
            <div key={r.id} className="sl-item">
              <span className="sl-faint sl-mono">{r.position}.</span>
              <div className="sl-item-main">
                <span className="ig-strong">{r.name}</span>
                <span className="sl-small">{Object.entries(r.conditions).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(" · ")} → {r.team}</span>
              </div>
              <Switch on={r.active} label={`${r.name} etkin`} onChange={() => void run(() => toggleRule(r.id), r.active ? "Kural kapatıldı" : "Kural açıldı")} />
            </div>
          ))}
        </Card>
      )}

      {tab === "teams" && (
        <DataTable title="Ekipler" rows={d.teams.map((t) => ({ ...t, id: t.key }))} pageSize={15}
          tabs={{ label: "Birim", value: (t) => t.department ?? "—", options: [...new Set(d.teams.map((t) => t.department ?? "—"))] }}
          columns={[
            { key: "name", label: "Ekip", render: (t) => <span className="ig-strong">{t.name}</span>, sort: (t) => t.name },
            { key: "key", label: "Anahtar", render: (t) => <span className="sl-mono sl-faint">{t.key}</span> },
            { key: "dep", label: "Birim", render: (t) => t.department ?? "—" },
            { key: "members", label: "Üye", render: (t) => t.members, sort: (t) => t.members },
          ]} />
      )}

      {tab === "users" && (
        <DataTable title="Kullanıcılar" rows={d.users} pageSize={12} searchText={(u) => `${u.name} ${u.email} ${u.title ?? ""}`}
          columns={[
            { key: "name", label: "Kişi", render: (u) => <div className="sl-stack" style={{ gap: 2 }}><span className="ig-strong">{u.name}</span><span className="sl-faint">{u.email}</span></div>, sort: (u) => u.name },
            { key: "title", label: "Unvan", render: (u) => u.title ?? "—" },
            { key: "roles", label: "Roller", render: (u) => <div className="sl-row" style={{ flexWrap: "wrap", gap: 4 }}>{u.roles.length ? u.roles.map((r) => <Pill key={r} tone="info">{d.roles[r] ?? r}</Pill>) : <span className="sl-faint">Talep sahibi</span>}</div> },
            { key: "mfa", label: "2 adım", render: (u) => (u.totp_enabled ? <Pill tone="pos"><I.Check size={12} /> Açık</Pill> : <Pill tone={u.roles.length ? "warn" : "neutral"}>Kapalı</Pill>) },
            { key: "active", label: "Durum", render: (u) => (u.active ? "Aktif" : <Pill tone="neutral">Ayrıldı</Pill>) },
          ]}
          actions={(u) => [{ label: "Rolleri düzenle", icon: I.Users, onClick: () => setRolesFor(u), hidden: !u.active }]} />
      )}

      {tab === "keys" && (
        <Card title="API anahtarları" sub="Bağlı uygulamalar olayları /api/v1/events ucuna bu anahtarla gönderir. Anahtar yalnız bir kez gösterilir; özeti saklanır."
          action={<ActionButton label="Anahtar oluştur" primary icon={I.Key} title="Yeni API anahtarı" inputs={[{ key: "name", label: "Uygulama adı", required: true, placeholder: "İzleme sistemi" }]}
            onSubmit={async (v) => { const r = await createApiClient(String(v.name)); if (r.ok) setNewKey(r.data.key); return r; }} />}>
          {d.clients.length === 0 && <Empty>Anahtar yok.</Empty>}
          {d.clients.map((c) => (
            <div key={c.id} className="sl-item">
              <div className="sl-item-main">
                <span className="ig-strong">{c.name}</span>
                <span className="sl-small"><span className="sl-mono">{c.key_prefix}…</span> · oluşturma {fmtDate(c.created_at)} · son kullanım {c.last_used_at ? fmtDate(c.last_used_at) : "hiç"}</span>
              </div>
              {c.revoked_at ? <Pill tone="neutral">İptal {fmtDate(c.revoked_at)}</Pill> : (
                <ActionButton label="İptal et" danger icon={I.Trash} ok="Anahtar iptal edildi" title={`${c.name} anahtarı iptal edilsin`} confirm="İptal et"
                  intro={<p className="sl-small">Bu anahtarla gelen istekler hemen reddedilir. Geri alınamaz; gerekirse yeni anahtar oluşturun.</p>}
                  onSubmit={() => revokeApiClient(c.id)} />
              )}
            </div>
          ))}
        </Card>
      )}

      {tab === "connectors" && (
        <Card title="Bağlayıcılar" sub="Envanter ve kimlik kaynakları. Kör noktalar açıkça yazılır: bağlayıcının görmediği şey 'yok' sayılmaz.">
          {d.connectors.length === 0 && <Empty>Bağlayıcı yok.</Empty>}
          {d.connectors.map((c) => (
            <div key={c.id} className="sl-item">
              <div className="sl-item-main">
                <span className="ig-strong">{c.name} <span className="sl-faint">· {c.kind} · {c.mode}</span></span>
                <span className="sl-small">Son başarılı eşitleme: {c.last_success_at ? fmtDate(c.last_success_at) : "hiç"}{c.last_error ? ` · hata: ${c.last_error}` : ""}</span>
                {c.blind_spots && <span className="sl-small">Kör nokta: {c.blind_spots}</span>}
              </div>
              <Pill tone={c.status === "ok" ? "pos" : c.status === "error" ? "neg" : "neutral"}>{c.status === "ok" ? "Çalışıyor" : c.status === "error" ? "Hata" : c.status === "not_configured" ? "Yapılandırılmadı" : c.status}</Pill>
              {c.status !== "not_configured" && <ActionButton label="Eşitle" icon={I.Refresh} ok="Eşitleme tamamlandı" onSubmit={() => syncConnector(c.id)} />}
            </div>
          ))}
        </Card>
      )}

      {editor && <TypeEditor initial={editor.text} existing={editor.existing} onClose={() => setEditor(null)} />}
      {rolesFor && <RolesEditor user={rolesFor} roles={d.roles} meId={meId} onClose={() => setRolesFor(null)} />}
      {newKey && (
        <Modal title="Yeni API anahtarı" onClose={() => setNewKey(null)} footer={<button className="ig-primary" onClick={() => setNewKey(null)}>Kaydettim, kapat</button>}>
          <div className="sl-stack">
            <p className="sl-warnbox">Bu anahtar bir daha gösterilmez. Şimdi bağlı uygulamanın sır deposuna kaydedin.</p>
            <code className="sl-mono" style={{ wordBreak: "break-all", padding: 12, background: "var(--ig-surface-2, #f4f5f7)", borderRadius: 8 }}>{newKey}</code>
            <button className="ig-btn" onClick={() => void navigator.clipboard?.writeText(newKey).then(() => toast("Kopyalandı"))}>Kopyala</button>
          </div>
        </Modal>
      )}
    </>
  );
}
