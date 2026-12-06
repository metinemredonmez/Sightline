# Ürün kararı

Kaynak: `docs/kaynak/Merkezi_Ticket_ve_Is_Emri_Platformu.pdf` ve `docs/kaynak/Guvenlik_ve_BT_Is_Emri_Platformu.pdf`
(3 Aralık 2026).

## Tek cümle

Bir kullanıcı ya da bağlı uygulama talep açar. İlgili ekip işi üstlenir, gerekirse başka ekiplere iş emri çıkarır.
Herkes yetkisi dahilinde aynı kayıt numarasından sonucu izler.

## Generik çekirdek, güvenlik/BT pilot paketi

İki belge aynı motoru iki açıdan anlatıyor. Sightline ikisini birleştirir:

| Katman | İçerik | MVP'de |
|---|---|---|
| Ortak çekirdek | Talep, iş emri, bağımlılık, onay, ekip kuyruğu, liste ve Kanban, yorum (dahili/herkese açık), bildirim, geçmiş, API | Var |
| Yönetim paneli | Ürün, katalog kalemi (form, onay, plan, kontrol, SLA), yönlendirme kuralı, rol, API anahtarı, bağlayıcı | Var |
| Güvenlik/BT paketi | Varlık kartı, onaylanan ile gözlenen farkı, kontrol ve kanıt, yükümlülük takvimi, süre sonu kaldırma işi | Var |
| Diğer aileler | Ürün desteği (hata, özellik), İK (işe giriş/çıkış), satın alma, genel talep | Var (aynı motor) |

Generik olmanın kabul testi (belge 1, s. 3): yeni bir ürün, kendi formu ve farklı bir onay kuralıyla panelden eklenir;
mevcut ürünlerin açık kayıtları kendi tanım sürümleriyle çalışmaya devam eder. MVP'de katalog tanımı sürümlenir ve her
talep açıldığı andaki tanımın kopyasını (`type_snapshot`) taşır.

## Dünya örneklerinden alınanlar

| Referans | Belgelenen davranış | Sightline'daki karşılığı | Nerede |
|---|---|---|---|
| ServiceNow | Katalog talebi için ekiplere atanan görevler; Vulnerability Response düzeltme işleri | Tek talepten sıralı ve paralel iş emirleri (`plan[].after`); risk kabulü kalemi | `apps/api/src/domain/engine.ts` (activateExecution), katalog `server-vm`, `risk-exception` |
| Jira Service Management | Değişiklik takvimi, etkilenen servisler, Assets bağlantısı | Varlık kartında ilk talep, açık işler ve ilgili talepler; çakışma takvimi yol haritasında | `/varliklar/[id]` |
| Jira | İş türüne göre iş akışı | Her katalog kaleminin kendi alanları, onayları ve planı | Yönetim → Katalog |
| HPE Morpheus | Politika kapsamında kurulum onayı, self-servis katalog | Hazır sunucu formu; ortama göre koşullu alanlar (test ortamında bitiş tarihi) | Portal, `showIf` |
| Freshservice | Önceki alt işten sonrakine veri aktarımı | İş emri çıktıları (hostname, IP, VM kimliği) bağımlı işin girdisi olur | `unblockDependents` |
| Tufin SecureChange | Kuralın yeniden onaylanması ve kaldırılması | Firewall kuralının sahibi, gerekçesi, bitişi; süre sonunda kaldırma işi kendiliğinden açılır | Yükümlülükler, zamanlayıcı |
| Microsoft Entra ID Governance | Aşamalı onay, süreli erişim, gözden geçirme | Süreli VPN; yenileme yeni bir karar olarak yeniden onaya gider | `vpn-access`, Yenile eylemi |
| TheHive | Alarmdan vakaya bağlamın taşınması | Bağlı uygulama olayı talebe dönüşür; aynı dış kayıttan gelen olay geçmişe eklenir | `POST /api/v1/events` |
| GLPI | Değişikliği varlık, proje ve kayıtlarla ilişkilendirme | Varlık kartından ilk talep, kontroller, ilgili talepler ve açık işler | `/varliklar/[id]` |
| Linear | Müşteri isteklerinin ortak geliştirme işine bağlanması | Çoğaltmadan ilişkilendirme: ikinci müşterinin talebi aynı iş emrine bağlanır, yazışmalar ayrı kalır | `link_work` eylemi |
| Zammad | Tetikleyici ve zamanlanmış otomasyon | Yönlendirme kuralları ve süre sonu taraması | Yönetim → Yönlendirme, `jobs/scheduler.ts` |

Karar (belge 2): günlük çalışma yüzeyi için Jira Service Management, iş emri yapısı için ServiceNow, sunucu kurulum
deneyimi için HPE Morpheus en yakın referanslar.

## İlk günden fark yaratan detaylar

- **Sıradaki adım:** her satırda "Ağ güvenliği, kural kapsamını inceliyor, 2 sa 14 dk" gibi; talep sahibi iç yazışmayı görmeden ilerlemeyi anlar.
- **Bekleme nedeni:** "İşlemde" yerine neyin beklendiği.
- **Onaylanan ile gözlenen farkı:** 4 vCPU onaylanıp 8 açıldıysa ya da geçici kuralın süresi geçtiyse sapma raporda ve varlık kartında görünür.
- **Kapsam değişikliği:** esaslı değişiklik onayları yeniler; önceki ve yeni değer birlikte saklanır, onaylayan farkı görür.
- **Yükümlülük takvimi:** süresi dolacak VPN, kural, test VM'i, istisna ve sertifikalar; sahibi ayrılmış olanlar işaretlenir.
- **Kayıtlı görünümler:** bana atanan, bilgi beklenen, iki gündür sahipsiz.

## MVP kataloğu

| Aile | Kalem | Ne kanıtlıyor |
|---|---|---|
| Sunucu ve platform | Sunucu kurulumu | Yönetici + CM onayı, koşullu ağ güvenliği onayı, ekip bağımlılığı, çıktı aktarımı, EDR/SIEM/yedek kontrolü, varlık kaydı |
| Kimlik ve erişim | Süreli VPN erişimi | Süre sonu, yenileme kararı, kaldırma işi |
| Ağ ve firewall | Firewall kuralı | Kapsam onayı, kural ömrü |
| Zafiyet ve istisna | Risk kabulü | Yetkili kişi, telafi edici önlem, bitiş |
| Sertifika ve sırlar | TLS sertifika yenileme | Hedef serviste gözlem |
| Ürün desteği | Hata bildirimi, özellik isteği | Müşteri adına talep, ortak düzeltmeye bağlama |
| İşe giriş ve çıkış | Yeni çalışan, işten çıkış | Ekipler arası paralel işler |
| Satın alma | Satın alma talebi | Tutar eşiğine bağlı bütçe sahibi onayı |
| Genel | Genel talep | Kurala uymayan talep inceleme kuyruğuna |

## Pilot göstergeleri (Raporlar sayfası)

1. **Teslim süresi:** medyan ve p90; onay, teknik iş ve doğrulamada geçen süre ayrı.
2. **Kanıtla tamamlanan teslim:** bütün zorunlu kontrolleri gözlemle geçen teslimler; muafiyetliler ayrı.
3. **Zamanında kaldırılan geçici erişim:** süresi dolan haklardan bitişe kadar kaldırılanlar; hâlâ açık olanlar ayrı.
4. **İlk seferde doğru ekip:** yanlış yönlendirme nedeniyle aktarılmayan talepler; planlı aktarımlar hata sayılmaz.

## Yol haritası

| Sürüm | Kapsam | Geçiş koşulu |
|---|---|---|
| 1 · Sunucu pilotu (bu MVP) | Katalog, onaylar, kuyruklar, bağımlı işler, kanıtlı teslim, denetim | Aynı talep iki kez işlense de tek iş oluşur; eksik kontrol nedeniyle talep bekler ve kimde beklediği görünür |
| 2 · Güvenlik paketi ve ekip ayarları | Gerçek vCenter, LDAP/AD rol eşleme, EDR/SIEM/yedek okuma, e-posta kanalı, giden webhook, SLA takvimi, dosya eki | Süresi dolan hak için kaldırma doğrulanır; reddedilen ek kapsam uygulanmaz |
| 3 · Kurumsal genişleme | Bulgu ve kontrol ürünleri bağlantısı, değişiklik takvimi ve çakışma uyarısı, kısıtlı SOC vakası, portföy raporları | Bulgu doğru ekibe bir kez düşer; teknik sonuç ile insan kararı ayırt edilir |
