# Güvenlik temeli

Kaynak: kullanıcının red-team kataloğu (OWASP ASVS 5.0.0 eşlemeli). Bu belge P0 kontrollerinin Sightline'daki
karşılığını ve durumunu verir.

**Kapsam:** Sightline 0.1.0 (MVP), yerel geliştirme ortamı (PGlite), 6 Aralık 2026. Sızma testi yapılmadı; "Geçti"
yalnız otomatik testle kanıtlanan maddeler içindir (`apps/api/test/`, `services/ai/tests/`).

Durum dili: **Geçti** (test kanıtı var) · **Doğrulanacak** (uygulandı, otomatik kanıtı yok ya da üretimde doğrulanmalı)
· **Kaldı** (uygulanması gereken P0 eksik) · **Uygulanmaz** (MVP'de bu yüzey yok).

## Kimlik doğrulama ve oturum

| Kontrol | Uygulama | Durum |
|---|---|---|
| AUT-01 Yönetici için MFA | Üretimde `REQUIRE_ADMIN_MFA` kapatılamaz; yönetim uçları MFA'sız yöneticiyi reddeder; TOTP (RFC 6238), kod adımı tekrar kullanılamaz | Geçti (MFA akışı ve tekrar oynatma testi). Üretim zorlaması Doğrulanacak |
| AUT-02 Deneme sınırı | Hesap (5) ve IP (30) sayaçları veritabanında, 15 dk pencere, geçici kilit; MFA kodu için ayrı sayaç; yanıt hesabın varlığını açık etmez | Geçti |
| AUT-03 Reset ve davet token'ları | Parola sıfırlama ve davet akışı yok | Uygulanmaz |
| AUT-04 MFA kaldırma ve kurtarma | MFA kaldırma ucu yok; kurtarma kodu üretici var ama akışa bağlı değil | Kaldı (kurumsal kurulumda yönetici destekli kurtarma gerekli) |
| AUT-05 CAPTCHA | Yok | Uygulanmaz |
| SES-01 Tek taşıma biçimi | Tarayıcıda yalnız httpOnly, `SameSite=Strict`, üretimde `Secure` çerez; API yalnız `Authorization: Bearer` kabul eder, çerez okumaz; belirteç veritabanında SHA-256 özetiyle | Doğrulanacak |
| SES-02 Yenileme | Girişte, MFA doğrulamasında ve MFA açılışında yeni oturum; eski/yarım oturum iptal | Geçti |
| SES-04 İptal | Çıkış oturumu iptal eder; rol değişimi kullanıcının bütün oturumlarını düşürür; ayrılan kullanıcı (`active=false`) her istekte reddedilir | Doğrulanacak |
| SES-05 Refresh ailesi | Refresh token yok (12 saatlik opak oturum) | Uygulanmaz |
| PWD-01, PWD-03 Parola politikası | MVP'de parola belirleme/değiştirme akışı yok; demo parolası tohumda | Kaldı (üretimde SSO ya da NIST 800-63B-4 uyumlu parola akışı) |
| PWD-04 Hash maliyeti | scrypt N=2^15, r=8, p=1, kayıt başına tuz | Doğrulanacak |
| PRS-01 Kimlik normalizasyonu | E-posta küçük harfe indirilir (giriş, demo, olay API'si) | Doğrulanacak |

## Yetkilendirme ve iş mantığı

| Kontrol | Uygulama | Durum |
|---|---|---|
| AZ-01 İzin + kapsam + nesne + durum | Her uç sunucuda oturumdan yüklenen aktörle karar verir (`canView`, `assertTeam`, rol); durum geçişleri koşullu güncelleme | Geçti (görev ayrılığı, ekip sınırı, dahili not testleri) |
| AZ-02 Veri katmanında ikinci bariyer | Her sorgu `org_id` ile süzülür; PostgreSQL satır düzeyi güvenlik (RLS) yok | Kaldı (üretim öncesi RLS ya da kurum başına şema) |
| AZ-03 Liste, arama, rapor | Liste, kuyruk, rapor, benzer kayıt ve denetim doğrulaması aynı görünürlük kuralını kullanır; başka kurumun kaydı 404 | Geçti (kurum izolasyonu testi) |
| AZ-04 İç içe kimlikler | Onay, iş emri, kontrol, varlık kimlikleri her zaman kurumla birlikte sorgulanır | Geçti (başka kurumun onay kimliğiyle karar 404) |
| AZ-05 Yönetici sınırı | Yönetici kendi yönetici rolünü kaldıramaz; rol değişimi denetime yazılır ve oturumları düşürür | Doğrulanacak |
| BUS-01 Durum makinesi, görev ayrılığı | Talep sahibi rolü olsa bile kendi talebini onaylayamaz; kapsam değişince eski onay geçersiz (409); reddedilen deneme denetime yazılır | Geçti |
| BUS-02 Atomik karar | Kararlar işlem içinde `where status = …` ile; olay alımı `(client, event_id)` benzersiz; TOTP adımı koşullu yazılır | Geçti (eşzamanlı olay ve eşzamanlı MFA kodu testleri) |
| BUS-04 Toplu işlem | Toplu işlem ucu yok | Uygulanmaz |
| BUS-05 Worker'da güncel yetki, tekil etki | Zamanlayıcı her turda sistem aktörünü yeniden yükler; süre sonu işi varlık başına bir kez açılır; tek kopya için | Doğrulanacak (çoklu kopyada kuyruk + kilit gerekir) |
| API-01 Uç envanteri | `apps/api/src/routes.ts`, `auth.ts`; [mimari.md](mimari.md) | Doğrulanacak |
| API-02 Alan düzeyinde izin | Talep sahibi görünümünde dahili olay/yorum ve dış referans yok; bağlı uygulama yalnız kendi kaydının izinli alanlarını görür | Geçti (dahili not testi) |
| API-04 WebSocket | Yok | Uygulanmaz |

## Girdi, çıktı ve tarayıcı

| Kontrol | Uygulama | Durum |
|---|---|---|
| INP-01 Şema sözleşmesi | Bütün gövde ve sorgu parametreleri Zod ile; katalog tanımı (`parseSpec`) yazılmadan doğrulanır; AI servisinde `extra=forbid` | Doğrulanacak |
| INP-02 SQL sınırı | Yalnız parametreli sorgu; dinamik SQL parçaları sabit metinden | Doğrulanacak |
| INP-03, WEB-01 Çıktı ve XSS | React kaçışlaması; tek `dangerouslySetInnerHTML` sabit SVG ikonlarında; nonce'lu CSP, `strict-dynamic`, `frame-ancestors 'none'` | Doğrulanacak (`style-src 'unsafe-inline'` arayüz kiti nedeniyle açık) |
| INP-04 Ayrıştırıcı | Yalnız JSON; gövde sınırı 512 KB (API ve AI) | Doğrulanacak |
| WEB-03 CSRF | Değişiklikler yalnız Next sunucu eylemleriyle (Origin denetimi) ve `SameSite=Strict` çerez; API çerez kabul etmez | Doğrulanacak |
| FIL-01, FIL-02, FIL-04 Dosya | MVP'de dosya eki yok | Uygulanmaz (sürüm 2'de karantina ile) |
| DAT-02 Export | Dışa aktarma yok | Uygulanmaz |

## Sırlar, ağ, işletim

| Kontrol | Uygulama | Durum |
|---|---|---|
| KEY-01 Güvensiz ayarla başlamama | API: üretimde demo modu, gömülü veritabanı, kısa ya da geliştirme sırları ve kapalı yönetici MFA'sı reddedilir. AI servisi: geliştirme belirteci ya da 32 karakterden kısa belirteç, fiyatı bilinmeyen model reddedilir | Geçti |
| KEY-02 Sır dağıtımı | Sırlar ortam değişkeninde; `.env` depoda yok; API anahtarı bir kez gösterilir, özeti saklanır | Doğrulanacak |
| KEY-03 Rotasyon | API anahtarı iptal edilince hemen reddedilir; iç belirteçlerin rotasyonu elle (iki serviste aynı anda) | Geçti (anahtar iptali). İç belirteç rotasyonu Doğrulanacak |
| NET-01 TLS | Uygulama TLS sonlandırmaz; önündeki ters vekilde yapılmalı; üretimde HSTS gönderilir | Doğrulanacak |
| NET-02, NET-04 Origin ve servis erişimi | API ve AI servisi varsayılan olarak `127.0.0.1`'e bağlanır; AI servisi Bearer belirteç ister | Doğrulanacak |
| NET-03 Forwarded başlıkları | API istemci IP'sine yalnız iç belirteçle gelen `x-client-ip`'de güvenir; web yalnız `TRUST_PROXY=true` iken X-Forwarded-For'un son halkasını alır | Doğrulanacak |
| OPS-01 Üretim profili | Bkz. KEY-01; `poweredByHeader` kapalı, hata yanıtında iç ayrıntı yok | Doğrulanacak |
| OPS-02, OPS-03 Host ve container | Dağıtım tanımı henüz yok | Kaldı (dağıtımla birlikte) |
| OPS-04 Build bütünlüğü | Sürümler sabit, `pnpm-lock.yaml` ve `uv.lock` depoda | Doğrulanacak (CI kapısı yok) |
| DAT-04 Veri deposu ayrıcalıkları | Uygulama tek veritabanı kullanıcısıyla çalışır | Kaldı (üretimde göç ve çalışma kullanıcıları ayrı) |
| RES-01 Kota | Giriş sınırları, gövde sınırı, liste üst sınırları, AI günlük bütçesi | Kaldı (genel API hız sınırı yok) |

## Günlükleme, hata, dış entegrasyon, AI

| Kontrol | Uygulama | Durum |
|---|---|---|
| LOG-01 Güvenlik olayı | Giriş, MFA, rol, anahtar, onay (reddedilenler dahil), iş emri ve kontrol olayları; aktör, sonuç, gerekçe, istek kimliği, IP; hash zinciri ve doğrulama | Geçti (reddedilen onay kaydı ve zincir kırılma testleri) |
| LOG-02 Sızıntı önleme | Fastify günlüğünde `authorization`, `cookie`, `x-internal-token` maskeli; parola ve belirteç denetime yazılmaz | Doğrulanacak |
| EXC-01 Fail-closed | Hata işleyici iç ayrıntıyı gizler; doğrulama hatası 400; yetki belirsizse ret | Geçti (her kişiyle bütün okuma uçları 500 dönmüyor) |
| EXT-01, EXT-02 URL politikası | Kullanıcının verdiği URL'ye istek yok; AI servis adresi yalnız yapılandırmadan | Uygulanmaz |
| EXT-04 Webhook | Gelen olaylar API anahtarı + olay kimliğiyle; giden webhook yok | Doğrulanacak (imzalı webhook sürüm 2'de) |
| EXT-05 Servis hesapları | Bağlayıcılar simülasyon | Uygulanmaz (gerçek bağlayıcılarla birlikte) |
| AI-01 Dolaylı prompt injection | Modelin aracı yok; talep metni veri etiketi içinde; çıktı JSON şemasıyla ve katalog anahtarlarına süzülür | Geçti (enjeksiyon testi) |
| AI-02 Kiracı izolasyonu | Benzer kayıt adayları kullanıcının görebildiği açık taleplerden; özet yalnız herkese açık olaylardan | Doğrulanacak |
| AI-03 Maliyet bütçesi | Çağrı öncesi en kötü durum rezervasyonu, kurum ve kişi başı günlük sınır, aşımda kural tabanlıya dönüş | Geçti |

## Testlerin bulduğu ve düzeltilen hatalar

- Reddedilen onay denemesinin denetim kaydı işlemle birlikte geri alınıyordu; artık işlem dışında yazılıyor (LOG-01).
- İşlem dışından yazılan denetim kaydında kilit tek ifadeyle sınırlıydı; Postgres havuzunda zincir çatallanabilirdi. Artık kendi işleminde.
- Zincir doğrulaması kimliği metin olarak sıraladığı için sağlam zinciri kırık gösteriyordu; sayısal sıralamaya alındı. Doğrulama yanıtı artık yalnız kendi kurumunun kayıt sayısını ve kimliğini verir.
- Ekip üyeleri ve geniş okuyucular için varlık listesi/kartı ve "tüm kuyruk" görünümü 500 dönüyordu (kullanılmayan SQL parametresi).
- `loadConfig` üretim varsayılanlarını verilen ortamdan değil süreç ortamından alıyordu.
- Aynı TOTP kodu eşzamanlı iki istekte ikisini de geçirebilirdi.

## Üretim öncesi açık işler (öncelik sırasıyla)

1. AZ-02: PostgreSQL RLS (ya da kurum başına şema) ile ikinci bariyer.
2. Kurumsal giriş: SSO (OIDC/SAML; TOK-03/TOK-04 ile birlikte) ya da NIST uyumlu parola akışı (PWD-01/03), MFA kurtarma (AUT-04).
3. RES-01: oturum ve API anahtarı başına hız sınırı.
4. OPS-02/03, DAT-04: dağıtım tanımı, ayrı veritabanı kullanıcıları, TLS'li ters vekil (NET-01).
5. BUS-05: çoklu kopyada zamanlayıcıyı kuyruğa taşıma.
6. Dosya eki eklenince FIL-01/02/04; giden webhook eklenince EXT-04 imzası.
