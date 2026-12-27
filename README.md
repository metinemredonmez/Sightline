# Sightline

Kurum geneli talep, onay ve iş emri platformu. Bir kişi ya da bağlı bir uygulama talep açar; platform işi doğru
ekiplere dağıtır; herkes yetkisi dahilinde aynı kayıt numarasından sonucu izler.

> Aynı kayıt, her rolün kendi bakışı: talep sahibi sıradaki adımı, ekip üstleneceği işi, onaylayan tam olarak neye
> onay verdiğini, denetçi kararı ve dayanağını görür.

Çekirdek generiktir (İK, satın alma, ürün desteği, genel talep aynı motorda çalışır). İlk pilot paketi güvenlik ve BT
işleridir: sunucu kurulumu, süreli VPN erişimi, firewall kuralı, risk kabulü, sertifika yenileme.

**Durum:** MVP. Demo verisi ve kurgusal bir kurumla (`ornek.test`) gelir. Dış sistem bağlayıcıları simülasyondur.

## Hızlı başlangıç

Gerekenler: Node.js 22 (`.nvmrc`), pnpm 9 (`corepack enable`), Python 3.12+ ve [uv](https://docs.astral.sh/uv/).

```bash
gh repo clone metinemredonmez/Sightline sightline
```

```bash
cd sightline
```

```bash
nvm install
```

```bash
pnpm install
```

```bash
uv sync --project services/ai
```

```bash
pnpm dev
```

Üç süreç birlikte açılır:

| Süreç | Adres | Not |
|---|---|---|
| Web (`apps/web`) | http://127.0.0.1:3000 | Giriş sayfasında demo kişileri tek tıkla seçilir |
| API (`apps/api`) | http://127.0.0.1:4000 | İlk açılışta gömülü PGlite'a şema ve demo verisi kurulur (`.data/`) |
| AI servisi (`services/ai`) | http://127.0.0.1:8000 | Varsayılan: kural tabanlı sağlayıcı, hiçbir veri dışarı çıkmaz |

`.env` dosyası gerekmez; her paketin `.env.example` dosyası değişkenleri açıklar. Yerel veritabanı (`.data/`) depoya
girmez, ilk açılışta demo verisiyle yeniden kurulur. Demo verisini sıfırlamak için
`pnpm --filter @sightline/api seed:reset`.

### Demo akışı (yaklaşık 5 dakika)

1. **Deniz Arslan** (talep sahibi) → Portal → "Test ortamı için Linux sunucu lazım" yazın; öneriden *Sunucu kurulumu* formunu açıp gönderin.
2. **Mert Kaya** (yönetici) → Onaylar → kapsamı, gerekçeyi ve riski görüp onaylayın. Ardından **Selin Yıldız** (CM) onaylar.
3. **Ece Demir** (ağ) → Kuyruk → *IP ve DNS kaydı* işini hostname ve IP ile tamamlayın. **Burak Şahin** (platform) VM işinde bu değerleri girdi olarak görür.
4. **Can Öztürk** (güvenlik) EDR ve SIEM, **Gizem Koç** (yedekleme) ilk yedek kontrolünü gözlemle kapatır; zorunlu kontrol eksikken talep doğrulamada bekler.
5. **Ozan Yurt** (BT direktörü) → Raporlar: dört pilot göstergesi. **Leyla Aksoy** (denetçi) → Denetim kaydı → *Zinciri doğrula*.
6. **Kerem Tan** (platform yöneticisi) → Yönetim: yeni katalog kalemi, yönlendirme kuralı, API anahtarı.

### Bağlı uygulama olayı

Yönetim → API anahtarları'ndan anahtar oluşturun, sonra:

```bash
curl -s http://127.0.0.1:4000/api/v1/events -H "authorization: Bearer $SIGHTLINE_KEY" -H 'content-type: application/json' -d '{"event_id":"evt-1","external_ref":"MON-77","type":"general","title":"Disk doluluğu yüzde 95"}'
```

Aynı `event_id` tekrar gelirse aynı sonuç döner (`duplicate: true`); aynı `external_ref` ile gelen yeni olay mevcut
talebin geçmişine eklenir.

### Claude ile AI (isteğe bağlı)

Varsayılan sağlayıcı kural tabanlıdır (Türkçe kök + TF-IDF). Talep sınıflandırma ve durum özetinde Claude kullanmak için
kimlik bilgisini kendiniz verin:

```bash
ant auth login   # ya da ANTHROPIC_API_KEY ayarlayın
```

`ant auth login` ile girdiyseniz `services/ai/.env` içinde `AI_PROVIDER=claude` yazın; `ANTHROPIC_API_KEY` ortamda
tanımlıysa `auto` bunu kendisi seçer. Model `claude-opus-5-5`; sunucu tarafı yedek model (server-side fallback)
açıktır. Günlük bütçe (`AI_DAILY_BUDGET_USD`, kişi başı `AI_SUBJECT_DAILY_BUDGET_USD`) aşılınca ya da Claude'a
ulaşılamazsa servis kural tabanlı sağlayıcıya döner. Benzer kayıt araması her zaman yereldir.

## Yığın

| Katman | Dil ve teknoloji | Neden |
|---|---|---|
| Çekirdek API (`apps/api`) | TypeScript, Node.js 22, Fastify 5, Zod 4, PostgreSQL (geliştirmede gömülü PGlite) | İş akışı motoru, yetki ve denetim tek yerde; şema doğrulaması sınırda |
| Web (`apps/web`) | TypeScript, Next.js 16, React 19, Ingot Loopo kabuğu | BFF: oturum httpOnly çerezde, tarayıcı API'ye doğrudan gitmez |
| AI servisi (`services/ai`) | Python 3.12, FastAPI, Anthropic SDK | Dil işleme ve model çağrıları ayrı süreçte; veritabanına erişimi yok |

Ayrıntı: [docs/mimari.md](docs/mimari.md).

## Testler

```bash
pnpm test
```

```bash
pnpm typecheck && pnpm build
```

API testleri P0 güvenlik ve iş kurallarını uçtan uca dener (görev ayrılığı, kurum izolasyonu, dahili not, iş emri
bağımlılığı, idempotent olay alımı, denetim zinciri, üretim yapılandırması) ve her demo kişisiyle bütün okuma
uçlarını gezer. Ayrıntı: [docs/guvenlik.md](docs/guvenlik.md).

## Belgeler

- [docs/urun.md](docs/urun.md): ürün kararı, dünya örneklerinden alınanlar, katalog, pilot göstergeleri, yol haritası
- [docs/mimari.md](docs/mimari.md): bileşenler, kayıt modeli, iş akışı motoru, entegrasyon, AI servisi
- [docs/guvenlik.md](docs/guvenlik.md): red-team P0 kontrollerinin eşlemesi ve açık kalanlar
- `docs/kaynak/`: ürün araştırma belgeleri (PDF)

## Üretime almadan önce

Demo modu, gömülü veritabanı ve geliştirme sırları üretimde açılamaz; API ve AI servisi böyle bir yapılandırmayla
başlamayı reddeder. Açık kalan işler [docs/guvenlik.md](docs/guvenlik.md) sonunda listelidir.
