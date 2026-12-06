import type { Db } from '../db/index.ts';
import { parseSpec } from '../domain/catalog.ts';
import { loadActor, type Actor, type Ctx } from '../domain/context.ts';
import { comment, createTicket, decide, observeAsset, observeControl, ticketAction, workOrderAction, type TicketRow } from '../domain/engine.ts';
import { addDays, addHours, hashPassword, id, sha256, token } from '../lib/util.ts';
import { CONNECTORS, PRODUCTS, TEAMS, TYPES, USERS } from './catalog.ts';

/**
 * Örnek kurumu ve geçmişi kurar. Geçmiş, iş akışı motoruyla geriye dönük bir saatle oynatılır;
 * böylece demo verisi gerçek akışın ürettiği kayıtlarla (onay, iş emri, kanıt, denetim) aynıdır.
 */
export async function seed(db: Db, opts: { orgName: string; demoPassword: string; now?: Date }) {
  const [exists] = await db.query('select 1 from orgs limit 1');
  if (exists) return false;
  const now = opts.now ?? new Date();
  const orgId = id();
  await db.query('insert into orgs (id, name, slug) values ($1, $2, $3)', [orgId, opts.orgName, 'ornek']);

  const userId = new Map<string, string>();
  const pw = await hashPassword(opts.demoPassword);
  for (const u of USERS) userId.set(u.key, id());
  for (const u of USERS) {
    await db.query('insert into users (id, org_id, email, name, title, department, password_hash, roles, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8::text[],$9)', [
      userId.get(u.key),
      orgId,
      u.email,
      u.name,
      u.title,
      u.department,
      pw,
      u.roles ?? [],
      addDays(now, -120),
    ]);
  }
  for (const u of USERS) if (u.manager) await db.query('update users set manager_id = $2 where id = $1', [userId.get(u.key), userId.get(u.manager)]);
  const systemId = id();
  await db.query("insert into users (id, org_id, email, name, title, roles, is_service) values ($1,$2,'zamanlayici@sistem.local','Sightline zamanlayıcı','Sistem','{}',true)", [systemId, orgId]);

  const teamId = new Map<string, string>();
  for (const t of TEAMS) {
    teamId.set(t.key, id());
    await db.query('insert into teams (id, org_id, key, name, department) values ($1,$2,$3,$4,$5)', [teamId.get(t.key), orgId, t.key, t.name, t.department]);
  }
  for (const u of USERS) for (const t of u.teams ?? []) await db.query('insert into team_members (team_id, user_id) values ($1,$2)', [teamId.get(t), userId.get(u.key)]);
  for (const t of TEAMS) {
    const lead = USERS.find((u) => u.teams?.includes(t.key));
    if (lead) await db.query('update teams set lead_id = $2 where id = $1', [teamId.get(t.key), userId.get(lead.key)]);
  }

  const productId = new Map<string, string>();
  for (const p of PRODUCTS) {
    productId.set(p.key, id());
    await db.query('insert into products (id, org_id, key, name, description, owner_id, default_team_id) values ($1,$2,$3,$4,$5,$6,$7)', [
      productId.get(p.key),
      orgId,
      p.key,
      p.name,
      p.description,
      userId.get(p.owner),
      teamId.get(p.team),
    ]);
  }
  for (const t of TYPES) {
    const spec = parseSpec(t.spec);
    await db.query(
      `insert into request_types (id, org_id, product_id, key, name, family, description, icon, owner_team_id, spec, keywords)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::text[])`,
      [id(), orgId, productId.get(t.product), t.key, t.name, t.family, t.description, t.icon, teamId.get(t.team), JSON.stringify(spec), t.keywords],
    );
  }
  await db.query('insert into routing_rules (id, org_id, position, name, conditions, team_id) values ($1,$2,1,$3,$4::jsonb,$5)', [
    id(),
    orgId,
    'Varlık envanterinden gelen genel talepler platform ekibine',
    JSON.stringify({ productKey: 'cmdb', typeKey: 'general' }),
    teamId.get('platform'),
  ]);
  for (const c of CONNECTORS) {
    await db.query('insert into connectors (id, org_id, kind, name, status, last_success_at, last_error, blind_spots) values ($1,$2,$3,$4,$5,$6,$7,$8)', [
      id(),
      orgId,
      c.kind,
      c.name,
      c.status,
      c.minutesAgo === null ? null : new Date(now.getTime() - c.minutesAgo * 60_000),
      c.status === 'degraded' ? 'HTTP 429: kota aşıldı' : null,
      c.blind,
    ]);
  }
  // Bağlı uygulama örneği: varlık envanteri sahiplik incelemesini API ile açar. Anahtar saklanmaz; yönetim panelinden yenisi üretilir.
  const cmdbUser = id();
  await db.query("insert into users (id, org_id, email, name, title, roles, is_service) values ($1,$2,'cmdb@sistem.local','Varlık envanteri (CMDB)','Bağlı uygulama','{}',true)", [cmdbUser, orgId]);
  const cmdbClient = id();
  const k = 'sl_' + token(24);
  await db.query('insert into api_clients (id, org_id, name, key_hash, key_prefix, service_user_id) values ($1,$2,$3,$4,$5,$6)', [cmdbClient, orgId, 'Varlık envanteri (CMDB)', sha256(k), k.slice(0, 7), cmdbUser]);

  // ---- geçmiş --------------------------------------------------------------------------------
  const actors = new Map<string, Actor>();
  for (const [key, uid] of [...userId, ['system', systemId] as const, ['cmdb', cmdbUser] as const]) actors.set(key, (await loadActor(db, uid))!);
  const as = (key: string, at: Date): Ctx => ({ db, actor: actors.get(key)!, now: at, requestId: 'seed' });
  const memberOf = (team: string) => USERS.find((u) => u.teams?.includes(team))?.key ?? 'kerem';
  const teamKeyOf = new Map([...teamId].map(([k2, v]) => [v, k2]));
  let rnd = 7;
  const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const pendingApproval = async (t: TicketRow) => (await db.query<{ id: string }>("select id from approvals where ticket_id = $1 and status = 'pending'", [t.id]))[0]?.id;
  const approveAll = async (t: TicketRow, at: Date, who: (role: string | null, approver: string | null) => string) => {
    let clock = at;
    for (;;) {
      const [ap] = await db.query<{ id: string; role: string | null; approver_id: string | null }>("select id, role, approver_id from approvals where ticket_id = $1 and status = 'pending'", [t.id]);
      if (!ap) return clock;
      clock = addHours(clock, 1 + rand() * 10);
      await decide(db, as(who(ap.role, ap.approver_id), clock), ap.id, 'approve');
    }
  };
  const keyOfUser = (uid: string | null) => [...userId].find(([, v]) => v === uid)?.[0] ?? 'ozan';
  const approver = (role: string | null, uid: string | null) =>
    uid ? keyOfUser(uid) : role === 'cm' ? 'selin' : role === 'netsec_approver' ? 'tolga' : role === 'ciso' ? 'nur' : role === 'budget_owner' ? 'hakan' : 'ozan';
  const outputsFor = (key: string, n: number, f: Record<string, unknown>) =>
    ({
      ipdns: { hostname: `app-${n}`, ip: `10.20.${30 + (n % 20)}.${10 + (n % 200)}` },
      vm: { vm_id: `vm-${1000 + n}`, vcpu: Number(f.vcpu ?? 4), ram_gb: Number(f.ram_gb ?? 16) },
      fw: { rule_ref: `FW-${7000 + n}` },
      account: { account: `vpn-${n}` },
      apply: { rule_ref: `FW-${7100 + n}` },
      order: { po: `PO-${5500 + n}` },
      renew: { new_expiry: '2027-12-31' },
    })[key] ?? {};
  const runWork = async (t: TicketRow, at: Date, stopAt?: (planKey: string) => boolean) => {
    let clock = at;
    for (let guard = 0; guard < 20; guard++) {
      const ready = await db.query<{ id: string; plan_key: string; team_id: string; number: number }>("select id, plan_key, team_id, number from work_orders where ticket_id = $1 and status in ('ready','in_progress') order by number", [t.id]);
      const todo = ready.filter((w) => !stopAt?.(w.plan_key));
      if (!todo.length) return clock;
      for (const w of todo) {
        clock = addHours(clock, 0.5 + rand() * 8);
        await workOrderAction(db, as(memberOf(teamKeyOf.get(w.team_id)!), clock), w.id, { action: 'complete', outputs: outputsFor(w.plan_key, w.number, t.fields) });
      }
    }
    return clock;
  };
  const passControls = async (t: TicketRow, at: Date, skip: string[] = []) => {
    let clock = at;
    const ctrls = await db.query<{ id: string; key: string; team_id: string }>("select id, key, team_id from controls where ticket_id = $1 and status = 'pending'", [t.id]);
    for (const c of ctrls.filter((x) => !skip.includes(x.key))) {
      clock = addHours(clock, 0.5 + rand() * 6);
      const source = { edr: 'EDR bağlayıcısı (simülasyon)', siem: 'SIEM bağlayıcısı (simülasyon)', backup: 'Yedekleme bağlayıcısı (simülasyon)', mfa: 'Dizin bağlayıcısı (simülasyon)' }[c.key] ?? 'Manuel kanıt';
      const observed = { edr: 'Son görülme: 4 dk önce', siem: 'İlk olay alındı', backup: 'İlk tam yedek başarılı', mfa: 'MFA kayıtlı', sessions: '0 açık oturum', observed: 'Yeni sertifika gözlendi' }[c.key];
      await observeControl(db, as(memberOf(teamKeyOf.get(c.team_id)!), clock), c.id, { status: 'passed', observed, source });
    }
    return clock;
  };
  const owner = () => userId.get('deniz')!;

  // 40 kapanmış geçmiş talep: teslim süreleri ve dört pilot göstergesi için.
  const history: { type: string; who: string; fields: Record<string, unknown>; customer?: string }[] = [
    { type: 'server-vm', who: 'deniz', fields: { project: 'Ödeme mutabakatı', justification: 'Yeni modül', service_owner: owner(), environment: 'Üretim', os: 'RHEL 9', vcpu: 4, ram_gb: 16, disk_gb: 200, data_class: 'Hizmete özel', cost_center: 'FN-210' } },
    { type: 'vpn-access', who: 'burak', fields: { person_name: 'Ahmet Yıldırım', company: 'Delta Bilişim', target_systems: 'vCenter yönetim ağı', access_start: '2026-09-01', access_end: '2026-09-20', justification: 'Bakım sözleşmesi' } },
    { type: 'firewall-rule', who: 'elif', fields: { source: '10.40.0.0/24', destination: '10.20.30.0/24', port: 'TCP 5432', permanent: true, justification: 'Raporlama veritabanı erişimi' } },
    { type: 'bug-report', who: 'okan', fields: { affected_version: '4.2', steps: 'Dışa aktarımda tarih kayıyor', impact: 'Bir müşteri' }, customer: 'Marmara Gıda' },
    { type: 'purchase', who: 'okan', fields: { item: 'Ek ekran', amount: 18000, justification: 'Yeni ekip üyesi' } },
    { type: 'onboarding', who: 'zeynep', fields: { employee_name: 'Can Ertem', start_date: '2026-10-01', role_title: 'Analist', team_name: 'Finans', laptop: 'Standart dizüstü', needs_purchase: false } },
  ];
  let clock = addDays(now, -62);
  for (let i = 0; i < 40; i++) {
    const h = history[i % history.length]!;
    clock = addHours(clock, 20 + rand() * 18);
    const fields = { ...h.fields };
    if (h.type === 'vpn-access') {
      const start = addDays(clock, 1);
      fields.access_start = start.toISOString().slice(0, 10);
      fields.access_end = addDays(start, 10 + Math.round(rand() * 10)).toISOString().slice(0, 10);
    }
    const t = await createTicket(db, as(h.who, clock), { typeKey: h.type, fields, customer: h.customer, title: h.type === 'bug-report' ? 'Dışa aktarımda tarih kayması' : undefined });
    // Bazı talepler önce yanlış ekibe düşmüş: ilk seferde doğru atama göstergesi için.
    if (i % 9 === 4) await ticketAction(db, as(memberOf(teamKeyOf.get(t.owner_team_id!)!), addHours(clock, 1)), t.number, { action: 'transfer', teamKey: 'triage', reason: 'Yanlış kuyruğa düştü', misroute: true });
    let c2 = await approveAll(t, clock, approver);
    c2 = await runWork(t, c2);
    c2 = await passControls(t, c2);
    const [st] = await db.query<{ status: string }>('select status from tickets where id = $1', [t.id]);
    if (st?.status === 'resolved') await ticketAction(db, as(h.who, addHours(c2, 2)), t.number, { action: 'accept' });
    if (h.type === 'vpn-access') {
      const [asset] = await db.query<{ id: string; expires_at: Date }>('select id, expires_at from assets where origin_ticket_id = $1', [t.id]);
      if (asset && asset.expires_at < now) {
        // Çoğu zamanında kaldırılmış; biri geç kaldırılmış.
        const late = i === 13;
        await db.query("update assets set status = 'retired', retired_at = $2 where id = $1", [asset.id, addHours(asset.expires_at, late ? 50 : -6)]);
      }
    }
  }

  // ---- bugünün çalışan kayıtları ------------------------------------------------------------
  const ago = (hoursAgo: number) => addHours(now, -hoursAgo);

  // 1) Finans Linux VM: doğrulamada, SIEM ilk logu bekleniyor; vCenter 8 vCPU açmış (onaylanan 4).
  {
    const t = await createTicket(db, as('deniz', ago(76)), {
      typeKey: 'server-vm',
      fields: { project: 'Finans uygulaması', justification: 'Ay sonu kapanış raporları için yeni uygulama sunucusu', service_owner: userId.get('mert'), environment: 'Üretim', os: 'RHEL 9', vcpu: 4, ram_gb: 16, disk_gb: 300, data_class: 'Kişisel veri', cost_center: 'FN-210' },
    });
    await decide(db, as('mert', ago(73)), (await pendingApproval(t))!, 'approve');
    await decide(db, as('selin', ago(50)), (await pendingApproval(t))!, 'approve');
    const wo = async (k: string) => (await db.query<{ id: string }>('select id from work_orders where ticket_id = $1 and plan_key = $2', [t.id, k]))[0]!.id;
    await workOrderAction(db, as('ece', ago(46)), await wo('ipdns'), { action: 'complete', outputs: { hostname: 'fin-app-01', ip: '10.20.30.41' } });
    await workOrderAction(db, as('burak', ago(30)), await wo('vm'), { action: 'start' });
    await workOrderAction(db, as('burak', ago(26)), await wo('vm'), { action: 'complete', outputs: { vm_id: 'vm-1123', vcpu: 8, ram_gb: 16 }, note: 'Şablon 8 vCPU ile geldi' });
    await workOrderAction(db, as('can', ago(20)), await wo('edr'), { action: 'complete' });
    await workOrderAction(db, as('can', ago(19)), await wo('siem'), { action: 'complete' });
    await workOrderAction(db, as('gizem', ago(8)), await wo('backup'), { action: 'complete' });
    await passControls(t, ago(7), ['siem']);
    const [asset] = await db.query<{ id: string }>('select id from assets where origin_ticket_id = $1', [t.id]);
    await observeAsset(db, as('burak', ago(2)), asset!.id, { vcpu: 8, ram_gb: 16 }, 'vCenter bağlayıcısı (simülasyon)');
  }

  // 2) Yeni sunucu talebi, internet erişimiyle: yönetici onayı 2 saat 14 dakikadır bekleniyor.
  {
    await createTicket(db, as('deniz', addHours(now, -(2 + 14 / 60))), {
      typeKey: 'server-vm',
      fields: { project: 'Raporlama API', justification: 'Dış banka servisine bağlanan test ortamı', service_owner: userId.get('deniz'), environment: 'Test', os: 'Ubuntu 24.04', vcpu: 2, ram_gb: 8, disk_gb: 80, data_class: 'Hizmete özel', cost_center: 'FN-210', usage_end: addDays(now, 60).toISOString().slice(0, 10), internet_access: true, internet_justification: 'Banka API uç noktasına HTTPS çıkışı' },
    });
  }

  // 3) "Rapor boş iniyor": yazılım düzeltti, kalite sonucu bekleniyor. İkinci müşteri aynı düzeltmeye bağlı.
  let fixWo = 0;
  {
    const t = await createTicket(db, as('okan', ago(52)), {
      typeKey: 'bug-report',
      title: 'Aylık rapor boş iniyor',
      customer: 'Anadolu Lojistik',
      description: 'Müşteri: Kasım raporu PDF olarak boş iniyor. Ekranda veri görünüyor.',
      fields: { affected_version: '4.3.1', steps: 'Raporlar > Aylık > PDF indir', impact: 'Birden çok müşteri' },
    });
    const wo = async (k: string) => (await db.query<{ id: string; number: number }>('select id, number from work_orders where ticket_id = $1 and plan_key = $2', [t.id, k]))[0]!;
    await workOrderAction(db, as('okan', ago(50)), (await wo('verify')).id, { action: 'complete', note: '4.3.1 sürümünde yeniden üretildi; örnek rapor ekte' });
    await workOrderAction(db, as('elif', ago(40)), (await wo('fix')).id, { action: 'start' });
    await comment(db, as('elif', ago(39)), t.number, 'PDF şablonu boş veri kümesinde sayfayı atlıyor. Düzeltme dalı açıldı.', 'internal');
    await workOrderAction(db, as('elif', ago(6)), (await wo('fix')).id, { action: 'complete', note: 'Düzeltme 4.3.2 adayında' });
    await comment(db, as('okan', ago(5)), t.number, 'Düzeltme hazır. Kalite ekibi sonucu doğruluyor; iletişim sorumlunuz Destek ekibi.', 'public');
    fixWo = (await wo('fix')).number;

    const t2 = await createTicket(db, as('okan', ago(30)), {
      typeKey: 'bug-report',
      title: 'Kasım raporu boş geliyor',
      customer: 'Kuzey Enerji',
      fields: { affected_version: '4.3.1', steps: 'Aylık rapor PDF', impact: 'Bir müşteri' },
    });
    const v2 = (await db.query<{ id: string }>("select id from work_orders where ticket_id = $1 and plan_key = 'verify'", [t2.id]))[0]!.id;
    await workOrderAction(db, as('okan', ago(29)), v2, { action: 'complete', note: 'Aynı hata' });
    await ticketAction(db, as('okan', ago(28)), t2.number, { action: 'link_work', workOrderNumber: fixWo });
  }

  // 4) Varlık envanterinden API ile: sahibi belirsiz varlık. 3 gündür kimse üstlenmedi.
  await createTicket(db, as('cmdb', ago(74)), {
    typeKey: 'general',
    title: 'Varlığın sahibi belirsiz: db-legacy-07',
    description: 'Son keşifte görülen sunucunun hizmet sahibi kaydı yok. İlgili birim sahipliği doğrulamalı.',
    fields: {},
    source: 'api',
    productKey: 'cmdb',
    externalRef: 'cmdb:asset:db-legacy-07',
  });

  // 5) Yeni çalışan ekipmanı: satın alma tamamlandı, teslim tarihi bekleniyor.
  {
    const t = await createTicket(db, as('zeynep', ago(70)), {
      typeKey: 'onboarding',
      fields: { employee_name: 'Selim Kara', start_date: addDays(now, 5).toISOString().slice(0, 10), role_title: 'Veri analisti', team_name: 'Finans uygulamaları', laptop: 'Geliştirici dizüstü', needs_purchase: true },
    });
    await decide(db, as('ozan', ago(66)), (await pendingApproval(t))!, 'approve');
    const wo = async (k: string) => (await db.query<{ id: string }>('select id from work_orders where ticket_id = $1 and plan_key = $2', [t.id, k]))[0]!.id;
    await workOrderAction(db, as('baran', ago(60)), await wo('account'), { action: 'complete' });
    await workOrderAction(db, as('hakan', ago(24)), await wo('purchase'), { action: 'complete', note: 'Sipariş tedarikçide' });
    await workOrderAction(db, as('efe', ago(20)), await wo('laptop'), { action: 'start' });
    await workOrderAction(db, as('efe', ago(19)), await wo('laptop'), { action: 'wait', reason: 'Satın alma tamamlandı, cihazın teslim tarihi bekleniyor' });
  }

  // 6) Tedarikçi VPN: teslim edildi, 9 gün sonra bitiyor.
  {
    const t = await createTicket(db, as('burak', ago(150)), {
      typeKey: 'vpn-access',
      fields: { person_name: 'Ahmet Yıldırım', company: 'Delta Bilişim', target_systems: 'vCenter yönetim ağı, yedekleme sunucusu', access_start: addDays(now, -6).toISOString().slice(0, 10), access_end: addDays(now, 9).toISOString().slice(0, 10), justification: 'Depolama bakım sözleşmesi' },
    });
    const c2 = await approveAll(t, ago(149), approver);
    const c3 = await runWork(t, c2);
    await passControls(t, c3);
    await ticketAction(db, as('burak', ago(100)), t.number, { action: 'accept' });
  }

  // 7) Geçici firewall kuralı: süresi 3 gün önce doldu, hâlâ aktif (zamanlayıcı kaldırma işini açar).
  {
    const t = await createTicket(db, as('elif', addDays(now, -20)), {
      typeKey: 'firewall-rule',
      fields: { source: '10.40.0.15', destination: '185.12.4.20', port: 'TCP 443', permanent: false, rule_end: addDays(now, -3).toISOString().slice(0, 10), justification: 'Ödeme sağlayıcısı entegrasyon testi' },
    });
    const c2 = await approveAll(t, addDays(now, -20), approver);
    await runWork(t, c2);
    await ticketAction(db, as('elif', addDays(now, -18)), t.number, { action: 'accept' });
  }

  // 8) Risk kabulü: OpenSSL bulgusu, 24 gün sonra bitiyor.
  {
    const t = await createTicket(db, as('burak', addDays(now, -6)), {
      typeKey: 'risk-exception',
      fields: { finding: 'OpenSSL 3.0 eski sürüm (yama penceresi bekleniyor)', asset_name: 'yedek-proxy-02', compensating_control: 'Yalnız iç ağdan erişim, WAF kuralı', exception_end: addDays(now, 24).toISOString().slice(0, 10) },
    });
    await approveAll(t, addDays(now, -6), approver);
  }

  // 9) 120.000 TL satın alma: yönetici onayladı, bütçe sahibi 5 saattir bekliyor.
  {
    const t = await createTicket(db, as('okan', ago(9)), { typeKey: 'purchase', fields: { item: 'Çağrı merkezi kulaklık yenileme (40 adet)', amount: 120000, supplier: 'Ses Teknoloji', justification: 'Mevcut kulaklıklar garanti dışı, arıza oranı yüksek' } });
    await decide(db, as('ozan', ago(5)), (await pendingApproval(t))!, 'approve');
  }

  // 10) İşten çıkış: cihaz iade alındı, hesaplar kapatılıyor.
  // 11) Ayrılan çalışanın test VM'i: 20 gün sonra bitiyor, sahibi ayrıldı.
  {
    const t = await createTicket(db, as('sevda', addDays(now, -40)), {
      typeKey: 'server-vm',
      fields: { project: 'Tahmin modeli denemesi', justification: 'Model denemesi', service_owner: userId.get('sevda'), environment: 'Test', os: 'Ubuntu 24.04', vcpu: 2, ram_gb: 8, disk_gb: 100, data_class: 'Genel', cost_center: 'FN-215', usage_end: addDays(now, 20).toISOString().slice(0, 10) },
    });
    let c2 = await approveAll(t, addDays(now, -40), approver);
    c2 = await runWork(t, c2);
    c2 = await passControls(t, c2);
    await ticketAction(db, as('sevda', addHours(c2, 3)), t.number, { action: 'accept' });

    const off = await createTicket(db, as('zeynep', ago(30)), { typeKey: 'offboarding', fields: { employee: userId.get('sevda'), last_day: addDays(now, -1).toISOString().slice(0, 10), handover_to: userId.get('deniz') } });
    const wo = async (k: string) => (await db.query<{ id: string }>('select id from work_orders where ticket_id = $1 and plan_key = $2', [off.id, k]))[0]!.id;
    await workOrderAction(db, as('murat', ago(20)), await wo('device'), { action: 'complete', note: 'Dizüstü ve kart iade alındı' });
    await workOrderAction(db, as('baran', ago(3)), await wo('accounts'), { action: 'start' });
    await db.query('update users set active = false where id = $1', [userId.get('sevda')]);
    await db.query('update sessions set revoked_at = $2 where user_id = $1', [userId.get('sevda'), now]);
  }

  // 12) Kapsamı değişen firewall talebi: port eklendi, onaylar yenilendi.
  {
    const t = await createTicket(db, as('deniz', ago(28)), {
      typeKey: 'firewall-rule',
      fields: { source: '10.20.30.41', destination: '10.50.8.12', port: 'TCP 443', permanent: true, justification: 'Finans uygulaması → muhasebe servisi' },
    });
    await decide(db, as('mert', ago(25)), (await pendingApproval(t))!, 'approve');
    await ticketAction(db, as('deniz', ago(4)), t.number, { action: 'change_scope', fields: { port: 'TCP 443, TCP 8443' }, reason: 'Muhasebe servisinin yönetim arayüzü de gerekiyor' });
  }

  // 13) Bilgi istenen talep: yönetici kullanıcı sayısını sordu.
  {
    const t = await createTicket(db, as('deniz', ago(26)), { typeKey: 'purchase', fields: { item: 'Raporlama aracı ek lisans', amount: 32000, justification: 'Ekip büyüdü' } });
    await decide(db, as('mert', ago(22)), (await pendingApproval(t))!, 'info', 'Kaç kullanıcı için? Mevcut boş lisans var mı?');
  }

  // 14) Çözüldü, kabul bekliyor.
  {
    const t = await createTicket(db, as('deniz', ago(20)), { typeKey: 'general', title: 'Paylaşılan rapor klasörüne erişim', description: 'Finans paylaşım klasörünü göremiyorum.', fields: {} });
    await ticketAction(db, as('kerem', ago(18)), t.number, { action: 'claim' });
    await ticketAction(db, as('kerem', ago(16)), t.number, { action: 'resolve', reply: 'Finans-Rapor grubuna eklendiniz; oturumu kapatıp açınca klasör görünecek.' });
  }

  // 15) Sertifika yenileme: platform ekibinde sırada.
  await createTicket(db, as('can', ago(3)), { typeKey: 'cert-renewal', fields: { service: 'Müşteri portalı', domain: 'portal.ornek.test', current_expiry: addDays(now, 12).toISOString().slice(0, 10) } });

  return true;
}
