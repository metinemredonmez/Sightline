# Mimari

## Bileşenler

```
Tarayıcı ──(çerez: sl_session, httpOnly, SameSite=Strict)──▶ Web / BFF (Next.js, :3000)
                                                              │  Authorization: Bearer <oturum>
                                                              │  x-internal-token + x-client-ip
                                                              ▼
Bağlı uygulama ──(Bearer sl_… API anahtarı)──────────────▶ Çekirdek API (Fastify, :4000) ──▶ PostgreSQL / PGlite
                                                              │  Bearer AI_SERVICE_TOKEN
                                                              ▼
                                                           AI servisi (FastAPI, :8000) ──▶ Claude (isteğe bağlı)
```

| Bileşen | Dil | Sorumluluk | Bilerek yapmadığı |
|---|---|---|---|
| `apps/api` | TypeScript (Node 22) | Kayıt modeli, iş akışı motoru, yetki, denetim kaydı, zamanlayıcı, dış API | Arayüz; model çağrısı |
| `apps/web` | TypeScript (Next.js 16) | Sayfalar, sunucu eylemleri (BFF), güvenlik başlıkları ve CSP | Yetki kararı (her zaman API'de) |
| `services/ai` | Python 3.12 | Talep sınıflandırma, benzer kayıt, sade durum özeti, maliyet defteri | Veritabanına erişim; araç kullanımı |

**Dil seçimi.** Çekirdek ve web aynı dilde (TypeScript) olunca alan tipleri (`apps/web/lib/types.ts` ↔
`apps/api/src/domain/views.ts`) tek ekip tarafından aynı kavramlarla korunur; belge 2'nin önerdiği "TypeScript/Node ve
PostgreSQL ile çekirdek, Next.js panel" çizgisi de budur. AI servisi Python'dadır: Türkçe metin işleme, ileride gömme
(embedding) ve değerlendirme araçları bu ekosistemde olgun; ayrı süreç olması modele giden veriyi tek bir dar arayüzde
toplar.

## Kayıt modeli

Tablolar (`apps/api/src/db/migrations/001_init.sql`): `orgs`, `users`, `teams`, `team_members`, `products`,
`request_types`, `routing_rules`, `counters`, `tickets`, `ticket_scopes`, `approvals`, `work_orders`, `ticket_links`,
`assets`, `controls`, `comments`, `ticket_events`, `sessions`, `login_attempts`, `api_clients`, `inbound_events`,
`connectors`, `audit_log`.

| Kayıt | Taşıdığı | Not |
|---|---|---|
| Talep (`tickets`) | Açan, talep sahibi, adına açılan müşteri, ürün, sahip ekip, öncelik, durum, bekleme nedeni, alanlar | Açıldığı andaki katalog tanımı `type_snapshot` olarak kopyalanır |
| Kapsam sürümü (`ticket_scopes`) | Onaya esas alanların her sürümü ve değişiklik gerekçesi | Esaslı değişiklik onayları sıfırlar; onay kaydı hangi sürümü onayladığını taşır |
| Onay (`approvals`) | Sıra, kişi ya da rol, karar, gerekçe, kapsam sürümü | Talep sahibi kendi talebini onaylayamaz |
| İş emri (`work_orders`) | Ekip, kişi, bağımlılık, beklenen çıktılar, girdiler, deneme sayısı, hedef süre | Biten işin çıktıları bağımlı işin girdisine yazılır |
| İlişki (`ticket_links`) | Başka talebin ortak iş emrine bağlanması | Diğer talebin yazışması görünmez, yalnız sayısı |
| Varlık (`assets`) | Kalıcı kimlik, sahip, ekip, onaylanan ve gözlenen değerler, bitiş, kaynak talep | Onaylanan ile gözlenen farkı = sapma |
| Kontrol (`controls`) | Beklenen koşul, gözlenen değer, kaynak, kanıt, zaman | Zorunlu kontrol eksikken talep doğrulamada kalır |
| Olay ve yorum | Zaman çizgisi; herkese açık / dahili | Talep sahibine yalnız herkese açık olanlar sorgudan döner |
| Denetim (`audit_log`) | Kim, ne, hangi nesne, sonuç, gerekçe, istek kimliği, IP, önceki özet, özet | Hash zinciri; `/audit/verify` doğrular |

## İş akışı motoru (`apps/api/src/domain/engine.ts`)

1. **Açılış:** form alanları tanıma göre doğrulanır (`showIf` koşullu alanlar dahil), yönlendirme kuralları sırayla
   denenir, eşleşme yoksa ürünün varsayılan ekibi. Onay adımları (`manager`, `role`, `service_owner`, koşullu `when`) sıraya
   dizilir.
2. **Onay:** sırayla ilerler; ret ya da bilgi isteği gerekçe ister. Bilgi istenirse talep sahibinin yanıtı onayı
   kaldığı yerden sürdürür.
3. **Yürütme:** plan adımları iş emrine dönüşür; bağımlılığı olmayanlar `ready`, diğerleri bekler. Bir iş bitince
   çıktıları bağımlılarına geçer ve bağımlılıkları tamamlananlar `ready` olur. Paralel adımlar aynı anda açılır.
4. **Doğrulama:** iş emirleri bitince kontroller beklenir. Gözlem (`passed`/`failed`) ekip tarafından ya da bağlayıcıdan
   gelir; muafiyeti yalnız bilgi güvenliği yöneticisi (ya da platform yöneticisi) verir.
5. **Teslim ve yaşam sonu:** tanım varlık üretiyorsa varlık kaydı açılır. Süreli kaynakların bitişinde zamanlayıcı
   (`jobs/scheduler.ts`) bir kez kaldırma işi açar; yenileme yeni bir talep ve yeni bir onaydır.

Her durum değişikliği aynı işlem (transaction) içinde koşullu güncellemeyle yapılır (`... where status = 'pending'`);
eşzamanlı iki karar ikinciyi `409` ile düşürür.

## Entegrasyon

- `POST /api/v1/events`: API anahtarıyla (özeti saklanır, bir kez gösterilir). `(client, event_id)` benzersizdir;
  tekrar gelen olay aynı yanıtı alır. Açık talepte aynı `external_ref` yeni talep açmaz, geçmişe eklenir.
- `GET /api/v1/tickets/:number`: bağlı uygulama yalnız kendi açtığı kaydın izin verilen alanlarını görür.
- Bağlayıcılar (`connectors`): son başarılı okuma, son hata ve **kör nokta** açıkça tutulur. MVP'de vCenter, dizin,
  EDR, SIEM, yedekleme ve firewall bağlayıcıları simülasyondur; gözlemler elle ya da demo verisiyle girilir.
- Çoklu kopya: süreç içi zamanlayıcı tek kopya içindir; yatay ölçekte BullMQ + Redis ile tekil işe taşınır.

## AI servisi (`services/ai`)

| Uç | Ne yapar | Sağlayıcı |
|---|---|---|
| `POST /v1/triage` | Serbest metinden en uygun 3 katalog kalemi ve gerekçe | Kural tabanlı ya da Claude |
| `POST /v1/similar` | Açık talepler arasında benzerler | Her zaman yerel TF-IDF |
| `POST /v1/summarize` | Talep sahibine sade durum özeti (yalnız herkese açık olaylar) | Kural tabanlı ya da Claude |
| `GET /v1/budget` | Günün harcaması ve kalan bütçe | — |

Claude çağrısı: `claude-opus-5-5`, düşük `effort`, JSON şemalı çıktı (sınıflandırmada şema katalog anahtarlarının
listesiyle sınırlı), araç yok, sunucu tarafı yedek model açık. Talep metni veri olarak etiket içinde gönderilir ve
çıktı katalog anahtarlarına süzülür. Her çağrıdan önce en kötü durum maliyeti SQLite defterinde ayrılır, sonra gerçek
kullanımla kapatılır; kurum geneli ve kişi başı günlük sınır aşılırsa kural tabanlı sağlayıcıya dönülür. Fiyatı
bilinmeyen model ile servis başlamaz.

## Web (`apps/web`)

- Sayfalar sunucu bileşenidir; veriyi API'den yükler, etkileşim `"use client"` görünümlerindedir.
- Değişiklikler sunucu eylemleriyle (`app/actions.ts`) yapılır: Next, eylemlerde Origin denetler; çerez
  `SameSite=Strict`; yol parçaları ayrıca doğrulanır.
- `proxy.ts` her isteğe nonce'lu CSP verir (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `frame-ancestors 'none'`);
  `next.config.ts` diğer güvenlik başlıklarını ekler.
- Arayüz kabuğu Ingot Loopo temasıdır (`components/ingot/shell`), Türkçeleştirilmiştir.

## Sayfalar

| Yol | Kim için | İçerik |
|---|---|---|
| `/` | Herkes | Taleplerim, onayımı bekleyenler, ekibimin sıradaki işleri, yaklaşan yükümlülükler |
| `/portal`, `/portal/[key]` | Herkes | AI önerili katalog, koşullu form |
| `/talepler`, `/talepler/[number]` | Herkes (rol görünümüyle) | Kayıtlı görünümler; ayrıntıda onaylar, iş emirleri, kontroller, zaman çizgisi |
| `/kuyruk` | Ekipler | Liste ve Kanban aynı kayıtlarla |
| `/onaylar` | Onaylayanlar | Gerekçe, kapsam, önceki sürüme fark, risk, etkilenen varlık, geçmiş |
| `/varliklar`, `/varliklar/[id]` | Ekipler, yöneticiler | Onaylanan / gözlenen, "neden var?", kontroller, açık işler |
| `/yukumlulukler` | Ekipler, sahipler | Süresi geçen, 7 ve 30 gün içinde dolacaklar; yenile ya da kaldır |
| `/raporlar` | Portföy, denetçi, yönetici | Dört pilot göstergesi ve bekleme noktaları |
| `/denetim` | Denetçi, yönetici | Denetim kaydı ve zincir doğrulama |
| `/yonetim` | Yönetici | Katalog, ürün, yönlendirme, ekip, kullanıcı, API anahtarı, bağlayıcı |
| `/ayarlar` | Herkes | Profil, iki adımlı doğrulama |
