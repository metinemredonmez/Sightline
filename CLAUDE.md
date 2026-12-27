# Sightline: proje talimatları

Kurum geneli talep, onay ve iş emri platformu. Kurulum ve demo akışı [README.md](README.md), ürün kararı
[docs/urun.md](docs/urun.md), mimari [docs/mimari.md](docs/mimari.md), güvenlik eşlemesi ve açık maddeler
[docs/guvenlik.md](docs/guvenlik.md) içindedir.

- Node 22 kullanılır (`.nvmrc`, `package.json` engines); işe başlamadan `node -v` ile doğrula.
- Depo herkese açıktır: gerçek kurum, kişi ve müşteri bilgisi yazılmaz; örnekler kurgusaldır (`ornek.test`).

## GITHUB ÇALIŞMA KURALLARI

- Projenin aslı GitHub'dadır (https://github.com/metinemredonmez/Sightline), lokal klasör geçici kopyadır.
- Yeni çekildiyse README'ye göre kur, eksik `.env` ve sertifikaların adını söyle, değerini sohbete yazdırma.
- İşe `git fetch` ile başla, güncel main'den ayrı branch aç.
- Bitince test ve build, commit, push, PR. Hepsi geçerse main'e merge et. Kalırsa merge etme, kullanıcıya söyle.
- Yarım kalan işi de ayrı branch'e pushla. Oturum sonunda pushlanmamış iş bırakma.
- Yeni PDF ve dokümanları da pushla. Sırları asla commitleme.
- Force push yok. Lokal klasörü sadece kullanıcı siler.
- Kullanıcı "silme kontrolü" derse: GitHub'da olmayan bir şey var mı bak, SİLEBİLİRSİN veya SİLME: sebep yaz.
