# Sightline

Kurum geneli talep, onay ve iş emri platformu. Bir kişi ya da bağlı bir uygulama talep açar, platform işi doğru ekiplere
dağıtır ve herkes yetkisi dahilinde aynı kayıt numarasından sonucu izler.

> Aynı kayıt, her rolün kendi bakışı: talep sahibi sıradaki adımı, ekip üstleneceği işi, onaylayan tam olarak neye onay
> verdiğini, denetçi kararı ve dayanağını görür.

**Durum:** MVP yapım aşamasında. Kaynak araştırma belgeleri `docs/kaynak/` altında.

## Yığın

| Katman | Dil ve teknoloji |
|---|---|
| Çekirdek API (`apps/api`) | TypeScript, Node.js, Fastify 5, Zod, PostgreSQL (geliştirmede gömülü PGlite) |
| Web (`apps/web`) | TypeScript, Next.js 16, React 19, BFF (oturum httpOnly çerezde) |
| AI servisi (`services/ai`) | Python 3.12+, FastAPI; talep sınıflandırma, benzer kayıt, durum özeti |
