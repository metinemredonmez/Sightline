/**
 * P0 güvenlik ve iş kuralı testleri (red-team kataloğu: AZ, BUS, LOG, KEY).
 * Her testte önce meşru işlemin çalıştığı gösterilir, sonra tek değişken değişir;
 * HTTP kodu ile birlikte veritabanındaki yan etki de kontrol edilir (yalnız 403 görmek kanıt değildir).
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb, type Db } from '../src/db/index.ts';
import { timeStep, totp } from '../src/lib/totp.ts';
import { id } from '../src/lib/util.ts';
import { seed } from '../src/seed/index.ts';

let db: Db;
let app: FastifyInstance;

type Res = { status: number; body: any };

async function call(token: string | null, method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, auth?: string): Promise<Res> {
  const headers: Record<string, string> = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (auth) headers.authorization = auth;
  const r = await app.inject({ method, url, headers, ...(body === undefined ? {} : { payload: body as object }) });
  return { status: r.statusCode, body: r.body ? JSON.parse(r.body) : null };
}

const tokens = new Map<string, string>();
async function as(email: string) {
  const hit = tokens.get(email);
  if (hit) return hit;
  const r = await call(null, 'POST', '/auth/demo-login', { email });
  expect(r.status, `demo giriş ${email}`).toBe(200);
  tokens.set(email, r.body.token);
  return r.body.token as string;
}

const VM_FIELDS = {
  project: 'Finans raporlama',
  justification: 'Yeni raporlama modülünün test ortamı',
  environment: 'Test',
  os: 'RHEL 9',
  vcpu: 4,
  ram_gb: 8,
  disk_gb: 100,
  data_class: 'Genel',
  cost_center: 'CC-410',
  usage_end: '2027-06-30',
  internet_access: false,
};

async function openVm(email: string, title: string) {
  const [u] = await db.query<{ id: string }>('select id from users where email = $1', [email]);
  const r = await call(await as(email), 'POST', '/tickets', { typeKey: 'server-vm', fields: { ...VM_FIELDS, service_owner: u!.id }, title });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.number as number;
}

async function detail(email: string, n: number) {
  const r = await call(await as(email), 'GET', `/tickets/${n}`);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body;
}

async function approveNext(email: string, n: number) {
  const d = await detail(email, n);
  const ap = d.approvals.find((a: { status: string; canDecide: boolean }) => a.status === 'pending' && a.canDecide);
  expect(ap, `${email} için bekleyen onay`).toBeTruthy();
  const r = await call(await as(email), 'POST', `/approvals/${ap.id}/decide`, { decision: 'approve' });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

beforeAll(async () => {
  db = await openDb({ memory: true });
  await seed(db, { orgName: 'Örnek Kurum', demoPassword: 'Test-Parola-2026!' });
  app = buildApp(db, loadConfig({ NODE_ENV: 'test', DEMO_MODE: 'true' }));
  await app.ready();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('görev ayrılığı (AZ, BUS)', () => {
  it('talep sahibi, onay rolü olsa bile kendi talebini onaylayamaz; reddedilen deneme kayda geçer', async () => {
    // Selin değişiklik yöneticisi (cm). Kendi VM talebini açar; yönetici onayından sonra cm adımı ona düşer.
    const n = await openVm('selin@ornek.test', 'Kendi test sunucum');
    await approveNext('ozan@ornek.test', n);

    const d = await detail('selin@ornek.test', n);
    const cm = d.approvals.find((a: { label: string }) => a.label.startsWith('Değişiklik yönetimi'));
    expect(cm.status).toBe('pending');
    expect(cm.canDecide).toBe(false);

    const r = await call(await as('selin@ornek.test'), 'POST', `/approvals/${cm.id}/decide`, { decision: 'approve' });
    expect(r.status).toBe(403);

    const [row] = await db.query<{ status: string; decided_by: string | null }>('select status, decided_by from approvals where id = $1', [cm.id]);
    expect(row).toEqual({ status: 'pending', decided_by: null });
    const log = await db.query<{ outcome: string; reason: string }>("select outcome, reason from audit_log where action = 'approval.decide' and object_id = $1", [cm.id]);
    expect(log).toEqual([{ outcome: 'denied', reason: 'self_approval' }]);
  });

  it('onaya atanmamış kişi karar veremez', async () => {
    const n = await openVm('deniz@ornek.test', 'Rapor sunucusu');
    const d = await detail('mert@ornek.test', n);
    const ap = d.approvals.find((a: { status: string }) => a.status === 'pending');
    const r = await call(await as('elif@ornek.test'), 'POST', `/approvals/${ap.id}/decide`, { decision: 'approve' });
    expect(r.status).toBe(403);
    const [row] = await db.query<{ status: string }>('select status from approvals where id = $1', [ap.id]);
    expect(row!.status).toBe('pending');
  });
});

describe('kurum izolasyonu (AZ-03)', () => {
  it('başka kurumun kullanıcısı talebi, onayı ve varlığı göremez, değiştiremez', async () => {
    const n = await openVm('deniz@ornek.test', 'İzolasyon deneme sunucusu');
    const staff = await detail('mert@ornek.test', n);
    const approvalId = staff.approvals.find((a: { status: string }) => a.status === 'pending').id;
    const [asset] = await db.query<{ id: string }>('select id from assets limit 1');

    const org2 = id();
    await db.query("insert into orgs (id, name, slug) values ($1, 'Başka Kurum', 'baska')", [org2]);
    await db.query("insert into users (id, org_id, email, name, title, roles) values ($1, $2, 'yabanci@baska.test', 'Yabancı Yönetici', 'Yönetici', $3::text[])", [id(), org2, ['admin', 'auditor', 'portfolio']]);
    const other = await as('yabanci@baska.test');

    expect((await call(other, 'GET', `/tickets/${n}`)).status).toBe(404);
    expect((await call(other, 'POST', `/tickets/${n}/comments`, { body: 'sızma', visibility: 'public' })).status).toBe(404);
    expect((await call(other, 'POST', `/approvals/${approvalId}/decide`, { decision: 'approve' })).status).toBe(404);
    expect((await call(other, 'GET', `/assets/${asset!.id}`)).status).toBe(404);
    const list = await call(other, 'GET', '/tickets');
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
    const reports = await call(other, 'GET', '/reports');
    expect(reports.body.delivery.count).toBe(0);

    const [ap] = await db.query<{ status: string }>('select status from approvals where id = $1', [approvalId]);
    expect(ap!.status).toBe('pending');
    const [c] = await db.query<{ n: number }>("select count(*)::int as n from comments where body = 'sızma'");
    expect(c!.n).toBe(0);
  });
});

describe('görünürlük dalları (regresyon)', () => {
  it('geniş okuyucu ve ekip üyesi varlık ve kuyruk görünümlerini açabilir; talep sahibi tüm kuyruğu açamaz', async () => {
    const ozan = await as('ozan@ornek.test');
    const burak = await as('burak@ornek.test');
    const assets = await call(burak, 'GET', '/assets');
    expect(assets.status).toBe(200);
    expect(assets.body.length).toBeGreaterThan(0);
    expect((await call(ozan, 'GET', `/assets/${assets.body[0].id}`)).status).toBe(200);
    expect((await call(ozan, 'GET', '/queue?scope=all')).status).toBe(200);
    expect((await call(burak, 'GET', '/queue?scope=team')).status).toBe(200);
    expect((await call(await as('deniz@ornek.test'), 'GET', '/queue?scope=all')).status).toBe(403);
  });
});

describe('dahili not (AZ, BOPLA)', () => {
  it('talep sahibi dahili notu görmez ve yazamaz; ekip görür', async () => {
    const n = await openVm('deniz@ornek.test', 'Dahili not deneme');
    const owner = await detail('kerem@ornek.test', n);
    expect(owner.view).toBe('staff');

    const secret = 'Dahili: maliyet merkezi yanlış olabilir';
    expect((await call(await as('kerem@ornek.test'), 'POST', `/tickets/${n}/comments`, { body: secret, visibility: 'internal' })).status).toBe(200);
    expect((await call(await as('kerem@ornek.test'), 'POST', `/tickets/${n}/comments`, { body: 'Talebiniz incelemede.', visibility: 'public' })).status).toBe(200);

    const mine = await detail('deniz@ornek.test', n);
    expect(mine.view).toBe('requester');
    const texts = mine.timeline.map((x: { text: string }) => x.text);
    expect(texts).toContain('Talebiniz incelemede.');
    expect(texts).not.toContain(secret);
    expect(mine.timeline.every((x: { internal: boolean }) => !x.internal)).toBe(true);

    const staffView = await detail('kerem@ornek.test', n);
    expect(staffView.timeline.map((x: { text: string }) => x.text)).toContain(secret);

    const r = await call(await as('deniz@ornek.test'), 'POST', `/tickets/${n}/comments`, { body: 'dahili deneme', visibility: 'internal' });
    expect(r.status).toBe(403);
  });
});

describe('iş emri bağımlılığı (BUS)', () => {
  it('önceki iş bitmeden sonraki başlamaz; çıktılar sonrakine girdi olarak geçer', async () => {
    const n = await openVm('deniz@ornek.test', 'Bağımlılık deneme sunucusu');
    await approveNext('mert@ornek.test', n);
    await approveNext('selin@ornek.test', n);

    const d = await detail('kerem@ornek.test', n);
    const ipdns = d.workOrders.find((w: { title: string }) => w.title.startsWith('IP ve DNS'));
    const vm = d.workOrders.find((w: { title: string }) => w.title.startsWith('VM oluştur'));
    expect(ipdns.status).toBe('ready');
    expect(vm.status).not.toBe('ready');

    // Platform ekibi, bağımlılık bitmeden VM işini kapatamaz; başka ekibin işine de dokunamaz.
    expect((await call(await as('burak@ornek.test'), 'POST', `/work-orders/${vm.id}/actions`, { action: 'complete', outputs: { vm_id: 'vm-1', vcpu: 4, ram_gb: 8 } })).status).toBe(409);
    expect((await call(await as('burak@ornek.test'), 'POST', `/work-orders/${ipdns.id}/actions`, { action: 'complete', outputs: { hostname: 'x', ip: 'y' } })).status).toBe(403);

    // Ağ ekibi tamamlar: hostname ve IP sonraki işe girdi olur.
    const ok = await call(await as('ece@ornek.test'), 'POST', `/work-orders/${ipdns.id}/actions`, { action: 'complete', outputs: { hostname: 'fin-test-07', ip: '10.20.30.7' } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);

    const after = await detail('kerem@ornek.test', n);
    const vm2 = after.workOrders.find((w: { id: string }) => w.id === vm.id);
    expect(vm2.status).toBe('ready');
    expect(vm2.inputs).toMatchObject({ hostname: 'fin-test-07', ip: '10.20.30.7' });
  });
});

describe('bağlı uygulama olayları (BUS-02 idempotency, API anahtarı)', () => {
  it('aynı olay iki kez gelirse tek talep açılır; aynı dış kayıt mevcut talebe eklenir; iptal edilen anahtar reddedilir', async () => {
    const created = await call(await as('kerem@ornek.test'), 'POST', '/admin/api-clients', { name: 'İzleme sistemi (test)' });
    expect(created.status).toBe(200);
    const key = created.body.key as string;
    const auth = `Bearer ${key}`;
    const ev = { event_id: 'evt-1', external_ref: 'MON-77', type: 'general', title: 'Disk doluluğu yüzde 95' };

    const first = await call(null, 'POST', '/api/v1/events', ev, auth);
    expect(first.status).toBe(201);
    const again = await call(null, 'POST', '/api/v1/events', ev, auth);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ number: first.body.number, duplicate: true });

    const append = await call(null, 'POST', '/api/v1/events', { ...ev, event_id: 'evt-2', title: 'Disk doluluğu yüzde 98' }, auth);
    expect(append.body).toMatchObject({ number: first.body.number, appended: true });

    // Eşzamanlı aynı olay: yine tek talep.
    const burst = await Promise.all([1, 2, 3].map(() => call(null, 'POST', '/api/v1/events', { ...ev, event_id: 'evt-3', external_ref: 'MON-78' }, auth)));
    expect(new Set(burst.map((b) => b.body.number)).size).toBe(1);

    const [cnt] = await db.query<{ a: number; b: number }>(
      "select count(*) filter (where external_ref = 'MON-77')::int as a, count(*) filter (where external_ref = 'MON-78')::int as b from tickets",
    );
    expect(cnt).toEqual({ a: 1, b: 1 });

    expect((await call(null, 'POST', '/api/v1/events', { ...ev, event_id: 'evt-9' }, 'Bearer sl_yanlis-anahtar')).status).toBe(401);
    expect((await call(await as('kerem@ornek.test'), 'POST', `/admin/api-clients/${created.body.id}/revoke`, {})).status).toBe(200);
    expect((await call(null, 'POST', '/api/v1/events', { ...ev, event_id: 'evt-10' }, auth)).status).toBe(401);
  });
});

describe('denetim kaydı bütünlüğü (LOG-01)', () => {
  it('zincir doğrulanır; araya müdahale kırık olarak görünür', async () => {
    const t = await as('leyla@ornek.test');
    const ok = await call(t, 'GET', '/audit/verify');
    expect(ok.body.ok).toBe(true);
    expect(ok.body.checked).toBeGreaterThan(5);

    const [mid] = await db.query<{ id: string }>('select id::text as id from audit_log order by id limit 1 offset 3');
    await db.query("update audit_log set reason = 'değiştirildi' where id = $1::bigint", [mid!.id]);
    const broken = await call(t, 'GET', '/audit/verify');
    expect(broken.body).toMatchObject({ ok: false, brokenAt: mid!.id });
  });

  it('talep sahibi denetim kaydını okuyamaz', async () => {
    expect((await call(await as('deniz@ornek.test'), 'GET', '/audit')).status).toBe(403);
  });
});

describe('giriş, iki adımlı doğrulama ve oturum (AUT-01, AUT-02, SES-02)', () => {
  const PW = 'Test-Parola-2026!';
  const login = (email: string, password = PW) => call(null, 'POST', '/auth/login', { email, password });

  it('MFA açılınca eski oturum düşer; yarım oturum işlem yapamaz; aynı kod iki kez kullanılamaz', async () => {
    const first = await login('kerem@ornek.test');
    expect(first.status).toBe(200);
    expect(first.body.mfaRequired).toBe(false);
    const setup = await call(first.body.token, 'POST', '/auth/mfa/setup', {});
    expect(setup.status).toBe(200);
    const s0 = timeStep();
    const enabled = await call(first.body.token, 'POST', '/auth/mfa/enable', { code: totp(setup.body.secret, s0) });
    expect(enabled.status).toBe(200);
    expect((await call(first.body.token, 'GET', '/auth/me')).status).toBe(401); // SES-02: eski oturum iptal

    const a = await login('kerem@ornek.test');
    const b = await login('kerem@ornek.test');
    expect(a.body.mfaRequired).toBe(true);
    expect((await call(a.body.token, 'GET', '/home')).status).toBe(401); // yarım oturum
    // MFA açarken kullanılan kod tekrar oynatılamaz.
    expect((await call(a.body.token, 'POST', '/auth/mfa/verify', { code: totp(setup.body.secret, s0) })).status).toBe(401);
    // Aynı yeni kod iki oturumdan eşzamanlı gelirse yalnız biri geçer.
    const next = totp(setup.body.secret, s0 + 1);
    const both = await Promise.all([a, b].map((x) => call(x.body.token, 'POST', '/auth/mfa/verify', { code: next })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
    const winner = both.find((r) => r.status === 200)!;
    expect((await call(winner.body.token, 'GET', '/admin/overview')).status).toBe(200);
  });

  it('hesap başına 5 hatalı denemeden sonra doğru parola da geçici olarak reddedilir; yanıt hesabın varlığını açık etmez', async () => {
    const ghost = await login('yok@ornek.test', 'yanlis');
    const wrong = await login('ayse@ornek.test', 'yanlis');
    expect(ghost.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(ghost.body.message).toBe(wrong.body.message);
    for (let i = 0; i < 4; i++) await login('ayse@ornek.test', 'yanlis');
    const locked = await login('ayse@ornek.test');
    expect(locked.status).toBe(429);
    expect(locked.body.token).toBeUndefined();
    const [n] = await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'auth.login' and outcome in ('failed','denied')");
    expect(n!.n).toBeGreaterThanOrEqual(7);
  });
});

describe('üretim yapılandırması (KEY-01)', () => {
  it('geliştirme sırları, demo modu ve eksik veritabanı ile üretimde başlamaz', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'true' })).toThrow(/Güvensiz yapılandırma/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'false', DATABASE_URL: 'postgres://x', INTERNAL_TOKEN: 'dev-internal-token-not-for-production', AI_SERVICE_TOKEN: 'a'.repeat(40) }),
    ).toThrow(/geliştirme sırları/);
    expect(() =>
      loadConfig({ NODE_ENV: 'production', DEMO_MODE: 'false', DATABASE_URL: 'postgres://x', INTERNAL_TOKEN: 'b'.repeat(40), AI_SERVICE_TOKEN: 'a'.repeat(40) }),
    ).not.toThrow();
  });
});
