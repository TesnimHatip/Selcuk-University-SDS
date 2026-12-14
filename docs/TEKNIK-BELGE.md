# SDS Teknik Belge

Bu belge formülleri, veri modelini, API uç noktalarını ve güvenlik kurallarını anlatır. Kurulum, roller ve testler için [README](../README.md). Canlı yayın rehberi ve teslim raporları Git deposundaki `docs/` klasöründedir; kaynak kod paketine konmaz.

## İçindekiler

1. [Mimari ve teknolojiler](#1-mimari-ve-teknolojiler)
2. [Kurulum ve çalıştırma](#2-kurulum-ve-çalıştırma)
3. [Testler](#3-testler)
4. [Demo hesapları](#4-demo-hesapları-yalnızca-geliştirme)
5. [Akademik hiyerarşi, roller ve yetkiler](#5-akademik-hiyerarşi-roller-ve-yetkiler)
6. [Bologna içe aktarma ve aktif/pasif dersler](#6-bologna-içe-aktarma-ve-aktifpasif-dersler)
7. [Sınav değerlendirme iş akışı](#7-sınav-değerlendirme-iş-akışı)
8. [Optik form şablonları ve form görüntülerinden okuma](#8-optik-form-şablonları-ve-ai-ile-optik-tara)
9. [Yapay zekâ (sağlayıcı yapılandırması, veri koruma)](#9-yapay-zekâ)
10. [İstatistik formülleri ve varsayımlar](#10-istatistik-formülleri-ve-varsayımlar)
11. [Öğrenme çıktısı hesabı](#11-öğrenme-çıktısı-hesabı)
12. [Dönem değerlendirme kuralları](#12-dönem-değerlendirme-kuralları)
13. [Raporlar](#13-raporlar)
14. [Arşiv, dönem karşılaştırması, sürekli iyileştirme, soru bankası](#14-arşiv-dönem-karşılaştırması-sürekli-iyileştirme-soru-bankası)
15. [İşlem kayıtları, hata kayıtları, geri alma](#15-işlem-kayıtları-hata-kayıtları-geri-alma)
16. [Veritabanı modelleri](#16-veritabanı-modelleri)
17. [Veritabanı migration, yedekleme ve geri yükleme](#17-veritabanı-migration-yedekleme-ve-geri-yükleme)
18. [Güvenlik](#18-güvenlik)
19. [Ön yüz sayfaları ve REST API](#19-ön-yüz-sayfaları-ve-rest-api)
20. [Bilinen kısıtlar](#20-bilinen-kısıtlar)

---

## 1. Mimari ve teknolojiler

```
Tarayıcı (React SPA) ──/api──▶ Express API (TypeScript) ──▶ MongoDB (Mongoose)
                                   │
                                   ├─ dosya işleme: optik TXT, XLSX, PDF/DOCX, görüntü (OMR)
                                   ├─ analiz servisi (tek kaynak: ekran + raporlar + YZ kanıtı)
                                   ├─ rapor üreticiler: PDF (pdfkit), XLSX (exceljs), DOCX (docx)
                                   └─ YZ servisi ──▶ Anthropic Messages API (resmî SDK)
```

| Katman | Teknolojiler |
| ------ | ------------ |
| Ön yüz | React 18, TypeScript, Vite 6, Tailwind CSS 4, React Router 7, TanStack Query 5, Axios, Recharts, Lucide |
| Arka uç | Node.js ≥ 20.19, Express 4, TypeScript, MongoDB, Mongoose 9, JWT, bcrypt, Zod 4, Multer, ExcelJS, iconv-lite, helmet, express-rate-limit |
| Faz 4 | `@anthropic-ai/sdk` 1.8.0, `pdfjs-dist` (PDF metin katmanı), `mammoth` (DOCX), `sharp` (görüntü işleme/OMR), `pdfkit` + DejaVu Sans (Türkçe PDF), `docx` (Word) |

Klasörler:

```
SDS-TS/
├── backend/
│   ├── .env.example
│   ├── scripts/                 # smoke-test.mjs (Faz 1), exam-workflow-test.ts (Faz 2), phase3-test.ts, phase4-test.ts,
│   │                            # fixtures/aiFixtureServer.ts (YALNIZCA TEST: sahte YZ sunucusu), verify-dev-migration.ts
│   └── src/
│       ├── config/  controllers/  middleware/  models/  routes/  validators/  utils/
│       ├── migrations/          # 001-phase3-structure, 002-answer-key-history, run.ts
│       ├── scripts/             # seed.ts, sampleData.ts, generateSamples.ts, dbBackup.ts
│       └── services/
│           ├── ai/              # aiService (sağlayıcı), questionExtraction, evaluation, scoreSuggestion
│           ├── analysis/        # analysisService (formüller), outcomeService (paylar, eşikler)
│           ├── exams/           # iş akışı, puanlama, eşleştirme
│           ├── files/           # optik TXT, XLSX, soru belgesi (PDF/DOCX) okuyucuları
│           ├── omr/             # optik form görüntüsü okuma
│           ├── reports/         # reportModel (tek rapor modeli) + reportRender (PDF/XLSX/DOCX)
│           ├── academicHistoryService.ts   # arşiv, dönem karşılaştırması, sürekli iyileştirme
│           ├── questionBankService.ts, undoService.ts, termEvaluationService.ts, ...
├── frontend/src/
│   ├── pages/  (auth, courses, exams, department, admin, phase4)
│   ├── services/  types/  components/  lib/
├── docs/  (teknik belgeler ve kurulum verisi)
└── samples/                     # üretilmiş örnek dosyalar (npm run samples)
```

## 2. Kurulum ve çalıştırma

Bkz. [README](../README.md). Ek notlar:

- Sunucuyu `npm run dev` yerine `npm run build` + `node dist/server.js` ile çalıştırmak, durdurulduğunda geride port tutan ikinci bir süreç bırakmaz.
- Ön yüz için başka bir sunucu adresi: geliştirmede `VITE_PROXY_TARGET`, ayrı dağıtımda `VITE_API_URL`.
- Tek hizmetli dağıtımda `WEB_DIR=frontend/dist` verilirse ön yüzü de API sunar. `FILE_STORAGE=gridfs` dosyaları MongoDB içinde tutar.
- Yalıtılmış YZ demo ortamı (yerel): Git deposundaki `docs/YZ-DEMO-ORTAMI.md` (kaynak kod paketinde yok).

## 3. Testler

Testler gerçek arka uca HTTP istekleri gönderir ve veriyi değiştirir; **yalnızca sentetik test veritabanında** çalıştırın.

```bash
cd backend
# Faz 1–3: test veritabanı + arka uç (her paketten önce yeniden seed)
MONGODB_URI=mongodb://127.0.0.1:27017/sds_test npm run seed -- --force
MONGODB_URI=mongodb://127.0.0.1:27017/sds_test PORT=5001 npm run dev
API_URL=http://localhost:5001/api npm run test:smoke    # Faz 1: 59 kontrol
API_URL=http://localhost:5001/api npm run test:exams    # Faz 2: 94 kontrol
API_URL=http://localhost:5001/api npm run test:phase3   # Faz 3: 127 kontrol (SDS_MIGRATION_BACKUP ile migration denemesi)

# Faz 4: kendi başına çalışır — sds_p4_test'i seed eder, sahte YZ sunucusunu ve :5003 arka ucunu başlatır
npm run test:phase4                                     # 190 kontrol
# Uçtan uca: iki dönemli tek senaryo (26 adım) — sds_e2e_test, :5004
npm run test:e2e                                        # 75 kontrol
# OMR dayanıklılık ölçümü (sentetik bozulmalar; sonuç tablosu docs/omr-robustness.md)
npm run test:omr-robustness
# Tamamlama: içerik koruma (görsel/denklem/kod/tablo), program çıktıları, PDF içinde PNG optik form — sds_completion_test, :5005 (YZ yok)
npm run test:completion                                 # 71 kontrol
# Seed koruması: gerçek veri veritabanlarına hiçbir zaman bağlanmaz (erişilemeyen port + geçici sentetik veritabanı)
npm run test:seed-guard                                 # 23 kontrol
# Son düzeltmeler: sayısal doğrulama, A/B kısmi analiz, şablon sürümü, atama, Geri Al, soru bankası,
# ön değerlendirme, iyileştirme gerekçesi, raporlar — sds_final_qa_test, :5007; bitince veritabanını siler
npm run test:final-qa                                   # 67 kontrol
# Danışman düzeltmeleri (12.12.2026): roller, kitapçıklar, ağırlıklar, kâğıtlar, rapor akışı, kayıtlar, boş kurulum
# — sds_prof_test ve sds_prod_test, :5011; bitince siler
npm run test:professor                                  # 195 kontrol
# Gemini sağlayıcısı (sahte Gemini sunucusu; Google'a istek gitmez):
npm run test:phase4:gemini                              # Faz 4'ün 190 kontrolü Gemini ile — sds_p4_gemini_test
npm run test:gemini                                     # 49 kontrol: yapılandırma, model erişimi, hatalar, yeniden deneme — sds_gemini_test, :5008; bitince siler
```

**Gemini canlı bağlantı testi** (gerçek anahtarla, yalnızca sentetik bir cümle gönderir; veritabanına bağlanmaz; anahtarı yazdırmaz):

```bash
cd backend
npx tsx scripts/gemini-connection-test.ts               # model erişimi + düz metin + yapılandırılmış JSON
npx tsx scripts/gemini-connection-test.ts --model-only  # yalnızca model erişimi (üretim isteği yok)
npx tsx scripts/gemini-connection-test.ts --list-models # anahtarın görebildiği metin modelleri (üretim isteği yok)
npx tsx scripts/gemini-connection-test.ts --schemas     # ayrıca SDS'in 4 çıktı şeması (her biri bir sentetik istek)
```

Hata olursa yalnızca temizlenmiş ayrıntı yazılır (HTTP kodu, Google durumu, mesaj). Not: bir modelin listede görünmesi üretimin çalışacağını garanti etmez (Google bazı eski modelleri listede tutup üretimde 404 döndürür; SDS bunu “AI_MODEL_UNAVAILABLE” olarak kaydeder ve tekrar istek göndermez).

Son test sonuçları Git deposundaki `docs/TEST-SONUCLARI-2026-12-14.md` belgesindedir (teslim belgesi; kaynak kod paketine konmaz). Faz 4 testi **gerçek bir YZ modeli kullanmaz**: `scripts/fixtures/aiFixtureServer.ts` Anthropic Messages API ve Gemini API biçimlerinde sabit yanıtlar veren yerel bir test sunucusudur. Yanıtların bazıları kasıtlı olarak hatalıdır (belgede yazmayan cevap, olmayan öğrenme çıktısı, uydurma yüzde, aralık dışı puan); test, sistemin bunları işaretleyip reddettiğini doğrular.

## 4. Örnek ve ilk hesaplar

`npm run seed` uydurma bir fakülte oluşturur (Teknoloji Fakültesi; BM ve EEM bölümleri; Dekanlık, Bilgi İşlem, iki bölüm başkanı, öğretim elemanları ve bir yardımcı). Her hesabın şifresi rastgele üretilir, depo dışında tutulan `ILK-GIRIS-BILGILERI-<veritabanı>.txt` dosyasına bir kez yazılır ve ilk girişte değiştirilir. Adı `_test` ile biten veritabanlarında, otomatik testlerin giriş yapabilmesi için sabit test şifreleri kullanılır; bu veritabanları testten sonra silinir.

Örnek verisiz kurulum: `npm run setup:production -- kurulum.json` (bkz. `docs/kurulum-ornegi.json`).

**Optik form şablonu ve taranabilir form.** Her şablon sürümü, okuyucu dosyası sütunlarının (`fields`) yanında aynı alanlardan türetilen köşe işaretli A4 form düzenini (`omrLayout`, `services/omr/omrLayout.ts → omrLayoutFor`) saklar: öğrenci numarası hane sayısı, kitapçık kodları, sınav kodu haneleri, elle yazılan ad soyad ve imza kutusu, soru ve şık sayısı ile başlık satırları. Kabarcık geometrisi ölçülmüş varsayılan SDS formuyla aynıdır; sınırlar: 12 hane numara, 3 hane sınav kodu, 100 soru, 4 kitapçık. “Optik Form Tarama” bir sınav için formu şu sırayla seçer (`opticalTemplateService.scanFormFor`): sınavın okuyucu dosyasının şablonu, fakültenin varsayılan şablonu, yerleşik SDS formu. Her okuma, okunduğu şablonu, sürümü ve düzeni (`OmrScan.form`, `OmrScan.layout`) saklar; sınav kodu öğrenci numarası gibi okunur, belirsizse “Belirsiz” işaretlenir. Hazır şablon (`PRESET_TEMPLATES['teknoloji-fakultesi']`) Dekanlık ekranından (`POST /admin/optical-templates/presets/teknoloji-fakultesi`), kurulum dosyasından (`optikSablonu`) veya `npm run optical:teknoloji` ile aynı servisle eklenir. Dekanlık önizlemesi ve yazdırılabilir A4 PDF: `GET /admin/optical-templates/:id/scan-form`; sınavın boş formu: `GET /exams/:id/omr/form`.

**Yapay zekâ bağlantı doğrulaması.** `POST /ai/verify` (yalnızca Bilgi İşlem) Gemini `models.get` ile anahtarın modele erişebildiğini denetler; sınav, öğrenci veya belge verisi gönderilmez, istek kaydı oluşmaz. `GET /ai/status` anahtarın kendisini değil, yalnızca tanımlı olup olmadığını (`apiKeyConfigured`) döndürür.

**Geçici şifre kuralı.** Kurulum, örnek veri, uygulamada hesap açma, yönetici sıfırlaması ve şifre talebinin onayı aynı fonksiyonu kullanır: `utils/password.ts` → `generateTemporaryPassword()`. Fonksiyon `crypto.randomInt` ile, karışabilen karakterler olmadan, en az bir harf ve bir rakam içeren 14 karakterlik (yaklaşık 80 bit) hesaba özgü bir şifre üretir; 12 karakterden kısa şifreyi reddeder. Her durumda `mustChangePassword` açılır, `tokenVersion` artar (eski oturumlar biter) ve işlem kaydına şifre yazılmaz. Şifre değiştirme doğrulaması yeni şifrenin mevcut (geçici) şifreyle aynı olmasını reddeder. İlk giriş dosyası `scripts/credentialsFile.ts` ile yazılır: dosyaya yalnızca komutu çalıştıran kullanıcı erişir (Windows’ta `icacls`, diğer sistemlerde 600), var olan dosya üzerine yazılmaz, `<ad>.onceki-<zaman>.txt` olarak “GEÇERSİZ” işaretiyle korunur. `npm run passwords:renew -- [--cikti <dosya>] [--eposta a,b]` ilk girişini yapmamış hesapların şifresini aynı kuralla yeniler; ilk girişini yapmış veya pasif hesapları reddeder, rol ve görevlendirmelere dokunmaz.

**İlk kurulum (genişletilmiş).** `setupProduction.ts` yalnızca boş veritabanında çalışır ve korunan adlara (`sds`, `sds_dev`, `sds_demo`, `sds_ai_demo`) kurulmaz. Zorunlu bölümler: `fakulte`, `bolumler` (isteğe bağlı `baskan`), `dekanlik`, `donem`; isteğe bağlı `bilgiIslem`. Ek bölümler:

| Bölüm | Biçim | Etkisi |
| --- | --- | --- |
| `ogretimElemanlari` | `[{ ad, soyad, eposta, personelNo, rol: OGRETIM_ELEMANI \| YARDIMCI_OGRETIM_ELEMANI, bolum }]` | Bölüme bağlı hesaplar |
| `bologna` | `[{ bolum, dosya }]` | `dosya`: `{ kaynak: { adres, alinmaZamani, protokol }, fields, courses }` biçimindeki resmî aktarım kopyası. Bölüm başkanının “Bologna Dersleri” ekranındaki aktarımla aynı servisle (`createImport` + `applyImport`) katalog olur |
| `dersler` | `[{ bolum, kod, sorumlular: [e-posta] }]` | Ders açık dönemde açılır (`setOfferingStatus`) ve sorumlular atanır (`setResponsibleInstructors`); sorumlu Dekanlık, bölüm başkanı veya dosyadaki öğretim elemanı olmalıdır |
| `yapayZeka` | `{ hariciHizmet, ogrenciCevaplari }` | Başlangıçtaki yapay zekâ veri izni |

Dosyadaki her ders kodu ve e-posta, veritabanına bir şey yazılmadan önce denetlenir. Kurulumun oluşturduğu işlem kayıtları `actorName: "Sistem (ilk kurulum)"` ile yazılır.

## 5. Akademik hiyerarşi, roller ve yetkiler

`Faculty → Department → DepartmentHeadAssignment`, `AcademicYear → AcademicTerm (TASLAK → ACIK → KAPALI → ARSIV)`, `CourseDefinition (Bologna) → Course (dönemlik ders açılışı) → CourseInstructor (SORUMLU / YARDIMCI)`.

| Rol | Erişim |
| --- | ------ |
| Dekanlık (`DEKANLIK`) | Yalnızca `User.faculty` ile bağlı olduğu fakülte: bölümler, başkan ataması, dönemler, değerlendirme kuralları, optik şablonlar, hesaplar, işlem kayıtları, analiz eşikleri (Değerlendirme Kuralları ekranında), gönderilen raporların bölüm toplamı. Yapay zekâ veri izinlerini ve istek kayıtlarını göremez (403 `AI_POLICY_TECHNICAL_ONLY`). Ders, sınav, öğrenci ve soru verisine erişemez (403). Bölüm başkanı kendi fakültesinin Dekanlık hesabını bir derse sorumlu olarak atayabilir (`teachingEligibilityFilter`: aynı fakülte veya aynı bölüm; başka fakültenin Dekanlığı atanamaz). Atanan Dekanlık hesabı yalnızca o derste öğretim elemanı gibi çalışır; atama bitince erişim de biter. |
| Bölüm Başkanlığı (`BOLUM_BASKANI`) | Etkin başkanlık ataması olan bölüm: Bologna içe aktarma, ders açma, sorumlu ataması, ders planı, sınav takibi (notsuz), gönderilmiş raporlar ve revizyon. Canlı ders verisini ancak o derse ayrıca atanmışsa görür. |
| Öğretim Elemanı | Atandığı dersler. Sorumlu: yardımcı atama, plan, kesinleştirme, sınav silme, rapor gönderme. |
| Yardımcı Öğretim Elemanı | Atandığı derste sınav oluşturma, yükleme, anahtar, eşleştirme, puanlama, analiz, rapor önizleme. Yukarıdaki sorumlu işleri yapamaz. |
| Bilgi İşlem (`BILGI_ISLEM`) | Fakülteler, Dekanlık ve Bilgi İşlem hesapları, hata kayıtları, hesap işlemleri, **Sistem Ayarları** (yapay zekâ hizmet durumu, yapay zekâ veri izinleri, analiz eşikleri, yapay zekâ istek kayıtları). Akademik veri yok. |

**Gezinme:** her rolün tek bir sol menüsü vardır. Bölüm başkanı “Bölüm Yönetimi | Öğretim Elemanı”, Dekanlık hesabı “Dekanlık Yönetimi | Öğretim Elemanı” düğmesiyle iki menü arasında geçer. Düğme yalnızca arayüzdeki menüyü değiştirir; rol, oturum ve yetki aynı kalır. Ders ataması olmayan Dekanlık hesabının Öğretim Elemanı alanında yalnızca “Derslerim” bulunur ve “Henüz öğretim elemanı olarak atandığınız ders bulunmuyor.” boş durumu gösterilir; ders ekranlarının adresleri de aynı boş durumu gösterir, API 403 döner.

**Kaldırılan ekranlar (13 Aralık 2026):** ayrı “Kullanıcı Rolleri” sayfası (`/roller` → `/kilavuz`; rollerin görevleri rol kılavuzlarında), Dekanlık menüsündeki “Yapay Zekâ ve Analiz” (`/yonetim/ayarlar` Dekanlık için → Değerlendirme Kuralları; ayarlar Bilgi İşlem’in “Sistem Ayarları” ekranında), Bölüm Başkanlığı menüsündeki “Program Çıktıları” (`/bolum/program-ciktilari` → `/bolum`). Hiçbir koleksiyon veya kayıt silinmedi.

**Ders atamasının bildirilmesi:** giriş, `/api/auth/me` ve şifre değişikliği yanıtlarındaki `user.teaching` alanı hesabın etkin bir ders ataması olup olmadığını söyler (`hasTeachingAssignment`). Arayüz bu alana göre düğmeyi gösterir; karar her istekte sunucuda yeniden verilir. Ders ve sınav uçları `CourseInstructor` atamasını ister; soru bankası `requireTeaching` ile korunur (Dekanlık ve Bilgi İşlem için etkin atama yoksa **403 `TEACHING_ASSIGNMENT_REQUIRED`**).

Yetki arka uçta denetlenir: her istekte kullanıcı veritabanından yeniden okunur; `/api/courses/:id*` ve `/api/exams/:id*` aktif atama ister, yazma işlemleri açık dönemde aktif ders ister (aksi halde **403 `COURSE_READ_ONLY`**). Kaldırılan atama bir sonraki istekte erişimi kaybeder.

## 6. Bologna içe aktarma ve aktif/pasif dersler

Resmî bir Bologna API sözleşmesi varsayılmaz. Kaynaklar:

- **Selçuk Üniversitesi Bologna sitesi (canlı):** `https://bolognayeni.selcuk.edu.tr/<program>/dersler` sayfası ve sitenin kendi kullandığı herkese açık ders ayrıntısı isteği okunur (giriş/oturum gerekmez, koruma aşılmaz; en çok 3 eşzamanlı istek, 20 sn zaman aşımı, en çok 150 ders). Varsayılan adres Bilgisayar Mühendisliği programıdır (`BOLOGNA_SELCUK_PROGRAM_URL` ile değiştirilir, `BOLOGNA_WEB_ENABLED=false` ile kapatılır). Yalnızca `bolognayeni.selcuk.edu.tr` adresleri kabul edilir. Okunan alanlar: dönem, ders kodu, ad, T/U saatleri, AKTS, dil, ders tipi, amaç, öğrenme çıktıları, haftalık konular, değerlendirme. **Ulusal kredi sitede yayımlanmadığı için boş bırakılır** (uydurulmaz). Canlı denemede 116 ders yaklaşık 15 saniyede okundu. Sitenin sayfa yapısı değişirse okuma bozulabilir; bu durumda dosyadan içe aktarma kullanılır.
- Dosya (`.xlsx`, `.csv`, `.json`); kurum `BOLOGNA_API_URL` tanımlarsa resmî uç nokta bağdaştırıcısı; geliştirme için **sentetik** veri.

 İçe aktarma önce bir karşılaştırma oluşturur (Yeni / Güncellenen / Değişmeyen / Kaynakta Bulunamayan, alan düzeyinde fark); bölüm başkanı onaylayınca yeni bir **değişmez sürüm** (`CourseDefinitionVersion`) yazılır. Geçmiş dönem dersleri kendi sürümlerini korur. Bölüm başkanı her dönem dersleri **AKTIF/PASIF** yapar; pasif ders yalnızca görüntülenir.

## 7. Sınav değerlendirme iş akışı

Bileşenler: Ara Sınav, Final, Bütünleme, Proje, Ödev, Uygulama, Kısa Sınav (tekrarlanabilir olanlar numaralanır). Biçimler: Çoktan seçmeli, Açık uçlu, Karma.

Çoktan seçmeli / karma adımlar (sihirbaz `/sinavlar/:examId?adim=N`):

1. **Dosya Yükleme** — optik okuyucu `.txt` *veya* form görüntülerinden okuma (bkz. §8), sınıf listesi `.xlsx`, isteğe bağlı soru belgesi (PDF/DOCX/DOC; özel klasörde saklanır).
2. **Cevap Anahtarı** — kitapçık sayısı (A…Z), kitapçık başına anahtar, soru puanları veya eşit dağıtım, birden fazla doğru şık, iptal edilen sorular (TAM_PUAN / PUANI_DAGIT), **Kitapçık Soru Eşlemesi** (kanonik soru kimliği). Onaylanmış anahtar her değişiklikte **gerekçe** ister ve yeni bir sürüm olarak saklanır (E3). Soru belgesinden okuma için “Belgeden Cevap Anahtarı” (aşağıda).
3. **Veri Eşleştirme** — yalnızca tam ve tekil öğrenci numaraları otomatik eşleşir; şüpheli durumlar öğretim elemanına bırakılır; bir optik kayıt iki öğrenciye atanamaz.
4. **Not Düzenleme** — her öğrenci kendi kitapçık anahtarıyla puanlanır; elle değişiklik, bonus ve proje notları gerekçe ve geçmişle kaydedilir.
5. **Açık uçlu sorular ve puanlar** (karma sınavda).
6. **Öğrenme Çıktıları** — Bologna sürümünden veya elle; soru–çıktı matrisi ve payları (§11).

**“Belgeden Cevap Anahtarı”** (`/sinavlar/:id/cevap-anahtari-kontrolu`):

- “Belgeyi Oku”: PDF metin katmanı (pdfjs) veya DOCX (mammoth) **deterministik** olarak okunur: soru numarası, metin, şıklar, “Cevap: B” satırları, “CEVAP ANAHTARI” bölümü, “(10 puan)” ifadeleri. Eksik soru numaraları uyarı olarak bildirilir, **uydurulmaz**. Özel içerik **korunur** ve inceleme ekranında gösterilir:
  - **Görseller:** DOCX ve PDF içindeki görseller çıkarılır, soru metninde bulundukları yerde `⟦Görsel gN⟧` olarak işaretlenir. Görseller özel klasörde (`uploads/question-assets`) saklanır ve yalnızca yetkili API ile PNG olarak gösterilir. Tarayıcının gösteremediği EMF/WMF görseller için yer işareti ve özgün belge bağlantısı verilir.
  - **Word denklemleri (OMML):** okunabilir doğrusal biçime (ör. `(a+b)/2 + x^2 + √y + ∑_(i=1)^n i`) ve LaTeX’e çevrilir; **özgün OMML kaynağı** saklanır ve “Kaynak” düğmesiyle görülür.
  - **Kod:** eş aralıklı yazı tipindeki satırlar girintisi korunarak kod bloğu olarak gösterilir.
  - **Tablolar:** hücre yapısıyla (`| hücre | hücre |`) korunur ve tablo olarak çizilir. Birleşik hücreler boş hücreyle tamamlanır; hücre içindeki `|` işareti `¦` olarak kaçışlanır.
  - **PDF:** sütun hizalı satırlar tablo, Courier gibi eş aralıklı satırlar kod olarak algılanır; gömülü görseller çıkarılır. PDF’te denklem yapısı bulunmadığından denklemler yalnızca metin olarak gelir.
  - Özel içerikli her soru “özgün belgeyle karşılaştırın” notu taşır ve **Özgün belgeyi indir** düğmesiyle belgenin kendisi her zaman açılabilir.
- “Tekrar Analiz Et (Yapay Zekâ)”: izin varsa belge (metin katmanı yoksa PDF olarak) YZ’ye gönderilir. YZ’nin “belgede yazıyor” dediği ama okuyucunun doğrulayamadığı cevaplar ve YZ önerileri **AI_ONERI** olarak ayrı gösterilir.
- Her öğe için kaynak rozeti: **Belgeden / Yapay zekâ önerisi / Öğretim elemanı / Yok** ve durum: **Okundu / Belirsiz / Okunamadı**.
- Belirsiz veya YZ kaynaklı her öğe “Kontrol ettim” işaretlenmeden **Onayla** çalışmaz. **Düzenle** ile metin, şık, cevap, puan değiştirilebilir; **Reddet** anahtarı değiştirmez. Onay, normal cevap anahtarı servisinden geçer: sürüm kaynağı `BELGE_ONAYLI` (yalnız belge) veya `AI_ONAYLI` (YZ kullanıldıysa) olarak kaydedilir. Kaynak dosya, yöntem, sağlayıcı/model ve kararlar `QuestionExtraction` içinde saklanır.
- Bu ekran şu an A kitapçığı içindir; çok kitapçıklı sınavda diğer kitapçıkların anahtarı mevcut değerleriyle korunur.

## 8. Optik form şablonları ve form görüntülerinden okuma

**TXT okuyucu dosyası:** alan konumları sürümlü **optik form şablonlarından** (Dekanlık) okunur; sınav kullandığı şablon sürümünü saklar. Yeni sürüm **yalnızca alan düzeni, kodlama veya cevap anahtarı satırı kuralı değiştiğinde** oluşur; ad/açıklama/durum düzeltmeleri sürümü artırmaz, hiçbir şey değişmediyse kayıt “Değişiklik yok” ile reddedilir. Listede geçerli sürüm ve toplam sürüm sayısı gösterilir; önizlemede yapılandırılmış ve okunan kodlama ayrı yazılır. Tamamlanmış sınavlar kendi şablon sürümünü korur. Katılım etiketleri: çoktan seçmeli/karma sınavda optik kaydı olmayan öğrenci **“Optik kaydı yok”**, açık uçlu sınavda **“Sınava girmedi”**; eşleştirme adımında elle incelenmesi gereken kayıtlar **“Kontrol Gerekli”** sekmesinde listelenir. Kodlama: geçerli UTF-8 ise UTF-8, değilse Windows-1254. Boş = cevapsız, A–E = cevap, diğer işaretler (`*`) geçersiz.

**Form görüntülerinden okuma** (`/sinavlar/:id/optik-tara`) — JPG, JPEG, PNG ve **sayfaları görüntü olan PDF** (JPEG/DCT veya PNG/Flate; pdfjs ile çözülür):

- Bu bir dil modeli değil, **görüntü işleme (OMR)** yöntemidir; dil modeline gönderilmez.
- Sistem kendi optik formunu üretir (“Boş Optik Form (PDF/PNG)”, A4 / 150 dpi, **dört** köşe hizalama karesi ve üst ortada yön çubuğu). Okuma:
  - EXIF yönü düzeltilir; yatay görüntü 90°/270°, dikey görüntü 0°/180° denenir ve yalnızca yön çubuğu doğru yerdeyse kabul edilir.
  - Köşe kareleri, köşe bölgelerinde yerel eşikle bulunan **kare bağlı bileşenler** olarak aranır; dolu daireler, yazılar ve birleşik lekeler boyut/doluluk/oran ile elenir.
  - Dört işaretten **perspektif dönüşümü (homografi)** hesaplanır; kenar oranları tutarsızsa form “bulunamadı” sayılır.
  - Her dairenin koyuluğu, dairenin hemen çevresindeki **yerel kâğıt parlaklığına** göre ölçülür (düzensiz ışığa dayanıklı).
  - **Güvenlik kuralı:** form konumu veya yönü güvenilir bulunamazsa hiçbir değer “okundu” sayılmaz; öğrenci numarası, kitapçık ve tüm cevaplar **Belirsiz** olarak incelemeye gider.
- Karar: eşik 0,45, belirsizlik bandı ±0,15. Hiç işaret yok → **Boş**, birden fazla → **Çoklu** (geçersiz `*`), banda düşen → **Belirsiz**. Öğrenci numarası veya kitapçık güvenilir okunamazsa **çözümsüz bırakılır**.
- “Optik Okuma Kontrolü”: form görüntüsü yanında okunan değerler; belirsizler sarı işaretlidir; düzeltmeler (eski/yeni değer, kişi, zaman) saklanır. Belirsiz formlar kontrol edilmeden ve numarası eksik formlar düzeltilmeden **Sınava Aktar** çalışmaz.
- Aktarım kayıtları TXT okuyucusuyla **aynı yapıya** dönüştürür (`opticalSource = AI_SCAN`) ve aynı eşleştirme/puanlama servislerini kullanır. Faz 4 testi, aynı formların TXT ve görüntü yoluyla öğrenci başına **aynı puanı** verdiğini doğrular.
- Görüntüler `uploads/omr` altında özel olarak saklanır, yalnızca yetkili API üzerinden sunulur ve sınav silinince silinir.

**Desteklenen biçimler ve doğrulama durumu** (`docs/omr-robustness.md`, sentetik görüntüler, 12 form × 40 soru):

| Girdi | Durum |
| ----- | ----- |
| PNG, JPEG (kalite 50’ye kadar), gri tonlamalı JPEG; 45–300 dpi | Doğru okundu (%100), kendinden emin yanlış değer 0 |
| Kenar boşluklu / uzaktan çekilmiş (form karenin %75’i), 10°’ye kadar döndürme, hafif eğme, bulanıklık (sigma 4’e kadar), köşeye doğru koyulaşan ışık | Doğru okundu (%100), kendinden emin yanlış değer 0 |
| Yan (90°) veya ters (180°) çekilmiş görüntü | Otomatik döndürüldü, doğru okundu |
| Bir köşe işareti kadraj dışında (kırpılmış) | Okunmadı; tüm değerler incelemeye gönderildi (yanlış değer üretilmedi) |
| JPEG (DCT) gömülü taranmış PDF | Destekleniyor (Faz 4 testinde 2 sayfalık PDF; ölçümde 6/6) |
| PNG/Flate gömülü PDF | Destekleniyor (tamamlama testi ve ölçümde 6/6 sayfa doğru) |
| CCITT / JBIG2 / JPX sayfalı PDF | pdfjs çözebilir; **test edilmedi** |
| Vektörel (görüntüsüz) PDF | **Desteklenmiyor**; açık Türkçe hata mesajı |
| HEIC/HEIF (iPhone varsayılanı) | **Desteklenmiyor**: sharp 0.35.5 / libheif 1.23.5 yalnızca AVIF (AV1) çözer, HEVC kod çözücüsü yoktur. Arayüz HEIC dosyasında uyarı gösterir ve iPhone’da “En Uyumlu” (JPG) ayarını önerir. Ek, lisans sorunlu bir kod çözücü eklenmedi |
| TIFF, WebP | **Desteklenmiyor**; JPG’ye çevrilmelidir |
| Gerçek telefon fotoğrafı (gerçek perspektif, gölge, kâğıt kıvrımı, silinmiş kurşun kalem), farklı yazıcı/tarayıcı | **Test edilmedi** — sentetik sonuçlar bunu kanıtlamaz |
| Üniversitenin mevcut basılı optik formları | **Desteklenmiyor** (bu form için koordinat şablonu ve köşe işaretleri gerekir) |

## 9. Yapay zekâ

**Yapılandırma** (yalnızca `backend/.env`, tarayıcıya hiçbir zaman gönderilmez):

| Değişken | Açıklama |
| -------- | -------- |
| `AI_PROVIDER` | Desteklenen: `anthropic` (resmî `@anthropic-ai/sdk`) ve `gemini` (resmî `@google/genai`). Başka değer “desteklenmiyor” olarak raporlanır. |
| `AI_API_KEY` | Anthropic anahtarı (`AI_PROVIDER=anthropic`). Boşsa YZ ekranları “yapılandırılmamış” mesajı gösterir; tüm sınav iş akışları YZ olmadan çalışır. |
| `GEMINI_API_KEY` | Google Gemini anahtarı (`AI_PROVIDER=gemini`). Gemini için `AI_API_KEY` **kullanılmaz**. Anahtar SDK tarafından yalnızca `x-goog-api-key` başlığında gönderilir. |
| `AI_MODEL` | Anthropic için varsayılan `claude-opus-5-5`. **Gemini için zorunludur** (varsayılan yok); ilk çağrıdan önce modelin bu anahtarla erişilebilir olduğu ve metin üretimini (`generateContent`) desteklediği `models.get` ile kontrol edilir (sonuç 10 dk önbellekte). Erişilemeyen model “AI_MODEL_UNAVAILABLE” olarak reddedilir; hiçbir veri gönderilmez. |
| `GEMINI_RETRY_ATTEMPTS`, `GEMINI_RETRY_BASE_MS` | Yalnızca Gemini: geçici hatalarda (503 “high demand”, 500/502/504, bekleme süresi bildirilen 429) toplam deneme sayısı (1–5, varsayılan 3) ve ilk bekleme (varsayılan 2000 ms, sonra ×2, ±%20). `Retry-After` başlığı veya Google `RetryInfo` süresi varsa ona uyulur; tek bekleme 20 sn’yi, toplam bekleme 45 sn’yi aşmaz; zaman aşımı ve kota (bekleme süresi bildirilmeyen 429) yeniden denenmez. **Başka bir modele otomatik geçilmez.** |
| `AI_ENABLED` | `false` ise YZ tümüyle kapalı. |
| `AI_TIMEOUT_MS` | İstek zaman aşımı (varsayılan 120000). |
| `AI_BASE_URL` | **Yalnızca test**: SDK’yı yerel sahte sunucuya yönlendirir. Bu ayar varken tüm YZ çıktıları “Test ortamı — gerçek model değil” olarak etiketlenir. Üretimde boş bırakın. |
| `AI_FALLBACK_ENABLED` | Varsayılan **`false`**. Yalnızca Anthropic’te etkilidir (Gemini’de yedek model yoktur). `true` yapılırsa Anthropic’in sunucu tarafı yedek model özelliği istenir: model bir isteği reddederse sağlayıcı başka (varsayılan yedek) bir modelle yanıt verebilir; bu, ücreti ve davranışı değiştirebilir. Yalnızca yetkili yönetici açmalıdır. |
| `AI_BLOCKED_DATABASES` | Tanımsızsa **`sds,sds_dev`**. Bu adlı veritabanlarına bağlıyken YZ tamamen kapalıdır (gerçek veri kopyası harici hizmete gönderilemez). Üretimde ancak kurumsal KVKK onayından sonra değiştirilmelidir. |

**Canlı Gemini doğrulaması (08.12.2026, yalnızca sentetik veri):** Gerçek Google Gemini API'siyle `AI_MODEL=gemini-3.5-flash-lite` kullanılarak `scripts/gemini-connection-test.ts --schemas` çalıştırıldı:
- model erişimi doğrulandı;
- düz metin üretimi başarılı oldu;
- yapılandırılmış JSON çıktısı alındı ve Zod ile doğrulandı;
- SDS'in **dört YZ çıktı şemasının tamamı** (cevap anahtarı çıkarma, ÖÇ eşleştirme, akademik değerlendirme, açık uçlu puan önerisi) Google tarafından kabul edildi ve yanıtlar doğrulandı.

Gönderilen içerik yalnızca sabit sentetik cümlelerdi; veritabanına bağlanılmadı, öğrenci verisi gönderilmedi, anahtar yazdırılmadı. Aynı gün `gemini-3.8-flash` ve `gemini-3.7-flash` Google tarafında yoğunluk nedeniyle sürekli `503 UNAVAILABLE` döndürdü; `gemini-2.5-flash` listede görünmesine rağmen üretimde 404 verdi. Bu yüzden `.env.example` doğrulanan `gemini-3.5-flash-lite` modelini kullanır. Ayrıntılar: `docs/GEMINI-ENTEGRASYONU.md`.

**Çalışma ilkeleri** (`services/ai/aiService.ts`):

- Anthropic çağrıları `client.beta.messages.parse` ile yapılır. Gemini çağrıları (`services/ai/geminiProvider.ts`) `models.generateContent` ile, `responseMimeType: application/json` ve aynı Zod şemasından üretilen `responseJsonSchema` ile yapılır (Gemini’nin desteklemediği şema anahtarları çıkarılır). Her iki sağlayıcıda da çıktı arka uçta **aynı Zod şemasıyla** tekrar doğrulanır; iş akışları, çıktı biçimleri ve öğretim elemanı onayı sağlayıcıdan bağımsızdır.
- Geçersiz çıktı (JSON değil, şemaya uymuyor, `MAX_TOKENS` ile kesilmiş), model reddi (Anthropic `refusal`; Gemini `SAFETY`, `PROHIBITED_CONTENT`, `promptFeedback.blockReason` …), zaman aşımı, kota/istek sınırı (429), geçersiz anahtar ve erişilemeyen model güvenli Türkçe mesajlara çevrilir; anahtar ve ham sağlayıcı yanıtı hiçbir mesaja yazılmaz; hiçbir kayıt değiştirilmez. 408/429/5xx hatalarında bir kez yeniden denenir.
- **Sunucu tarafı yedek model varsayılan olarak kapalıdır.** Yalnızca `AI_FALLBACK_ENABLED=true` iken isteğe `server-side-fallback-2026-07-01` ve `fallbacks: 'default'` eklenir. Her çağrıda istenen model (`requestedModel`), gerçekten yanıt veren model (`servedModel`) ve yedeğe izin verilip verilmediği (`fallbackEnabled`) kaydedilir; Dekanlık ekranında görünür.
- Her çağrı `AiRequest` koleksiyonuna yazılır: görev, sağlayıcı, istenen ve yanıt veren model, test sunucusu mu, durum, hata, başlangıç/bitiş zamanı, token sayısı, kullanıcı, ders/sınav ve kısa (kişisel veri içermeyen) özet. Dekanlık “Yapay Zekâ ve Veri Koruma” sayfasında görür.
- YZ **resmî notları hiçbir zaman doğrudan değiştirmez**; tüm çıktılar öneri olarak saklanır ve öğretim elemanı kararı gerekir.

**Veri koruma (KVKK):** Dekanlık iki izni yönetir, ikisi de varsayılan olarak **kapalıdır**: (1) harici YZ hizmetine veri gönderimi (soru belgesi, öğrenme çıktıları, kimliksiz toplu istatistikler), (2) açık uçlu öğrenci cevaplarının puan önerisi için gönderimi. Öğrenci adı, numarası ve e-posta adresi gönderilmez: değerlendirmeye yalnızca toplu istatistik gider; cevaplar “Cevap 1…n” olarak, içlerindeki e-posta, 7+ haneli numaralar ve sınıf listesindeki adlar maskelenerek gönderilir.

**İstem enjeksiyonuna karşı:** yüklenen belge ve metinler `<soru_belgesi>…</soru_belgesi>` gibi etiketlerle “yalnızca veri” olarak işaretlenir ve sistem istemi içindeki talimatlara uyulmamasını söyler. Bu bir azaltma önlemidir, mutlak garanti değildir; asıl güvence şema doğrulaması ve insan onayıdır.

**YZ özellikleri:**

| Özellik | Ekran | İnsan kararı |
| ------- | ----- | ------------ |
| Cevap anahtarı çıkarma | “Belgeden Cevap Anahtarı” | Onayla / Düzenle / Reddet / Tekrar Analiz Et |
| Soru–öğrenme çıktısı eşleştirme | `/sinavlar/:id/ogrenme-ciktisi-eslestir` | Kabul Et / Düzenle / Sil (öneri satırı) / Reddet |
| Akademik değerlendirme | Analiz → Değerlendirme | Kabul Et / Düzenle / Kendi Değerlendirmemi Yaz / Reddet |
| Açık uçlu puan önerisi | `/sinavlar/:id/acik-uclu-puanlama` | Kabul Et / Düzenle / Reddet (onaylı rubrik zorunlu) |

**Değerlendirme doğrulaması:** model, metinde kullandığı her sayıyı bir ölçüte bağlamak zorundadır (`ortalama`, `gecmeOrani`, `soruDogruYuzdesi` + soru no, `ciktiBasarisi` + çıktı kodu…). Arka uç her iddiayı hesaplanmış istatistikle karşılaştırır ve metindeki her sayının bir doğrulanmış değere karşılık geldiğini kontrol eder. Tutmayan madde “Doğrulanamadı” olarak işaretlenir ve gerçek değer gösterilir; böyle madde varken “Kabul Et” çalışmaz.

## 10. İstatistik formülleri ve varsayımlar

Tüm resmî hesaplar `services/analysis/analysisService.ts` içindedir; ekran, üç rapor biçimi ve YZ kanıtı **aynı çıktıyı** kullanır.

| Gösterge | Formül |
| -------- | ------ |
| Katılım oranı | sınava giren / sınıf listesindeki öğrenci × 100 |
| Geçme oranı | (puan / maksimum puan × 100) ≥ geçme notu olan öğrenci / sınava giren × 100; geçme notu dersin değerlendirme kuralından |
| Ortalama, medyan, en düşük/yüksek | sınava giren ve puanı olan öğrenciler |
| Standart sapma | popülasyon: √(Σ(x − ortalama)² / n) |
| Başarı dağılımı | puanın maksimuma oranına göre %10’luk aralıklar |
| Harf notu dağılımı | sınav puanı yüzdesinin dersin harf tablosuna göre karşılığı |
| Soru yüzdeleri | doğru / yanlış / boş / geçersiz ÷ soruya ait değerlendirilen öğrenci |
| Madde güçlük (p) | doğru sayısı / değerlendirilen öğrenci (0–1; yüksek = kolay). Açık uçluda ortalama puan / maksimum |
| Madde ayırt edicilik (D) | p(üst %27) − p(alt %27), gruplar toplam puana göre. Değerlendirilen öğrenci sayısı eşik altındaysa (varsayılan 20, Dekanlık değiştirebilir) **“Yetersiz Veri”** |
| Temsili kâğıtlar | puana göre sıralı listede %10, %50, %90 konumları |

Kitapçıklar arası aynı soru **kanonik soru numarasıyla** (A kitapçığı sırası, Kitapçık Soru Eşlemesi) birlikte analiz edilir. İptal edilen sorular soru ve çıktı hesabına katılmaz.

**Eksik kitapçık eşlemesi (Kısmi Analiz):** Notlar her zaman öğrencinin kendi kitapçığının anahtarıyla hesaplanır; eşleme notu değiştirmez. Eşlemesi girilmemiş kitapçıktaki öğrenciler soru ve çıktı analizine katılamaz; bu durumda analiz **“Kısmi Analiz”** olarak işaretlenir ve kapsam gösterilir (ör. “9/18 öğrenci”). Eksik veri hiçbir yerde %0 olarak gösterilmez: bu öğrencilerin çıktı yüzdesi “Hesaplanamadı” olur, öğrenci ayrıntısında ise kendi kitapçık sırasına göre cevap, doğru cevap ve puan görünür. Analiz sayfasındaki “Eşlemeyi Tamamla” bağlantısı cevap anahtarı adımındaki Kitapçık Soru Eşlemesi bölümünü açar. Kaydedilmiş bir eşlemeyi değiştirmek gerekçe ister; her kayıt işlem kaydına ve cevap anahtarı geçmişine yazılır.

## 11. Öğrenme çıktısı hesabı

- Bir soru birden çok çıktıya bağlanabilir: tam olarak bir **birincil** ve isteğe bağlı **ikincil** ilişki; sorunun **payları toplamı 1** olmalıdır (doğrulanır). Pay girilmemiş eski kayıtlarda soru, onu ölçen çıktılar arasında eşit bölünür.
- Çıktı başarısı = Σ öğrenci Σ soru (kazanılan puan × pay) / (öğrenci sayısı × Σ soru (soru puanı × pay)) × 100. Böylece aynı puan iki kez sayılmaz; kontrol olarak “çıktılara dağıtılan toplam puan = çıktıya bağlı soruların toplam puanı” gösterilir.
- Durumlar: **Ölçülmedi** (hiç soru yok), **Kısmi Analiz** (kitapçık eşlemesi eksik; kapsam etiketiyle), **Yetersiz Veri** (öğrenci sayısı eşik altında, varsayılan 5), **Ulaşıldı / Ulaşılmadı** (eşik: sınav bazında veya kurum varsayılanı %60).
- Ekranda her çıktının katkı veren soruları, ilişki türü, payı ve ayrılan puanı listelenir. Her kayıt `LearningOutcomeRevision` olarak sürümlenir (kaynak: MANUEL / AI_ONAYLI).
- Dönem (ders açılışı) düzeyinde çıktı başarısı, tamamlanan sınavlarda çıktıya ayrılan puan × öğrenci sayısı ağırlığıyla birleştirilir.

### Program çıktıları (PÇ) — asgari mimari

- **Sistemde hazır PÇ listesi yoktur.** Resmî PÇ metinleri uydurulmaz. 13 Aralık 2026’dan itibaren ayrı “Program Çıktıları” ekranı menüde yoktur ve eski adresi Bölüm Genel Bakış’a yönlenir. Var olan PÇ listeleri ve ÖÇ→PÇ eşleştirmeleri silinmedi; aşağıdaki API ve MÜDEK raporundaki hesap aynen çalışır. Yeni PÇ verisi yalnızca API ile girilebilir (bölüm başkanı; Dekanlık yalnızca okur; başka bölümün başkanı erişemez).
- `ProgramOutcomeSet`: bölüm başına **sürümlü** PÇ listesi (kod, açıklama, isteğe bağlı yürürlük dönemi, not, kaydeden). Her kayıt yeni bir sürümdür, eski sürümler silinmez.
- `OutcomeContributionMap`: bir Bologna ders tanımının ÖÇ’lerinden PÇ’lere **katkı payları**. Eşleştirme hem dersin **Bologna sürümüne** hem de **PÇ sürümüne** bağlanır ve sürümlenir.
  - Kurallar: payların toplamı her ÖÇ için tam 1’dir; aynı PÇ bir ÖÇ’ye iki kez bağlanamaz; yalnızca o Bologna sürümündeki ÖÇ’ler ve seçilen PÇ sürümündeki kodlar kabul edilir.
- **Hesap:** dersin tamamlanmış sınavlarında her ÖÇ için ölçülen puan (öğrenci ağırlıklı kazanılan ve ölçülen puan, §11 ile aynı motor) paylara bölünür.
  - Formül: PÇ başarısı = Σ (pay × ÖÇ kazanılan puan) / Σ (pay × ÖÇ ölçülen puan) × 100.
  - Kontrol olarak “PÇ’lere dağıtılan puan = ÖÇ’ler için ölçülen puan” gösterilir; **çift sayım yoktur**.
  - Durumlar: Hesaplandı, Ölçülmedi, İlişkilendirilmedi.
  - Her satır izlenebilir: hangi ÖÇ, hangi pay, kaç puan.
- Ders açılışı, kendi Bologna sürümü için yapılmış en yeni eşleştirmeyi kullanır. Yeni bir PÇ sürümü, eski eşleştirmeyi sessizce yeniden yorumlamaz.
- **MÜDEK raporu:** eşleştirme varsa “Program Çıktılarına Katkı (isteğe bağlı)” bölümü eklenir. Yoksa raporda nedenini açıklayan bir not bulunur.
- API: `GET/POST /api/program-outcomes/departments/:departmentId/sets`, `GET/PUT /api/program-outcomes/departments/:departmentId/mappings/:definitionId`, `GET /api/program-outcomes/courses/:courseId/contributions`. Kayıtlar denetim günlüğüne (`PROGRAM_OUTCOMES_SAVED`) yazılır.
- Kapsam dışı: fakülte veya bölüm düzeyinde çok dersli toplu PÇ raporu.

## 12. Dönem değerlendirme kuralları

Ağırlıklar sabit kodlanmaz: **fakülte kuralı** (Dekanlık, yürürlük dönemiyle sürümlü) ve **ders planı** (bölüm başkanı veya sorumlu öğretim elemanı, sürümlü).

- **İki düzey:** grup payları (ör. dönem içi 40, dönem sonu 60) ve grup içi paylar (ör. 70/20/10). Her düzeyde toplam 100 ± 0,01 olmalıdır; bir bileşen yalnızca bir grupta yer alır. Etkin ağırlık = grup payı × grup içi pay / 100 (28 + 8 + 4 + 60).
- **Bileşen puanı** = sınav puanı / en yüksek puan × 100. Tekrarlanan bileşenlerin (kısa sınav, ödev) ortalaması alınır. Planda izin varsa bütünleme finalin yerine geçer.
- **Bonus** ağırlıklı nottan sonra eklenir, üst sınırı plandadır, gerekçesi zorunludur ve toplam 100’ü geçemez.
- Planlanan bir bileşen yoksa notlar **geçici** gösterilir ve kesinleştirilemez. Kesinleşen notlar `TermEvaluation` kaydında sabitlenir; sonraki değişiklik kaydı değiştirmez, “sonradan değişiklik yapıldı” uyarısı çıkar.

## 13. Raporlar

On rapor türü, üç biçim (PDF, Excel, Word). Canlı raporları yalnızca dersin ekibi alır; Bölüm Başkanlığı **gönderilen sürümü** görür.

| Rapor | Kapsam | Kimler |
| ----- | ------ | ------ |
| Sınav Değerlendirme (`SINAV_DEGERLENDIRME`): özet, soru ve çıktı analizi, değerlendirme metni, temsili kâğıtlar | sınav | ders ekibi; gönderilince Bölüm Başkanlığı |
| Sınav Başarı, Soru Analizi, Öğrenme Çıktısı, Öğrenci Sonuçları | sınav | ders ekibi |
| Dönem, İyileştirme, MÜDEK | ders | ders ekibi; dönem raporu gönderilebilir |
| Bölüm özeti | bölüm | bölüm başkanı (yalnızca gönderilen raporlardan) |
| Fakülte raporu | fakülte | Dekanlık (yalnızca bölüm toplamları) |

**Gönderim** (`ReportSubmission`): `TASLAK → GONDERILDI → REVIZYON_ISTENDI → GONDERILDI`. Her gönderim, o günkü değerleri içeren değişmez bir sürümdür. Yalnızca dersin sorumlusu gönderir. Öğrenci kimliklerinin görünüp görünmeyeceğini gönderen seçer.

**Temsili kâğıtlar:** en yüksek, sınıf medyanına en yakın ve en düşük puanlılar; her gruptan 0–20. Eşit puanda öğrenci numarası küçük olan önce gelir, bir öğrenci yalnızca bir grupta yer alır. Taranmış form varsa işaretler taramanın üzerine, yoksa optik kayıttan yeniden çizilen formun üzerine konur.

- Her rapor başlığında Selçuk Üniversitesi, fakülte, bölüm, akademik yıl, dönem, ders adı ve kodu, öğretim elemanı(ları), değerlendirme türü ve üretim tarihi bulunur.
- **Tutarlılık:** tek bir rapor modeli (`services/reports/reportModel.ts`) analiz servisinden üretilir; PDF/XLSX/DOCX ve web önizlemesi bu modeli aynı sayı biçimiyle (tr-TR, en çok 2 ondalık) gösterir. Faz 4 testi, modeldeki her değerin üç dosyada aynen bulunduğunu ve değerlerin web istatistikleriyle eşit olduğunu doğrular.
- Türkçe karakterler PDF’te DejaVu Sans gömülü yazı tipiyle gösterilir.
- **Biçim:** üç biçimde aynı renk düzeni (koyu gri başlıklar, altın çizgi), notlar vurgulu kutuda, tablolarda başlık satırı her sayfada tekrarlanır, satırlar dönüşümlü renkli, sayılar sağa hizalı, sütun genişlikleri içeriğe göre; 8’den fazla sütunlu tablo içeren raporlar yatay sayfa kullanır; PDF ve DOCX’te sayfa numarası (“Sayfa x / y”), XLSX’te sayısal hücreler sayı türünde ve yazdırma ayarı sayfaya sığdırılmış. Kısmi analiz ve ön değerlendirme notları rapor başında yer alır. Biçim değişikliği değerleri etkilemez; arşivlenmiş raporlar model olarak saklandığından değerleri aynı kalır.
- Onaylı akademik değerlendirme sınav ve MÜDEK raporlarına eklenir.
- **Raporu Arşive Kaydet:** o anki model değişmeden saklanır (`ReportArchive`); sonradan indirilen arşiv raporu aynı değerleri verir.

## 14. Arşiv, dönem karşılaştırması, sürekli iyileştirme, soru bankası

- **Arşiv** (`/arsiv`, `/arsiv/:courseId`): dönem listesi; her ders açılışı için Bologna tanım sürümü ve çıktıları, öğretim elemanı/yardımcı atama geçmişi, sınavlar ve kullanılan optik şablon sürümü, cevap anahtarı sürümleri, çıktı eşleştirme sürümleri, kesinleşmiş dönem sonuçları (kural sürümüyle) ve onaylı raporlar. Öğrenci düzeyi sonuçlar yalnızca ders ekibine gösterilir.
- **Dönem Karşılaştırması** (`/dersler/:id/donem-karsilastirmasi`): aynı Bologna tanımının (yoksa ders kodunun) tüm açılışları; dönem ortalaması, geçme oranı, sınav ortalamaları, çıktı başarıları, iyileştirme eylemleri. Değerlendirme kuralı veya Bologna sürümü farklıysa, çıktı tanımı değiştiyse ya da sonuçlar kesinleşmediyse **açıkça not düşülür** ve ilgili çıktı “karşılaştırılamaz” işaretlenir.
- **İyileştirme** (ders sayfasındaki “İyileştirme” sekmesi): tespit edilen sorun, istatistiksel kanıt, ilgili çıktı, planlanan eylem, sorumlu, hedef dönem, durum (Planlandı / Uygulanıyor / Tamamlandı / İptal; geçmişi saklanır) ve izleme sonucu. İzlemede sistem, çıktı ve hedef dönem belirtilmişse iki dönemin ölçümlerini yalnızca karşılaştırılabilirse (aynı çıktı metni) sayısal olarak karşılaştırır. Kayıtlar MÜDEK ve İyileştirme raporlarına girer. Kaydı dersin sorumlu öğretim elemanı oluşturur. **Tamamlandı** veya **İptal** durumuna geçiş en az 5 karakterlik gerekçe ister (arayüz ve arka uç); gerekçe durum geçmişinde ve işlem kaydında saklanır. İzleme karşılaştırmasında ölçümlerden biri kısmi analizse “Kısmi veri” notu eklenir.
- **Soru Bankası** (`/soru-bankasi`): ders, tür, metin, şıklar, cevap, puan, çıktılar, konu; görünürlük **Kişisel / Ders (aynı dersin ekibi) / Bölüm**. Yalnızca sahibi düzenler/siler; Dekanlık kişisel soruları göremez. Onaylanmış sınav sorularından aktarma, kullanım geçmişi ve tamamlanmış sınavlardan gelen doğru yüzdesi, güçlük ve ayırt edicilik istatistikleri. Puan zorunludur ve sayısal olmalıdır (0’dan büyük, en çok 1000; ondalık kabul edilir); kayıtlı sorular “Düzenle” ile güncellenir (eski/yeni değer işlem kaydına yazılır). Açık uçlu soruda rubrik isteğe bağlıdır. Tamamlanmış bir sınavda bankadan soru kullanımı yalnızca kullanım olarak kaydedilir; sınavın içeriği ve notları değişmez.

## 15. İşlem kayıtları, hata kayıtları, geri alma

- **İşlem kayıtları** (`AuditLog`): giriş, çıkış, hatalı giriş, şifre işlemleri ve bütün kritik değişiklikler (kişi, rol, zaman, özet, eski/yeni değer, gerekçe, sonuç). Görünüm role göre daralır: fakülte, bölüm, ders ekibi, kendi işlemleri, teknik. Not ve öğrenci ayrıntısı bölüm ve fakülte görünümünde gizlenir. Kişi, tür, tarih, bölüm ve sonuca göre süzülür; Excel ve CSV olarak iner (`GET /api/audit/logs`, `/api/audit/export`). IP adresi saklanmaz. Tarayıcı penceresini kapatmak çıkış olarak kaydedilemez.
- **Oturum:** “Çıkış Yap” oturumu sunucuda da sonlandırır (`RevokedSession`); şifre değişikliği bütün oturumları kapatır (`tokenVersion`).
- **Hata kayıtları** (`/yonetim/hata-kayitlari`, Bilgi İşlem ve Dekanlık): 5xx hatalar ve 401/403 güvenlik olayları; istek gövdesi ve token saklanmaz; 365 gün sonra otomatik silinir; “Çözüldü” işaretlenebilir.
- **Cevap anahtarı geçmişi** (E3): her kesin değişiklik yeni bir sürümdür (kaynak, gerekçe, kişi, zaman); sürümler arası fark gösterilir.
- **Geri Al** (E2): elle puan, bonus, cevap anahtarı, yardımcı atama/kaldırma, ders açma/kapatma. Düğme yalnızca işlemi geri alma yetkisi olan kullanıcıya gösterilir (ör. yardımcı, yardımcı atama işlemlerinde “Geri Al” görmez; arka uç da 403 döner). Yetki yeniden denetlenir, değer o arada değiştiyse reddedilir (409), aynı işlem iki kez geri alınamaz, geri alma da kaydedilir; kesinleşmiş dönem sonuçları geri alma ile değişmez (uyarı verilir).

## 16. Veritabanı modelleri

Faz 1–3: `User`, `Faculty`, `Department`, `DepartmentHeadAssignment`, `AcademicYear`, `AcademicTerm`, `CourseDefinition`, `CourseDefinitionVersion`, `BolognaImport`, `Course`, `CourseInstructor`, `Exam`, `OpticalTemplate`, `AssessmentPolicy`, `TermEvaluation`, `AuditLog`, `SystemSettings`, `PasswordResetRequest`, `MigrationRecord`.
Faz 4: `ErrorLog`, `AnswerKeyVersion`, `AiRequest`, `QuestionExtraction`, `OmrScan`, `LearningOutcomeRevision`, `OutcomeMappingSuggestion`, `AiEvaluation`, `OpenAnswer`, `ScoreSuggestion`, `ReportArchive`, `ImprovementAction`, `QuestionBankItem`. `Exam` alanlarına `questions`, `outcomeAllocations`, `outcomeThreshold`, açık uçlu soruya `text`/`rubric` eklendi; `SystemSettings`’e `aiPolicy` ve `analysis`.

## 17. Veritabanı migration, yedekleme ve geri yükleme

```bash
npm run db:backup                         # doğrulanmış Extended-JSON yedek (../SDS-TS-backups), mongodump gerekmez
npm run migrate                           # deneme (dry-run): ne değişeceğini gösterir, yazmaz
npm run migrate -- --apply                # önce yedek alır, sonra bekleyen migration'ları uygular
npm run migrate -- --status
npm run db:restore -- --from <klasör> --to <veritabanı> [--replace]
```

- Ana `sds` veritabanına migration uygulamak veya geri yüklemek ayrıca `--i-understand` ister.
- **001** (Faz 3): rolleri eşler, mevcut atamaları SORUMLU yapar, mevcut dersleri eşlenmemiş eski kayıt olarak bırakır (dönem tahmin edilmez), notları yeniden hesaplamaz, optik ayarları ilk şablona, not ayarlarını kurum kuralı sürüm 1’e dönüştürür, iki eski benzersiz indeksi değiştirir.
- **002** (Faz 4): cevap anahtarı olan sınavlar için sürüm 1 kaydını geriye dönük oluşturur; idempotenttir.
- Faz 4 yeni koleksiyonları ve alanları varsayılanlarla eklenir; ek migration gerekmez.
- Geri yükleme denemesi yalnızca ayrı bir veritabanında yapılır (Faz 3 testi yedeği atılacak bir veritabanına geri yükleyip migration’ı orada dener).

## 18. Güvenlik

- JWT (yalnızca imza ve süre; rol her istekte veritabanından okunur), bcrypt, ilk girişte şifre değiştirme, giriş ve şifre sıfırlama için hız sınırı.
- helmet, CORS yalnızca `CLIENT_URL`, Zod ile tüm girişlerin doğrulanması (Mongo operatör enjeksiyonu reddedilir).
- Dosya yükleme: uzantı **ve içerik imzası** kontrolü, boyut sınırları, geçici dosyalar hemen silinir, kalıcı dosyalar (soru belgesi, OMR görüntüleri) statik sunulmaz, yalnızca yetkili API ile indirilir.
- YZ: anahtar yalnızca arka uçta; yanıtlarda, hata mesajlarında, loglarda ve raporlarda bulunmadığı Faz 4 testinde taranır. Çıktı şeması doğrulaması, kanıt doğrulaması, insan onayı, veri minimizasyonu ve anonimleştirme.
- Raporlarda öğrenci kimlikleri yalnızca ders ekibine; diğer rollere toplu/anonim.
- `.env` git’e girmez; `VITE_*` değişkenleri tarayıcıda görünür, buraya sır konmaz.
- `npm audit` (geliştirme bağımlılıkları dahil, 08.12.2026): ön yüz 0 açık. Arka uçta 7 bulgu (2 yüksek, 5 orta) var; hepsi `exceljs@4.4.0` alt bağımlılıklarından (`unzipper`, `archiver`, `glob`) gelir. SDS bu kod yollarını çalıştırmaz (yalnızca `jszip` kullanan `xlsx.load`/`writeBuffer`); ayrıntı ve gerekçe `docs/NPM-AUDIT-DEGERLENDIRMESI.md`. `@google/genai` yeni bulgu getirmez. (01.12.2026: `follow-redirects` 1.16.3 ve `react-router-dom` 7.18.5 yamaları.)
- **Gerçek veri koruması:**
  - Seed `sds` ve `sds_dev` üzerinde çalışmaz: büyük/küçük harf duyarsızdır; `--force` ile bile, `MONGODB_URI` tanımsız olsa bile (varsayılan `sds`) ve veritabanı adı içermeyen URI’lerde reddedilir.
  - Kural `backend/src/scripts/seedGuard.ts` içinde saf bir fonksiyondur ve `npm run test:seed-guard` ile 23 kontrolle doğrulanır. Test gerçek veri içeren hiçbir veritabanına bağlanmaz.
  - YZ, `sds` veya `sds_dev`’e bağlıyken kapalıdır (`AI_BLOCKED_DATABASES`).
- Soru belgesinden çıkarılan görseller statik sunulmaz; yalnızca ders ekibine `Cache-Control: private, no-store` ile gösterilir. Sunucudaki dosya adları yanıtlarda yer almaz. Görseller sınav silinince silinir.

## 19. Ön yüz sayfaları ve REST API

| Sayfa | Yol |
| ----- | --- |
| Herkese açık (oturum gerekmez) | `/` (karşılama; oturum açıksa kişinin ana sayfasına yönlendirir), `/hizli-tur?adim=N`, `/kilavuz` (eski `/roller` buraya yönlenir). Bu sayfalar yalnızca genel bilgi içerir ve akademik API çağırmaz |
| Giriş ve şifre | `/giris`, `/sifremi-unuttum`, `/sifre-degistir` |
| Dersler | `/dersler`, `/dersler/:id` (sekmeler: Sınavlar, Dönem Notu, Raporlar, Ders Ekibi; iyileştirme önerileri Raporlar sekmesindedir, eski `?sekme=iyilestirme` bağlantısı Raporlar’ı açar), `/dersler/:id/donem-karsilastirmasi` |
| Sınav | `/sinavlar/:id?adim=N`, `/cevap-anahtari-kontrolu`, `/optik-tara`, `/ogrenme-ciktisi-eslestir`, `/acik-uclu-puanlama` |
| Sonuçlar | `/sinavlar/:id/analiz` (Genel Başarı, Sorular, Öğrenme Çıktıları, Öğrenciler, Sınav Kâğıtları, Değerlendirme Metni, Rapor) |
| Öğretim elemanı | `/raporlar`, `/soru-bankasi`, `/arsiv`, `/kayitlar` |
| Bölüm Başkanlığı | `/bolum`, `/bolum/raporlar`, `/takip`, `/bologna`, `/dersler`, `/eski-kayitlar` (eski `/program-ciktilari` → `/bolum`) |
| Dekanlık ve Bilgi İşlem | `/yonetim`, `/donemler`, `/bolumler`, `/kullanicilar`, `/degerlendirme-kurallari`, `/optik-sablonlar`, `/fakulte-raporu`, `/islem-kayitlari`, `/fakulteler`, `/hata-kayitlari`, `/ayarlar` (yalnızca Bilgi İşlem: Sistem Ayarları; Dekanlık için Değerlendirme Kuralları’na yönlenir) |

Tüm yanıtlar `{ success, message?, data }`; hatalar `{ success: false, message, code?, errors? }` (Türkçe).

Aralık 2026’da eklenen uç noktalar:

| Alan | Uç noktalar |
| ---- | ----------- |
| Kitapçık | `POST /api/exams/:id/booklets/:code/suggest-mapping` (dosya), `POST /booklets/preview`, `POST /booklets/generate`, `GET /booklets/:code/document`, `PUT /canonical-map` (`deriveKeys`, `bookletCount`) |
| Sınav kâğıtları | `GET /api/exams/:id/papers?high&middle&low&anonymize`, `GET /papers/pdf` |
| Rapor gönderimi | `GET/POST /api/reports/submissions`, `POST /submissions/draft`, `GET /submissions/:id`, `GET /submissions/:id/report?version&format`, `POST /submissions/:id/revision` |
| Optik şablon çizimi | `POST /api/admin/optical-templates/illustration`, `GET /api/admin/optical-templates/:id/form?format=svg\|pdf&version=` |
| Bonus, oturum, kayıt | `PUT /api/courses/:id/term-bonus`, `POST /api/auth/logout`, `GET /api/audit/options\|logs\|export` |

Diğer uç noktalar:

| Alan | Uç noktalar |
| ---- | ----------- |
| YZ | `GET /api/ai/status`, `GET /api/ai/requests` (Dekanlık) |
| Sınav | `GET /api/exams/:id/statistics`; `POST/GET /question-extractions`, `POST /question-extractions/:id/approve\|reject`, `GET /question-extractions/:id/assets/:assetId` (çıkarılan görsel); `GET /omr/form?format=pdf\|png`, `POST/GET /omr/scans`, `GET /omr/scans/:id/image`, `PUT/DELETE /omr/scans/:id`, `POST /omr/import`; `PUT /outcome-allocations`, `GET /outcome-revisions`, `POST/GET /outcome-suggestions`, `POST /outcome-suggestions/:id/decide`; `POST/GET /evaluations`, `POST /evaluations/own`, `POST /evaluations/:id/decide`; `PUT /open-questions/:q/rubric`, `GET/PUT /open-questions/:q/answers`, `POST /open-questions/:q/score-suggestions`, `POST /score-suggestions/:id/decide`; `GET /answer-key-versions` |
| Raporlar | `GET /api/reports/types`, `GET /model?type=&examId\|courseId\|departmentId\|facultyId&termId&anonymize`, `GET /download?...&format=pdf\|xlsx\|docx`, `POST /archive`, `GET /archive`, `GET /archive/:id/download?format=` |
| Arşiv / karşılaştırma | `GET /api/history/terms`, `/offerings/:courseId`, `/comparison/:courseId` |
| İyileştirme | `GET/POST /api/improvements`, `PUT /:id/status`, `POST /:id/follow-up` |
| Soru bankası | `GET/POST /api/question-bank`, `POST /from-exam`, `PUT/DELETE /:id`, `POST /:id/use`, `POST /:id/refresh` |
| Program çıktıları | `GET/POST /api/program-outcomes/departments/:departmentId/sets`, `GET/PUT /departments/:departmentId/mappings/:definitionId`, `GET /courses/:courseId/contributions` |
| Geri alma, geçmiş | `POST /api/audit/:id/undo`, `GET /api/courses/:id/history`, `GET /api/admin/error-logs`, `POST /api/admin/error-logs/:id/resolve` |

## 20. Bilinen kısıtlar

- **Canlı YZ doğrulamasının sınırları:**
  - Gerçek Gemini API'siyle yalnızca **sentetik** bir bağlantı testi yapıldı (`gemini-3.5-flash-lite`: metin üretimi, JSON çıktısı ve dört SDS şeması başarılı).
  - Uygulama içinde gerçek Gemini ile, yalnızca uydurma veriyle doğrulananlar: soru belgesinden anahtar okuma (08.12.2026) ve sınav değerlendirme taslağı (12.12.2026). Çıktı eşleştirme ve açık uçlu puan önerisi yalnızca sahte test sunucusuyla denendi.
  - **Gerçek öğrenci kayıtlarıyla hiçbir YZ testi yapılmadı.** Gerçek veriyle kullanımdan önce kurumsal KVKK onayı ve Dekanlık izni gerekir.
  - Anthropic sağlayıcısı canlı olarak denenmedi (API anahtarı yok).
  - Canlı modellerin çıktı kalitesi, yanıt süresi ve kullanılabilirliği (ör. Google 503 yoğunluğu, model emekliye ayrılması) zamanla değişebilir; model seçimi `npx tsx scripts/gemini-connection-test.ts --schemas` ile yeniden doğrulanmalıdır.
- form görüntülerinden okuma yalnızca sistemin ürettiği optik formu okur; desteklenen ve test edilmeyen biçimler §8’deki tablodadır. **Gerçek telefon fotoğraflarıyla güvenilirlik kanıtlanmamıştır**; yalnızca sentetik bozulmalarla ölçüldü.
- **Soru belgesi okuyucusu:**
  - Görseller, denklemler (doğrusal biçim + LaTeX + özgün OMML), kod girintisi ve tablo hücreleri korunur (§7).
  - Denklemler dizilmiş iki boyutlu matematik olarak değil, doğrusal biçimde gösterilir.
  - EMF/WMF görseller önizlenemez; karmaşık iç içe tablolar yalnızca hücre metni olarak gelir.
  - PDF’te denklem yapısı yoktur.
  - Yalnızca sentetik belgelerle test edildi; gerçek ders belgelerinde sonuç her zaman özgün belgeyle karşılaştırılmalıdır.
  - Metin katmanı olmayan taranmış PDF’lerde sorular ancak YZ ile (izin varsa) okunabilir. **Yerel OCR isteğe bağlıydı;** değerlendirildi ve uygulanmadı (gerekçe: `docs/OCR-DEGERLENDIRME.md`).
  - `.doc` (eski Word) otomatik okunmaz.
- **Program çıktıları:** asgari mimari uygulandı (§11). Resmî PÇ metinleri sistemde yoktur; bölüm başkanı girmelidir. Fakülte/bölüm düzeyinde çok dersli PÇ raporu yoktur.
- **Windows’ta arka plan süreçleri:** `npx tsx …` ile başlatılan bir sunucu durdurulduğunda yalnızca sarmalayıcı süreç kapanabilir, asıl `node` süreci portu tutmaya devam edebilir; aynı porta yeni sunucu “Port … zaten kullanımda” mesajıyla durur. Uzun süreli çalıştırma için `npm run build` + `node dist/server.js` (tek süreç) kullanın.
- “Belgeden Cevap Anahtarı” A kitapçığının anahtarını oluşturur. Diğer kitapçıkların anahtarı, kitapçık yüklenip eşleme onaylanınca A’dan türetilir.
- Açık uçlu öğrenci cevapları sisteme metin olarak girilir (kâğıttan el yazısı okuma yoktur).
- Resmî Bologna API sözleşmesi, kurumsal tek oturum açma ve e-posta gönderimi sistemde yoktur. Selçuk Bologna sitesinden canlı okuma sitenin sayfa yapısına bağlıdır; ulusal kredi sitede yayımlanmaz; sitedeki ders kodları sayısaldır (ör. 3301151), demo verisindeki BIL kodlarıyla eşleşmez.
- **Sayısal giriş:** sayı alanları harf kabul etmez; ondalık nokta veya virgülle girilebilir. Arka uç aynı kuralları bağımsız olarak uygular (doğrudan API çağrıları ve dosya içe aktarmaları dahil).
- Logo: resmî logo dahil değildir; `frontend/public/assets/selcuk-logo.png` olarak eklenebilir.
