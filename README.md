# Sınav Değerlendirme Sistemi (SDS)

SDS, bir sınavın optik kâğıtlarının okunmasından Bölüm Başkanlığına giden değerlendirme raporuna kadar bütün süreci tek bir web uygulamasında toplar: ders açma ve görevlendirme, Bologna dersleri, cevap anahtarı, çoklu kitapçık, puanlama, soru ve öğrenme çıktısı analizi, dönem notu, raporlar ve işlem kayıtları. Selçuk Üniversitesi için hazırlanmış bir bitirme projesidir.

> Depodaki bütün öğrenci, personel ve sınav verileri uydurmadır. Depoda API anahtarı, gerçek şifre, gerçek `.env` dosyası veya gerçek kişi bilgisi yoktur.

## Özellikler

- **Roller ve yetkiler:** Dekanlık, Bölüm Başkanlığı, Öğretim Elemanı, Yardımcı Öğretim Elemanı ve isteğe bağlı Bilgi İşlem. Bütün yetkiler sunucuda denetlenir.
- **Ders açma ve görevlendirme:** Bölüm Başkanlığı dersi açar ve sorumluları atar. Dekanlık ve Bölüm Başkanlığı, kendilerine atanan derslere üstteki “Öğretim Elemanı” düğmesiyle geçer.
- **Bologna:** dersler resmî Bologna sitesinden (yalnızca HTTPS) veya XLSX/CSV/JSON dosyasından alınır. Değişiklikler onaylanmadan uygulanmaz.
- **Sınav ve cevap anahtarı:** PDF/Word kitapçıktaki işaretli cevaplardan, elle veya optik anahtar satırından. A, B, C, D… kitapçıklarında soru ve şık sırası eşlenir.
- **Optik okuma:** optik okuyucu çıktısı (TXT) ve köşe işaretli A4 form görüntüsü (görüntü işleme; yapay zekâ değildir). Sorunlu kayıtlar tahmin edilmez, öğretim elemanı çözer.
- **Optik form şablonları:** Dekanlık şablonları sürümlü yönetir; hazır **Teknoloji Fakültesi Optik Formu** (öğrenci no, ad soyad, kitapçık A–D, sınav kodu, en çok 100 soru) okuyucu dosyası sütunlarını ve yazdırılabilir, taranabilir A4 formu birlikte tanımlar.
- **Analiz ve not:** soru ve öğrenme çıktısı analizi; yüksek, orta ve düşük puanlı kâğıtlar; iki düzeyli ağırlıklar ve sınırlı bonus.
- **Rapor akışı:** taslak → Bölüm Başkanlığına gönderme → incelendi veya revizyon. PDF, Excel ve Word çıktıları.
- **Yapay zekâ (Google Gemini, isteğe bağlı):** kitapçıktan cevap anahtarı denetimi, öğrenme çıktısı eşleştirme önerisi, açık uçlu cevap puan önerisi, genel değerlendirme taslağı ve istatistiğe dayalı iyileştirme önerileri. Her sınav sayfasındaki “Yapay Zekâ Desteği” paneli bu işlerin yerini ve durumunu gösterir; kapalıyken nedeni ve izni kimin verebileceği yazar. Öğretim elemanı onaylamadan hiçbir şey uygulanmaz, hiçbir not değişmez.
- **İşlem kayıtları:** giriş, çıkış ve bütün değişiklikler; süzme, Excel ve CSV.
- **Yardım:** rol bazlı hızlı tur ve uygulama içinden inen PDF/Word kullanım kılavuzları (`frontend/public/kilavuzlar`).

## Roller

| Rol | Ne yapar | Ne göremez |
| --- | --- | --- |
| **Dekanlık** | Dönemler, bölümler ve başkanları, değerlendirme kuralları, optik form şablonları, hesaplar, fakülte toplamları, işlem kayıtları; kendisine atanan dersler | Başka fakülteler, atanmadığı dersler, yapay zekâ veri izinleri |
| **Bölüm Başkanlığı** | Bologna dersleri, ders açma ve görevlendirme, gelen raporlar, revizyon isteme; kendi dersleri | Gönderilmemiş raporlar, başka bölümler |
| **Öğretim Elemanı** | Atandığı derslerin sınavları, analizleri, dönem notu ve raporları; yardımcı atama | Atanmadığı dersler |
| **Yardımcı Öğretim Elemanı** | Atandığı derste sınav işlemleri | Rapor gönderme, not kesinleştirme, atanmadığı dersler |
| **Bilgi İşlem** | Fakülteler, Dekanlık hesapları, hata kayıtları, Sistem Ayarları (yapay zekâ izinleri) | Akademik kayıtlar |

## Teknolojiler

| Katman | Teknoloji |
| --- | --- |
| Ön yüz | React 18, TypeScript, Vite 6, Tailwind CSS 4, TanStack Query, React Router 7, Recharts |
| Sunucu | Node.js 22, Express 4, TypeScript, Zod 4, JWT, bcrypt, helmet |
| Veritabanı | MongoDB, Mongoose 9; yüklenen dosyalar diskte veya GridFS’te |
| Belgeler | pdfjs-dist, mammoth, docx, pdfkit, exceljs, sharp |
| Yapay zekâ | `@google/genai` (yalnızca sunucuda; Anthropic de desteklenir) |

## Kurulum

Gereksinimler: **Node.js 22** (en az 20.19) ve **MongoDB 6** veya üstü. Yerel MongoDB adresi `mongodb://127.0.0.1:27017/<veritabanı>` biçimindedir (Atlas: `mongodb+srv://…/<veritabanı>`). Veritabanı ilk yazmada kendiliğinden oluşur.

```powershell
cd backend
npm ci
Copy-Item .env.example .env       # sonra .env içinde en az MONGODB_URI ve JWT_SECRET değerlerini girin
cd ..\frontend
npm ci
```

`JWT_SECRET` için rastgele bir değer:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

### Ortam değişkenleri (`backend/.env`)

| Değişken | Gerekli | Açıklama |
| --- | --- | --- |
| `MONGODB_URI` | Evet | MongoDB adresi ve veritabanı adı |
| `JWT_SECRET` | Evet | Oturum imzası; üretimde en az 32 karakter rastgele |
| `JWT_EXPIRES_IN` | Hayır | Oturum süresi (varsayılan `1d`) |
| `PORT` | Hayır | Sunucu portu (varsayılan 5000). **5060 ve 5061’i kullanmayın:** Chrome ve Edge bu portları engeller |
| `NODE_ENV` | Üretimde | `production` |
| `CLIENT_URL` | Geliştirmede | Ön yüzün adresi (CORS); ön yüz API ile aynı adresten sunuluyorsa gerekmez |
| `WEB_DIR` | Üretimde | Derlenmiş ön yüz klasörü (`frontend/dist`); doluysa ön yüz ve API tek adresten çalışır |
| `FILE_STORAGE` | Hayır | `disk` (varsayılan) veya `gridfs` |
| `UPLOAD_DIR` | Hayır | Geçici yükleme klasörü |
| `AI_PROVIDER`, `AI_MODEL` | Yapay zekâ için | `gemini` ve model adı (ör. `gemini-3.5-flash-lite`) |
| `GEMINI_API_KEY` | Yapay zekâ için | Google AI Studio anahtarı; boşsa yapay zekâ kapalıdır |
| `AI_ENABLED`, `AI_TIMEOUT_MS`, `GEMINI_RETRY_ATTEMPTS`, `GEMINI_RETRY_BASE_MS` | Hayır | Yapay zekâyı kapatma, zaman aşımı, geçici hatalarda yeniden deneme |
| `AI_BLOCKED_DATABASES` | Hayır | Verisi hiçbir durumda yapay zekâya gönderilmeyecek veritabanları |
| `AI_FALLBACK_ENABLED` | Hayır | Sağlayıcının başka modele geçmesi (varsayılan kapalı) |
| `BOLOGNA_WEB_ENABLED`, `BOLOGNA_SELCUK_PROGRAM_URL` | Hayır | Resmî Bologna sitesinden aktarma ve önerilen program adresi |
| `BOLOGNA_API_URL`, `BOLOGNA_API_TOKEN` | Hayır | Kurumun sağlayacağı resmî Bologna servisi (yoksa boş) |

Ön yüzde yalnızca isteğe bağlı `VITE_API_URL` vardır ([frontend/.env.example](frontend/.env.example)).

## Veritabanını hazırlama

Bir veritabanı için **iki yoldan birini** seçin. Örnek veri komutu `sds` ve `sds_dev` adlarını her durumda reddeder, kullanıcı bulunan bir veritabanını `--force` olmadan silmez; temiz kurulum yalnızca boş veritabanında çalışır ve `sds`, `sds_dev`, `sds_demo`, `sds_ai_demo` adlarını reddeder.

**Uydurma örnek verilerle deneme:**

```powershell
cd backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_ornek'; npm run seed
```

**Gerçek kullanım için temiz kurulum** (öğrenci, sınav ve not oluşturulmaz):

```powershell
cd backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run setup:production -- C:\guvenli-klasor\kurulum.json
```

Kurulum dosyası [docs/kurulum/kurulum-teslim-sablonu.json](docs/kurulum/kurulum-teslim-sablonu.json) şablonundan doldurulur: fakülte, bölüm, dönem, hesaplar, Bologna kataloğu ([docs/kurulum](docs/kurulum), 118 ders), açılacak dersler ve sorumluları, yapay zekâ izni ve Teknoloji Fakültesi optik formu (`optikSablonu`). Önceden kurulmuş bir veritabanına bu formu eklemek için: `npm run optical:teknoloji -- --varsayilan`. Gerçek kişilerin bilgilerini içeren doldurulmuş dosyayı depo dışında saklayın. Adım adım anlatım: [docs/kurulum/README.md](docs/kurulum/README.md).

## Çalıştırma

**Geliştirme** (iki pencere):

```powershell
cd backend; npm run dev          # http://localhost:5000/api/health
cd frontend; npm run dev         # http://localhost:5173
```

**Üretim kipinde tek adres** (proje klasöründen):

```powershell
cd backend; npm run build; cd ..\frontend; npm run build; cd ..
$env:NODE_ENV = 'production'; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; $env:PORT = '5070'; $env:WEB_DIR = 'frontend/dist'; $env:FILE_STORAGE = 'gridfs'; node backend/dist/server.js
```

Tarayıcıda `http://localhost:5070` açılır. Sunucu başlarken bağlandığı veritabanını yazar (`veritabanı: sds_teslim`).

## İlk giriş ve geçici şifreler

- Her hesap, kurulumda, uygulamada açıldığında ve yönetici sıfırlamasında aynı kuralla geçici şifre alır. Şifre kriptografik rastgele kaynaktan üretilir, 14 karakterlidir ve hesaba özgüdür. Ad, e-posta veya yıldan türetilmez.
- Şifreler yalnızca proje klasöründeki `ILK-GIRIS-BILGILERI-<veritabanı>.txt` dosyasına yazılır; ekrana, günlüğe ve işlem kayıtlarına yazılmaz. Dosyaya yalnızca komutu çalıştıran kullanıcı erişebilir. Git bu dosyayı yok sayar. Dosyayı güvenli bir yere taşıyın; her kişiye yalnızca kendi bilgisini ayrı bir kanaldan iletin.
- İlk girişte “Yeni Şifrenizi Belirleyin” sayfası açılır. Şifre değişmeden hiçbir sayfa ve API kullanılamaz. Yeni şifre geçici şifreyle aynı olamaz.
- Bilgi dosyası başkasının eline geçtiyse, ilk girişini yapmamış hesapların şifreleri yenilenir. Roller ve dersler değişmez; önceki dosya “GEÇERSİZ” işaretiyle korunur:

  ```powershell
  cd backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run passwords:renew -- --cikti C:\guvenli-klasor\ILK-GIRIS-BILGILERI-sds_teslim.txt
  ```

- Sabit deneme şifreleri yalnızca adı `_test` ile biten otomatik test veritabanlarında kullanılır.

## Yapay zekâ (Google Gemini)

1. [Google AI Studio](https://aistudio.google.com/) üzerinden kendi anahtarınızı alın.
2. `backend/.env` içinde `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<anahtarınız>` ve `AI_MODEL` değerlerini girin. Anahtarı koda veya depoya yazmayın.
3. Bağlantıyı uydurma metinle deneyin: `cd backend; npm run ai:gemini-check -- --schemas`.
4. Bilgi İşlem Yöneticisi “Sistem Ayarları” ekranında hizmeti, modeli, anahtarın tanımlı olup olmadığını (anahtarın kendisi gösterilmez), veri izinlerini ve istek kayıtlarını görür; “Bağlantıyı Doğrula” veri göndermeden anahtar ve modeli denetler. Yapay zekâ veri iznini de bu ekrandan açar. Öğrenci adı ve numarası hiçbir zaman gönderilmez.

Ayrıntılar: [docs/GEMINI-ENTEGRASYONU.md](docs/GEMINI-ENTEGRASYONU.md).

## Bologna

Bölüm Başkanlığı “Bologna Dersleri” ekranından resmî siteden veya dosyadan aktarır. Bağlantı yalnızca HTTPS ile kurulur; sitenin sertifikası geçersizse veri alınmaz ve ekranda nedeni yazar. Bologna’da öğretim elemanı bilgisi yayımlanmadığı için ders–öğretim elemanı eşleştirmesini Bölüm Başkanlığı yapar.

## Testler

Testler yalnızca adı `_test` ile biten veritabanlarında çalışır.

```powershell
cd backend
npm run typecheck; npm run build
npm run test:professor          # roller, kitapçıklar, ağırlıklar, kâğıtlar, rapor akışı, şifreler, boş kurulum
npm run test:phase4             # analiz, raporlar, belge okuma (yerel sahte yapay zekâ sunucusuyla)
npm run test:e2e; npm run test:completion; npm run test:final-qa
npm run test:gemini             # Gemini bağdaştırıcısı (sahte sunucu; anahtar gerekmez)
npm run test:omr-robustness; npm run test:seed-guard
```

`test:e2e` ve `test:phase4` başka bir test veritabanı adıyla da çalışır: `$env:SDS_TEST_DB = 'sds_baska_test'`. `test:smoke`, `test:exams` ve `test:phase3`, örnek verili bir test veritabanında çalışan sunucu ister (`API_URL`). Tarayıcı testleri: [tests/tarayici](tests/tarayici).

## Belgeler

| Belge | İçerik |
| --- | --- |
| [docs/TEKNIK-BELGE.md](docs/TEKNIK-BELGE.md) | Formüller, veri modeli, API, güvenlik, ilk kurulum |
| [docs/kurulum/README.md](docs/kurulum/README.md) | Temiz kurulum adım adım |
| [docs/GEMINI-ENTEGRASYONU.md](docs/GEMINI-ENTEGRASYONU.md) | Gemini yapılandırması ve izinler |
| [docs/OCR-DEGERLENDIRME.md](docs/OCR-DEGERLENDIRME.md), [docs/omr-robustness.md](docs/omr-robustness.md) | Belge ve optik okuma ölçümleri |
| [docs/NPM-AUDIT-DEGERLENDIRMESI.md](docs/NPM-AUDIT-DEGERLENDIRMESI.md) | Bağımlılık uyarıları |
| [frontend/public/kilavuzlar](frontend/public/kilavuzlar) | Rol bazlı kullanım kılavuzları (uygulamanın Yardım menüsü) |

`samples/` ve `ornek-dosyalar/` klasörlerindeki uydurma sınav dosyaları testlerde ve denemede kullanılır.

## Bilinen sınırlar

- Form görüntüsünden okuma yalnızca sistemin köşe işaretli formuyla ve sentetik bozulmalarla ölçüldü; gerçek telefon fotoğraflarıyla denenmedi.
- Taranmış (metin katmanı olmayan) soru kitapçığı yapay zekâ olmadan okunamaz.
- Üniversitenin tek oturum açma sistemi ve e-posta gönderimi bağlı değildir; geçici şifreler kişilere ayrıca iletilir.
- Yapay zekâ yalnızca uydurma verilerle denendi. Gerçek öğrenci verisiyle kullanmadan önce kurumun KVKK onayı gerekir.
- Resmî Bologna sitesinin HTTPS sertifikası 13 Aralık 2026’da geçersizdi; site düzelene kadar dosyadan aktarma kullanılır.
- Açık uçlu cevaplar metin olarak girilir; el yazısı okunmaz.
