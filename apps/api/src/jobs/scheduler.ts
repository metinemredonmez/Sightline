import type { Db } from '../db/index.ts';
import { loadActor } from '../domain/context.ts';
import { sweepExpired } from '../domain/engine.ts';

/**
 * Süre sonu taraması: süresi dolan geçici erişim, kural ve kaynak için kaldırma işi bir kez açılır.
 * MVP'de süreç içi zamanlayıcı; çoklu kopyada BullMQ + Redis'e taşınır (iş tekil, BUS-05).
 */
export function startScheduler(db: Db, everyMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const orgs = await db.query<{ id: string; sys: string | null }>("select o.id, (select u.id from users u where u.org_id = o.id and u.email = 'zamanlayici@sistem.local') as sys from orgs o");
      for (const o of orgs) {
        if (!o.sys) continue;
        const actor = await loadActor(db, o.sys);
        if (!actor) continue;
        const opened = await sweepExpired(db, { db, actor, now: new Date(), requestId: 'scheduler' });
        if (opened) console.log(`Süre sonu: ${opened} kaldırma işi açıldı.`);
      }
    } catch (e) {
      console.error('Zamanlayıcı hatası', e);
    } finally {
      running = false;
    }
  };
  void tick();
  const h = setInterval(tick, everyMs);
  return () => clearInterval(h);
}
