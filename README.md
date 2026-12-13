# Sınav Değerlendirme Sistemi (SDS)

Selçuk Üniversitesi bitirme projesi. SDS, bir sınavın optik kâğıtlarının okunmasından Bölüm Başkanlığına giden değerlendirme raporuna kadar bütün süreci tek bir web uygulamasında toplar: cevap anahtarı, çoklu kitapçık, puanlama, soru ve öğrenme çıktısı analizi, sınav kâğıtları, dönem notu ve raporlama.

> Proje bir bitirme çalışmasıdır. Depodaki bütün öğrenci, personel ve sınav verileri uydurmadır; depoda API anahtarı, gerçek şifre veya gerçek kişi bilgisi yoktur. Gerçek akademik kadroyu tanımlayan şifresiz kurulum dosyası yalnızca teslim ZIP’inde (`teslim-kurulumu/`) bulunur. Üniversitenin resmî logosu depoda yoktur.

## Roller

| Rol | Ne yapar | Ne göremez |
| --- | --- | --- |
| **Dekanlık** | Dönemler, bölümler ve başkanları, değerlendirme kuralları ve analiz eşikleri, optik form şablonları, hesaplar, fakülte toplamları, işlem kayıtları. Üstteki “Dekanlık Yönetimi \| Öğretim Elemanı” düğmesiyle yalnızca kendisine atanan derslere geçer | Başka fakülteler, atanmadığı dersler, öğrenci notları, yapay zekâ veri izinleri |
| **Bölüm Başkanlığı** | Bologna dersleri, ders açma ve görevlendirme, gelen raporların incelenmesi, revizyon isteme. Üstteki düğmeyle kendi derslerine geçer | Öğretim elemanı göndermeden sınav ayrıntıları, başka bölümler |
| **Öğretim Elemanı** | Atandığı derslerin sınavları, analizleri, dönem notu ve raporları; yardımcı atama | Atanmadığı dersler |
| **Yardımcı Öğretim Elemanı** | Atandığı derste sınav işlemlerinin tamamı | Raporu gönderme, not kesinleştirme, atanmadığı dersler |
| **Bilgi İşlem** (isteğe bağlı) | Fakülteler, Dekanlık hesapları, hata kayıtları, Sistem Ayarları (yapay zekâ veri izinleri ve istek kayıtları) | Akademik kayıtların tamamı |

Bütün yetkiler sunucuda denetlenir; menüde gizlemek tek başına yeterli sayılmaz.

## Öne çıkan özellikler

- **Cevap anahtarı üç yolla girilir:** soru kitapçığındaki kalın, vurgulu veya yazılı cevaplardan (PDF/Word, yapay zekâ kullanmadan), elle ya da optik anahtar satırından. Öğretim elemanı onaylamadan kullanılmaz.
- **A, B, C, D… kitapçıkları:** hem soru hem şık sırası eşlenir. Eşleme, yüklenen kitapçıktan önerilir; kitapçıklar sistemde de üretilebilir.
- **Önizlemeli optik form şablonu:** sütunlar değiştikçe formun çizimi yenilenir; çakışmalar kaydı engeller.
- **Sorunlu optik kayıtlar tahmin edilmez:** okunamayan numara ve kitapçıkları öğretim elemanı çözer.
- **En yüksek, orta ve en düşük puanlı kâğıtlar** optik form üzerinde yeşil/kırmızı işaretle, puan sağ üstte; sayısını öğretim elemanı seçer, PDF olarak iner.
- **İki düzeyli ağırlıklar:** dönem içi ve dönem sonu payları, grup içi paylar, üst sınırlı ayrı bonus.
- **Rapor akışı:** taslak → “Bölüm Başkanlığına Gönder” → incelendi veya revizyon istendi. Gönderilen sürüm sabittir.
- **Yapay zekâ isteğe bağlıdır** (Google Gemini veya Anthropic). Kapalıyken bütün adımlar elle yapılır. Öğrenci adı ve numarası gönderilmez, hiçbir not değiştirilemez.
- **İşlem kayıtları:** giriş, çıkış ve bütün değişiklikler; süzme, Excel ve CSV.
- **Giriş yapmadan açılan sayfalar:** karşılama sayfası (`/`), dokuz adımlık genel Hızlı Tur (`/hizli-tur`), rol bazlı kullanım kılavuzları (`/kilavuz`). Bu sayfalar yalnızca genel bilgi ve örnek verili ekran görüntüleri içerir.
- **Giriş sonrası rol bazlı hızlı tur** ve ekran görüntülü kullanım kılavuzları (PDF ve Word).

## Teknolojiler ve mimari

| Katman | Teknoloji |
| --- | --- |
| Ön yüz | React 18, TypeScript, Vite 6, Tailwind CSS 4, TanStack Query, React Router 7, Recharts |
| Sunucu | Node.js 22, Express 4, TypeScript, Zod 4, JWT, bcrypt, helmet |
| Veritabanı | MongoDB, Mongoose 9; dosyalar diskte veya GridFS’te |
| Belgeler | pdfjs-dist, mammoth, docx, pdfkit, exceljs, sharp |
| Yapay zekâ | `@google/genai`, `@anthropic-ai/sdk` (yalnızca sunucuda) |

```
Tarayıcı ── /api ──▶ Express (yetki, doğrulama, kayıt) ──▶ MongoDB
   React                     ├─ optik, belge ve görüntü okuma
                             ├─ puanlama ve analiz (tek kaynak)
                             ├─ PDF / Excel / Word raporları
                             └─ yapay zekâ (izin ve kimlik gizleme denetimiyle)
```

## Kurulum

Gereksinimler: **Node.js 22** (en az 20.19) ve **MongoDB** 6 veya üstü.

**MongoDB:** Yerel kurulumda sunucuyu başlatmanız yeterlidir; adres `mongodb://127.0.0.1:27017/<veritabanı>` biçimindedir. MongoDB Atlas’ta `mongodb+srv://<kullanıcı>:<şifre>@<küme>/<veritabanı>` adresini kullanın. Veritabanı ilk yazmada kendiliğinden oluşur; tablo veya şema kurmak gerekmez. Gerçek kurulum için her zaman yeni ve boş bir veritabanı adı seçin.

```bash
git clone <depo-adresi> sds
cd sds/backend
npm ci
cp .env.example .env            # Windows: Copy-Item .env.example .env
```

`backend/.env` içindeki `JWT_SECRET` için rastgele bir değer üretin:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Örnek (uydurma) verilerle deneyin:

```bash
MONGODB_URI=mongodb://127.0.0.1:27017/sds_ornek npm run seed      # PowerShell: $env:MONGODB_URI="..."; npm run seed
npm run build && npm start                                        # http://localhost:5000/api/health
```

Başka bir pencerede ön yüz:

```bash
cd sds/frontend
npm ci
npm run dev                     # http://localhost:5173
```

### Ortam değişkenleri (`backend/.env`)

Örnek dosya: [backend/.env.example](backend/.env.example). Gerçek `.env` dosyası depoya eklenmez.

| Değişken | Gerekli | Açıklama |
| --- | --- | --- |
| `MONGODB_URI` | Evet | MongoDB adresi ve veritabanı adı |
| `JWT_SECRET` | Evet | Oturum imzası; üretimde en az 32 karakterlik rastgele değer |
| `JWT_EXPIRES_IN` | Hayır | Oturum süresi (varsayılan `1d`) |
| `PORT` | Hayır | Sunucu portu (varsayılan 5000). 5060 ve 5061’i kullanmayın: Chrome ve Edge bu portları engeller |
| `NODE_ENV` | Üretimde | `production` |
| `CLIENT_URL` | Geliştirmede | Ön yüzün adresi (CORS); ön yüz API ile aynı adresten sunuluyorsa gerekmez |
| `WEB_DIR` | Üretimde | Derlenmiş ön yüz klasörü (`frontend/dist`); doluysa ön yüz ve API tek adresten çalışır |
| `FILE_STORAGE` | Hayır | `disk` (varsayılan) veya `gridfs` (kalıcı diski olmayan barındırmada dosyalar MongoDB’de) |
| `UPLOAD_DIR` | Hayır | Geçici yükleme klasörü |
| `AI_PROVIDER`, `AI_MODEL` | Yapay zekâ için | `gemini` ve model adı (ör. `gemini-3.5-flash-lite`) |
| `GEMINI_API_KEY` | Yapay zekâ için | Google AI Studio anahtarı; boşsa yapay zekâ kapalı, bütün işlemler elle yapılır |
| `AI_ENABLED`, `AI_TIMEOUT_MS`, `GEMINI_RETRY_ATTEMPTS`, `GEMINI_RETRY_BASE_MS` | Hayır | Yapay zekâyı kapatma, zaman aşımı, geçici hatalarda yeniden deneme |
| `AI_BLOCKED_DATABASES` | Hayır | Verisi hiçbir durumda yapay zekâya gönderilmeyecek veritabanları |
| `AI_FALLBACK_ENABLED` | Hayır | Sağlayıcının başka modele geçmesi; varsayılan kapalı |
| `BOLOGNA_WEB_ENABLED`, `BOLOGNA_SELCUK_PROGRAM_URL` | Hayır | Resmî Bologna sitesinden aktarma ve önerilen program adresi |
| `BOLOGNA_API_URL`, `BOLOGNA_API_TOKEN` | Hayır | Kurumun sağlayacağı resmî Bologna servisi (yoksa boş) |

Ön yüzde yalnızca isteğe bağlı `VITE_API_URL` vardır ([frontend/.env.example](frontend/.env.example)); tarayıcıda göründüğü için gizli bilgi içermez.

### Üretim kipinde tek adresten çalıştırma

```powershell
cd backend; npm ci; npm run build; cd ..\frontend; npm ci; npm run build; cd ..
$env:NODE_ENV = 'production'; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; $env:PORT = '5070'; $env:WEB_DIR = 'frontend/dist'; $env:FILE_STORAGE = 'gridfs'; node backend/dist/server.js
```

Tarayıcıda `http://localhost:5070` açılır. Sunucu başlarken bağlandığı veritabanını yazar (`veritabanı: sds_teslim`).

`npm run seed`, her hesaba ayrı bir rastgele şifre üretir ve bunları depo dışında tutulan `ILK-GIRIS-BILGILERI-<veritabanı>.txt` dosyasına yazar. Şifreler ilk girişte değiştirilir. Seed, kullanıcı bulunan bir veritabanını `--force` olmadan silmez.

### Boş (örnek verisiz) kurulum

```bash
MONGODB_URI=<adres>/sds_canli npm run setup:production -- ../docs/kurulum-ornegi.json
```

Yalnızca fakülte, bölüm, açık dönem, değerlendirme kuralı, optik şablon ve ilk yönetici hesapları oluşur. Komut boş olmayan veritabanında çalışmaz. Örnek dosyayı kopyalayıp kendi bilgilerinizle doldurun.

Kurulum dosyası isteğe bağlı olarak şunları da içerebilir (ayrıntı: [docs/TEKNIK-BELGE.md](docs/TEKNIK-BELGE.md), “İlk kurulum”):

- `ogretimElemanlari`: öğretim elemanı ve yardımcı öğretim elemanı hesapları,
- `bologna`: resmî Bologna aktarımının JSON kopyası; bölüm kataloğu olur,
- `dersler`: açık dönemde açılacak dersler (Bologna koduyla) ve sorumlu öğretim elemanları,
- `yapayZeka`: başlangıçtaki yapay zekâ veri izni (verilmezse kapalı).

### İlk çalıştırma ve geçici şifreler

- Kurulumda ve uygulamada açılan her hesap, yöneticinin “Geçici şifre oluştur” işlemi dahil, aynı kuralla geçici şifre alır: işletim sisteminin kriptografik rastgele kaynağından üretilmiş, hesaba özgü, 14 karakterlik bir şifre. Şifre ad, e-posta veya yıldan türetilmez.
- Şifreler yalnızca `ILK-GIRIS-BILGILERI-<veritabanı>.txt` dosyasına yazılır. Komut çıktısına, sunucu günlüğüne ve işlem kayıtlarına yazılmaz. Dosyaya yalnızca komutu çalıştıran kullanıcı erişebilir (Windows’ta erişim izni, diğer sistemlerde 600 kipi). Git bu dosyayı yok sayar, ZIP’e de konmaz. Dosyayı güvenli bir yere taşıyın.
- İlk girişte “Yeni Şifrenizi Belirleyin” sayfası açılır. Şifre değişmeden başka hiçbir sayfa ve API kullanılamaz. Yeni şifre geçici şifreyle aynı olamaz. Aynı kural yönetici sıfırlamasından sonra da geçerlidir; eski oturumlar kapanır.
- Bilgi dosyası başkasının eline geçtiyse, ilk girişini henüz yapmamış hesapların şifreleri yenilenebilir. Roller, dersler ve diğer kayıtlar değişmez. Önceki dosya “GEÇERSİZ” olarak işaretlenir ve aynı biçimde korunur. İlk girişini yapmış hesaplar reddedilir; onların şifresi “Kullanıcılar” ekranından sıfırlanır:

  ```powershell
  cd backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run passwords:renew -- --cikti C:\guvenli-klasor\ILK-GIRIS-BILGILERI-sds_teslim.txt
  ```

- Yalnızca adı `_test` ile biten otomatik test veritabanlarında, testlerin kullandığı sabit deneme şifreleri vardır. Bu şifreler gerçek bir kurulumda kullanılmaz. Adım adım temiz kurulum: [docs/kurulum/README.md](docs/kurulum/README.md). Teslim ZIP’indeki `teslim-kurulumu/kurulum-teslim.json`, istenen 2026-2027 Güz kurulumunu (dört akademik hesap, Bilgi İşlem sistem hesabı ve üç ders görevlendirmesi) şifresiz olarak tanımlar; gerçek kişi bilgisi içerdiği için bu klasör Git deposunda tutulmaz. Üretim sunucusu için 5060 ve 5061 dışında bir port seçin: Chrome ve Edge bu iki portu engeller. 

Öğrenci, sınav ve not oluşturulmaz; kurulumun yaptığı işlemler işlem kayıtlarında “Sistem (ilk kurulum)” adıyla görünür. Bologna kopyasında olmayan bir ders koduyla kurulum durur; ders bilgisi uydurulmaz.

### Canlı yayın

Canlı adres: _henüz yayımlanmadı; yayımlandığında buraya eklenecek._

Ön yüz ve API tek bir hizmet olarak çalışır; `render.yaml` hazırdır. Adım adım anlatım, ücretsiz planların sınırları ve yayından sonra yapılacak kontroller: [docs/CANLI-YAYIN-REHBERI.md](docs/CANLI-YAYIN-REHBERI.md).

## Yapay zekâ ayarı

1. [Google AI Studio](https://aistudio.google.com/) üzerinden kendi anahtarınızı alın.
2. `backend/.env` dosyasında `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<anahtarınız>` ve `AI_MODEL` değerlerini girin. Anahtarı koda, ekrana veya depoya yazmayın.
3. Bilgi İşlem Yöneticisi hesabıyla “Sistem Ayarları” ekranından yapay zekâ veri iznini açın (Dekanlık bu izni değiştiremez).

`AI_BLOCKED_DATABASES`, adı yazılan veritabanlarının verisini yapay zekâya her durumda kapalı tutar. Ayrıntılar: [docs/GEMINI-ENTEGRASYONU.md](docs/GEMINI-ENTEGRASYONU.md).

## Bologna dersleri

Bölüm Başkanlığı dersleri resmî Bologna sitesinden veya XLSX/CSV/JSON dosyasından alır. Alınan bilgiler önce değişiklik listesi olarak gösterilir; onaylanmadan uygulanmaz, her değişiklik yeni sürüm olur. Kaynakta bulunmayan alan (örneğin ulusal kredi) boş bırakılır. Site yapısı değişirse veya erişim kapalıysa dosyadan alma kullanılır.

Bağlantı yalnızca HTTPS ile kurulur. Sitenin güvenlik sertifikası geçersizse (13 Aralık 2026’da sertifikanın süresi dolmuştu) veriler şifresiz bağlantıyla alınmaz; ekranda bu neden açıkça yazar. Bologna’da öğretim elemanı bilgisi yayımlanmadığı için ders–öğretim elemanı eşleştirmesini Bölüm Başkanlığı yapar.

## Testler

Testler yalnızca adı `_test` ile biten, kendi kurdukları veritabanlarında çalışır; başka bir veritabanına dokunmaz.

```bash
cd backend
npm run typecheck && npm run build
npm run test:professor          # roller, kitapçıklar, ağırlıklar, kâğıtlar, rapor akışı, kayıtlar, boş kurulum
npm run test:phase4             # analiz, raporlar, belge okuma (sahte yapay zekâ sunucusuyla)
npm run test:e2e && npm run test:completion && npm run test:final-qa
npm run test:gemini             # Gemini bağdaştırıcısı (sahte sunucu; gerçek anahtar gerekmez)
npm run test:seed-guard
```

`test:smoke`, `test:exams` ve `test:phase3` çalışan bir sunucu ister (`API_URL`). Tarayıcı testleri: [tests/tarayici](tests/tarayici). Son sonuçlar: [docs/TEST-SONUCLARI-2026-12-14.md](docs/TEST-SONUCLARI-2026-12-14.md) (önceki: [12 Aralık](docs/TEST-SONUCLARI-2026-12-12.md)).

## Belgeler

| Belge | İçerik |
| --- | --- |
| [frontend/public/kilavuzlar](frontend/public/kilavuzlar) | Rol bazlı, ekran görüntülü kullanım kılavuzları (PDF ve Word) |
| [docs/SON-DUZELTME-RAPORU-2026-12-14.md](docs/SON-DUZELTME-RAPORU-2026-12-14.md) | Son düzeltmeler: tespit, düzeltme, son durum |
| [docs/KABUL-MATRISI-2026-12-14.md](docs/KABUL-MATRISI-2026-12-14.md) | Profesörün gereksinimlerine göre kabul matrisi |
| [docs/kurulum/README.md](docs/kurulum/README.md) | Temiz teslim kurulumu adım adım |
| [docs/GEMINI-ENTEGRASYONU.md](docs/GEMINI-ENTEGRASYONU.md) | Gemini yapılandırması, izinler ve güvenlik |
| [docs/PROFESOR-DUZELTME-SON-RAPORU.md](docs/PROFESOR-DUZELTME-SON-RAPORU.md) | Değerlendirmede istenen düzeltmeler ve son durum |
| [docs/PROFESOR-SON-KONTROL-GEREKSINIM-MATRISI.md](docs/PROFESOR-SON-KONTROL-GEREKSINIM-MATRISI.md) | Gereksinim matrisi |
| [docs/TEKNIK-BELGE.md](docs/TEKNIK-BELGE.md) | Formüller, veri modeli, API, güvenlik |
| [docs/CANLI-YAYIN-REHBERI.md](docs/CANLI-YAYIN-REHBERI.md) | Canlı yayın |
| [docs/VIDEO-SENARYOSU.md](docs/VIDEO-SENARYOSU.md) | Tanıtım videosunun metni ve adımları |

`samples/` ve `ornek-dosyalar/` klasörlerinde denemek için uydurma sınav dosyaları vardır.

## Bilinen sınırlar

- Form görüntüsünden okuma yalnızca sistemin köşe işaretli formuyla ve sentetik bozulmalarla ölçüldü. Gerçek telefon fotoğraflarıyla denenmedi.
- Taranmış (metin katmanı olmayan) soru kitapçığı yapay zekâ olmadan okunamaz. PDF’te yalnızca yazı rengiyle işaretlenmiş cevap algılanmaz; kalın yazı, arka plan rengi ve vurgu algılanır.
- Üniversitenin tek oturum açma sistemi ve e-posta gönderimi bağlı değildir. Geçici şifreler kişilere ayrıca iletilir.
- Yapay zekâ denemeleri yalnızca uydurma verilerle yapıldı. Gerçek öğrenci verisiyle kullanmadan önce kurumun KVKK onayı gerekir.
- Resmî Bologna sitesinin HTTPS sertifikası 13 Aralık 2026 itibarıyla geçersiz; site düzelene kadar siteden canlı aktarım çalışmaz, dosyadan aktarma çalışır.
- Sistem tek fakülteyle kullanılmak üzere kuruldu. Birden fazla fakülte eklenirse akademik takvim ortak kalır: bir Dekanlığın dönemi kapatması diğer fakülteyi de etkiler. Yapay zekâ ve analiz ayarını o durumda yalnızca Bilgi İşlem değiştirir.
- Açık uçlu cevaplar sisteme metin olarak girilir; el yazısı okunmaz.

Güvenlik ayrıntıları ve bağımlılık uyarıları: [docs/TEKNIK-BELGE.md](docs/TEKNIK-BELGE.md), [docs/NPM-AUDIT-DEGERLENDIRMESI.md](docs/NPM-AUDIT-DEGERLENDIRMESI.md).
