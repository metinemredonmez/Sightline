import { z } from 'zod';

export const PRODUCT_NAME = 'Sightline';

const DEV_INTERNAL_TOKEN = 'dev-internal-token-not-for-production';
const DEV_AI_TOKEN = 'dev-ai-token-not-for-production';

// Varsayılan, okunan ortamın NODE_ENV değerine göre parse sonrası verilir (process.env'e değil).
const bool = () =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true' || v === '1'));

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().optional().transform((v) => (v ? v : undefined)),
  PGLITE_DIR: z.string().default('.data/pglite'),
  ORG_NAME: z.string().min(1).default('Örnek Kurum'),
  DEMO_MODE: bool(),
  DEMO_PASSWORD: z.string().default('Demo-Sightline-2026'),
  INTERNAL_TOKEN: z.string().optional().transform((v) => v || undefined),
  AI_SERVICE_URL: z.string().default('http://127.0.0.1:8000'),
  AI_SERVICE_TOKEN: z.string().optional().transform((v) => v || undefined),
  REQUIRE_ADMIN_MFA: bool(),
  SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(12),
});

export type Config = Omit<z.infer<typeof Env>, 'DEMO_MODE' | 'REQUIRE_ADMIN_MFA'> & { DEMO_MODE: boolean; REQUIRE_ADMIN_MFA: boolean; internalToken: string; aiToken: string };

/**
 * KEY-01: üretimde eksik ya da geliştirme varsayılanı olan sır, demo modu veya kapalı yönetici MFA'sı ile başlamayı reddeder.
 * Sırların değeri hiçbir hata mesajına ya da loga yazılmaz.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Env.parse(source);
  const prod = parsed.NODE_ENV === 'production';
  const env = { ...parsed, DEMO_MODE: parsed.DEMO_MODE ?? !prod, REQUIRE_ADMIN_MFA: parsed.REQUIRE_ADMIN_MFA ?? prod };
  const problems: string[] = [];
  if (env.NODE_ENV === 'production') {
    if (env.DEMO_MODE) problems.push('DEMO_MODE üretimde kapalı olmalı');
    if (!env.DATABASE_URL) problems.push('DATABASE_URL zorunlu (PGlite yalnız geliştirme içindir)');
    if (!env.INTERNAL_TOKEN || env.INTERNAL_TOKEN.length < 32) problems.push('INTERNAL_TOKEN en az 32 karakter olmalı');
    if (!env.AI_SERVICE_TOKEN || env.AI_SERVICE_TOKEN.length < 32) problems.push('AI_SERVICE_TOKEN en az 32 karakter olmalı');
    if (!env.REQUIRE_ADMIN_MFA) problems.push('REQUIRE_ADMIN_MFA üretimde kapatılamaz');
    if (env.INTERNAL_TOKEN === DEV_INTERNAL_TOKEN || env.AI_SERVICE_TOKEN === DEV_AI_TOKEN) problems.push('geliştirme sırları üretimde kullanılamaz');
  }
  if (problems.length) throw new Error('Güvensiz yapılandırma: ' + problems.join('; '));
  return {
    ...env,
    internalToken: env.INTERNAL_TOKEN ?? DEV_INTERNAL_TOKEN,
    aiToken: env.AI_SERVICE_TOKEN ?? DEV_AI_TOKEN,
  };
}
