import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDb } from './db/index.ts';
import { startScheduler } from './jobs/scheduler.ts';
import { seed } from './seed/index.ts';

const cfg = loadConfig();
const db = await openDb({ databaseUrl: cfg.DATABASE_URL, pgliteDir: cfg.PGLITE_DIR });
if (cfg.DEMO_MODE) {
  const t0 = Date.now();
  if (await seed(db, { orgName: cfg.ORG_NAME, demoPassword: cfg.DEMO_PASSWORD })) console.log(`Demo verisi kuruldu (${Date.now() - t0} ms).`);
}
const app = buildApp(db, cfg);
const stop = startScheduler(db);
await app.listen({ host: cfg.HOST, port: cfg.PORT });

const shutdown = async () => {
  stop();
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
