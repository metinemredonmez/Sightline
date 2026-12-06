import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { authHook, authRoutes } from './auth.ts';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import { AppError } from './lib/util.ts';
import { routes } from './routes.ts';

export function buildApp(db: Db, cfg: Config) {
  const app = Fastify({
    logger: cfg.NODE_ENV === 'test' ? false : { level: 'info', redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-internal-token"]'] },
    bodyLimit: 512 * 1024,
    genReqId: () => randomUUID(),
    requestIdHeader: false,
  });
  app.decorateRequest('clientIp', '');
  app.addHook('onRequest', authHook(db, cfg));
  app.addHook('onSend', async (_req, reply) => {
    reply.header('cache-control', 'no-store');
    reply.header('x-content-type-options', 'nosniff');
  });
  // EXC: hatalar kapalı başarısız olur; iç ayrıntı istemciye sızmaz.
  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) return reply.code(err.status).send({ error: err.code, message: err.message, requestId: req.id });
    if (err instanceof ZodError) return reply.code(400).send({ error: 'bad_request', message: 'Geçersiz istek: ' + err.issues.map((i) => `${i.path.join('.') || 'gövde'} ${i.message}`).join('; '), requestId: req.id });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode < 500) return reply.code(e.statusCode).send({ error: 'bad_request', message: e.message ?? 'Geçersiz istek', requestId: req.id });
    req.log.error(err);
    return reply.code(500).send({ error: 'internal', message: 'Beklenmeyen bir hata oluştu.', requestId: req.id });
  });
  authRoutes(app, db, cfg);
  routes(app, db, cfg);
  return app;
}
