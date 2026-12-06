/**
 * Duman testi: her demo kişisi bütün okuma uçlarını ve görebildiği her talep, varlık ve katalog kartını açar.
 * Yetkisiz uç 403/404 dönebilir; hiçbir yanıt 500 olmamalı (EXC: kapalı ve öngörülebilir hata).
 */
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDb, type Db } from '../src/db/index.ts';
import { seed } from '../src/seed/index.ts';

let db: Db;
let app: FastifyInstance;

beforeAll(async () => {
  db = await openDb({ memory: true });
  await seed(db, { orgName: 'Örnek Kurum', demoPassword: 'Test-Parola-2026!' });
  app = buildApp(db, loadConfig({ NODE_ENV: 'test', DEMO_MODE: 'true', AI_SERVICE_URL: 'http://127.0.0.1:9' }));
  await app.ready();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await db?.close();
});

const LISTS = ['/auth/me', '/home', '/counts', '/notifications', '/catalog', '/users', '/tickets', '/queue', '/queue?scope=all', '/approvals', '/assets', '/obligations?days=120', '/reports', '/audit', '/audit/verify', '/admin/overview'];

it('hiçbir kişi için okuma uçları 500 dönmez', async () => {
  const users = await db.query<{ email: string }>('select email from users where not is_service and active order by email');
  const failures: string[] = [];
  let calls = 0;
  for (const { email } of users) {
    const login = await app.inject({ method: 'POST', url: '/auth/demo-login', payload: { email } });
    const token = JSON.parse(login.body).token as string;
    const get = async (url: string) => {
      calls++;
      const r = await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
      if (r.statusCode >= 500) failures.push(`${email} ${url} → ${r.statusCode}`);
      return r.statusCode === 200 ? JSON.parse(r.body) : null;
    };
    const lists: Record<string, any> = {};
    for (const u of LISTS) lists[u] = await get(u);
    for (const t of (lists['/tickets'] ?? []) as { number: number }[]) {
      await get(`/tickets/${t.number}`);
      await get(`/tickets/${t.number}/similar`);
    }
    for (const x of (lists['/assets'] ?? []) as { id: string }[]) await get(`/assets/${x.id}`);
    for (const c of (lists['/catalog'] ?? []) as { key: string }[]) await get(`/catalog/${c.key}`);
    for (const k of ['mine', 'assigned', 'team', 'waiting_requester', 'unowned', 'open', 'all', 'closed']) await get(`/tickets?view=${k}`);
  }
  expect(failures).toEqual([]);
  expect(calls).toBeGreaterThan(300);
}, 240_000);
