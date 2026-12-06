import { rmSync } from 'node:fs';
import { loadConfig } from '../config.ts';

// Geliştirme verisini siler; API yeniden başlayınca demo verisi baştan kurulur.
const cfg = loadConfig();
if (cfg.DATABASE_URL || cfg.NODE_ENV === 'production') throw new Error('Yalnız gömülü geliştirme veritabanı sıfırlanabilir.');
rmSync(cfg.PGLITE_DIR, { recursive: true, force: true });
console.log(`${cfg.PGLITE_DIR} silindi.`);
