import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Sorgu yüzeyi: PGlite (geliştirme/test) ve node-postgres (üretim) aynı SQL'i ($1 parametreleri) çalıştırır. */
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Db extends Queryable {
  /** BUS-02: kontrol ve güncelleme aynı işlem içinde yürür. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const here = dirname(fileURLToPath(import.meta.url));

async function pgliteDb(dir: string | undefined): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  if (dir) mkdirSync(dir, { recursive: true });
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.waitReady;
  // PGlite tek bağlantıdır: işlemleri sıraya koyarak iç içe geçmelerini önleriz.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };
  const wrap = (q: { query: (s: string, p?: unknown[]) => Promise<{ rows: unknown[] }> }): Queryable => ({
    async query<T>(sql: string, params?: unknown[]) {
      const r = await q.query(sql, params);
      return r.rows as T[];
    },
  });
  return {
    query: <T>(sql: string, params?: unknown[]) => serial(() => wrap(pg).query<T>(sql, params)),
    tx: <T>(fn: (q: Queryable) => Promise<T>) => serial(() => pg.transaction((t) => fn(wrap(t)))),
    exec: (sql: string) => serial(async () => void (await pg.exec(sql))),
    close: () => pg.close(),
  };
}

async function postgresDb(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return {
    async query<T>(sql: string, params?: unknown[]) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const out = await fn({ query: async <R>(s: string, p?: unknown[]) => (await client.query(s, p)).rows as R[] });
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback');
        throw e;
      } finally {
        client.release();
      }
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    close: () => pool.end(),
  };
}

export async function openDb(opts: { databaseUrl?: string; pgliteDir?: string; memory?: boolean }): Promise<Db> {
  const db = opts.databaseUrl ? await postgresDb(opts.databaseUrl) : await pgliteDb(opts.memory ? undefined : opts.pgliteDir);
  await migrate(db);
  return db;
}

/** migrations/*.sql dosyalarını sırayla ve bir kez uygular. */
export async function migrate(db: Db) {
  await db.exec('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const done = new Set((await db.query<{ name: string }>('select name from schema_migrations')).map((r) => r.name));
  const dir = join(here, 'migrations');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), 'utf8');
    await db.tx(async (q) => {
      for (const stmt of splitSql(sql)) await q.query(stmt);
      await q.query('insert into schema_migrations (name) values ($1)', [file]);
    });
  }
}

function splitSql(sql: string): string[] {
  return sql
    .split(/;\s*$/m)
    .map((s) => s.replace(/^\s*--.*$/gm, '').trim())
    .filter(Boolean);
}
