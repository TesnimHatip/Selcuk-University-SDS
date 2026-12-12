# Gereksinim Matrisi: Son Kontroller ve Teslim

Tarih: 12 Aralık 2026. Teslim: 14 Aralık 2026, Pazartesi.

**Kaynaklar:** `PDF-n` = “BMU Proje Son Kontroller ve Teslim Gereksinimleri” belgesinin n. maddesi, `T-n` = aynı belgenin teslim maddeleri, `S` = sözlü değerlendirme kaydı, `İ` = son düzeltme talimatı.

**Durumlar:** `COMPLETED_AND_TESTED` yapıldı ve sınandı; `IMPLEMENTED_NOT_FULLY_TESTED` yapıldı, sınanamayan yanı var; `PARTIALLY_COMPLETED` bir bölümü yapıldı; `BLOCKED` sizin yapmanız gereken bir adıma bağlı; `NOT_COMPLETED` yapılmadı.

**Kanıtlar:** `PT` = `npm run test:professor` (195 denetim), `TA` = tarayıcı akış testi (73 denetim), `ÜK` = üretim kipinde boş kurulum testi (19 denetim). Ayrıntılar: [TEST-SONUCLARI-2026-12-12.md](TEST-SONUCLARI-2026-12-12.md).

## Özet

| Durum | Sayı |
| --- | --- |
| COMPLETED_AND_TESTED | 31 |
| IMPLEMENTED_NOT_FULLY_TESTED | 3 |
| PARTIALLY_COMPLETED | 0 |
| BLOCKED | 4 |
| NOT_COMPLETED | 0 |

## Teknik maddeler

| No | İstenen | Kaynak | Önceki durum | Yapılan | Başlıca dosyalar | Durum | Test | Sonuç ve kanıt | Sınır |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| G01 | Dekanlık yalnızca kendi fakültesini yönetir | PDF-1, S | Fakülte sınırı yoktu | Hesaba fakülte bağlandı, her sorgu fakülteyle süzülüyor | `services/scopeService.ts`, `models/User.ts` | COMPLETED_AND_TESTED | PT: ikinci fakülte dekanıyla 10+ yasak istek | Hepsi 403 | Çok fakültede akademik takvim ortaktır |
| G02 | Bölüm başkanı kendi bölümü; ders eşleştirme ona ait | PDF-1, S | Eşleştirmeyi Dekanlık yapıyordu | Ders açma, görevlendirme ve eski kayıtlar Bölüm Başkanlığına geçti | `pages/department/*`, `controllers/adminController.ts` | COMPLETED_AND_TESTED | PT, TA | Başka bölüm ve Dekanlık denemeleri 403 | |
| G03 | Başkan ile öğretim elemanı arası düğme | S | Tek ekranda karışıktı | Üst çubukta “Bölüm Yönetimi / Öğretim Elemanı” | `layout/navigation.ts`, `AppLayout.tsx` | COMPLETED_AND_TESTED | TA | Menü değişiyor, yetki değişmiyor | |
| G04 | Yardımcı yalnızca atandığı derste, aynı sınav işlemleri | PDF-1, S | Kısmen vardı | Sınav işlemlerinin tamamı açık; gönderme, kesinleştirme, silme, atama sorumluda | `middleware/courseAccess.ts` | COMPLETED_AND_TESTED | PT, TA | Görev kalkınca erişim hemen 403 | |
| G05 | İsteğe bağlı Bilgi İşlem rolü | PDF-12 | Yoktu | Fakülte ve Dekanlık hesabı açar, hata kayıtlarını görür | `utils/constants.ts`, `pages/admin/OrgPages.tsx` | COMPLETED_AND_TESTED | PT, TA | Akademik veri 403 | |
| G06 | Rastgele ilk şifre, ilk girişte değişim, tahmin edilemez | PDF-2 | Örnek verilerde kalıplı şifre vardı | Her hesaba ayrı rastgele şifre; bir kez gösterilir, yalnızca özeti saklanır | `utils/password.ts`, `scripts/seed.ts` | COMPLETED_AND_TESTED | PT, TA, ÜK | Değişmeden başka sayfa açılmıyor | E-posta ile gönderim yok; kişiye ayrıca iletilir |
| G07 | Kitapçık PDF/Word; anahtar işaretli cevaptan, elle veya optikten; onay | PDF-3, S | Cevabı yapay zekâ çözüyordu | Kalın, vurgulu, arka planlı, ✓ veya “Cevap: B” okunuyor; yapay zekâya çözdürme ayrı ve isteğe bağlı | `services/files/answerMarks.ts`, `AnswerKeyReviewPage.tsx` | COMPLETED_AND_TESTED | PT: 4 Word ve 3 PDF işaretleme biçimi; TA | 10/10 cevap doğru; belirsizler boş bırakıldı | PDF’te yalnızca yazı rengi algılanmaz |
| G08 | Yapay zekâ ücretsiz kotayla, anahtar kodda değil, kapalıyken elle | PDF-4 | Vardı | Ekranlar yapay zekâsız kullanıma göre düzenlendi, kapalıyken düğmeler gizli | `services/ai/*`, `AiSettingsPage.tsx` | COMPLETED_AND_TESTED | `test:gemini` 49; bugün gerçek Gemini ile değerlendirme taslağı | Anahtar depoda yok; geçmiş tarandı | Çıktı eşleme ve açık uçlu puan önerisi yalnızca sahte sunucuyla denendi |
| G09 | Bologna: kod, ad, dönem, tür, çıktı, öğretim elemanı; güncelleme denetimi | PDF-5 | Vardı | Korundu; eşleme bölüm başkanında | `services/bologna/*` | COMPLETED_AND_TESTED | Bugün canlı siteden alındı (14 sn); ÜK: dosyadan | Onaysız değişiklik uygulanmıyor | Ulusal kredi sitede yok, boş kalır; öğretim elemanı olarak sitedeki koordinatör gelir |
| G10 | En yüksek, orta, en düşük kâğıtlar; sayı seçilir; indirilir | PDF-6, S | Yalnızca öğrenci adı seçiliyordu | Optik form üzerinde yeşil/kırmızı, puan sağ üstte, ad ve numara; PDF ve yazdırma | `services/analysis/paperService.ts`, `PapersPanel.tsx` | COMPLETED_AND_TESTED | PT: her renkli işaret ayrı denetlendi; TA | Seçim her seferinde aynı, kimse iki kez çıkmıyor | Okuyucu dosyasında özgün kâğıt görüntüsü olmadığından form yeniden çizilir; taranmış formda özgün görüntü kullanılır |
| G11 | Dönem içi %40 (70/20/10) ve dönem sonu %60; bonus ayrı ve sınırlı | PDF-7 | Tek düzeyli ağırlık | İki düzeyli plan, görünür hesap, gerekçeli bonus | `services/policyService.ts`, `termEvaluationService.ts`, `PlanEditor.tsx` | COMPLETED_AND_TESTED | PT: bağımsız hesapla karşılaştırma; 100 etmeyen plan reddi | 28 + 8 + 4 + 60 doğrulandı | |
| G12 | Kayıtlar: giriş, çıkış, işlemler; süzme, indirme, hiyerarşi | PDF-8, S | Giriş/çıkış ve indirme yoktu | Role göre kapsam, süzme, Excel ve CSV | `services/auditService.ts`, `auditQueryService.ts` | COMPLETED_AND_TESTED | PT, TA | Not ayrıntısı üst rollerde gizli | Tarayıcıyı kapatmak çıkış sayılamaz; IP saklanmaz |
| G13 | A, B, C, D…: soru **ve** şık sırası | PDF-9, S | Yalnızca soru sırası | Şık eşleme, belgeden öneri, kitapçık üretme, Word çıktısı | `services/exams/bookletService.ts`, `CanonicalMapPanel.tsx` | COMPLETED_AND_TESTED | PT: 3 ve 4 kitapçık, 28 öğrenci bağımsız hesap; TA | Bütün puanlar eşit | Taranmış kitapçıkta eşleme elle girilir |
| G14 | Genel değerlendirme: yapay zekâ taslağı düzenlenir veya kendi metni | PDF-10 | Vardı | Kendi metni yazma öne alındı, kanıt değerleri Türkçe | `EvaluationPanel.tsx` | COMPLETED_AND_TESTED | TA; gerçek Gemini taslağı | Sayıları tutmayan ifade “doğrulanamadı” olur, kabul edilemez | |
| G15 | Rapor ancak “Bölüm Başkanlığına Gönder” ile görünür; taslak, gönderildi, revizyon | PDF-11, S | Başkan canlı raporu görüyordu | Değişmez sürümler, revizyon nedeni, geçmiş | `services/reports/submissionService.ts` | COMPLETED_AND_TESTED | PT, TA | Taslak ve başka bölüm 403 | |
| G16 | Önizlemeli optik form şablonu | S | Yalnızca sayı alanları | Yanında anlık form çizimi, sütun cetveli, örnek dosya denemesi, çakışma engeli | `services/templateFormService.ts`, `OpticalTemplatesPage.tsx` | COMPLETED_AND_TESTED | PT, TA | Çizim alan değerleriyle birebir | Çizim temsilidir |
| G17 | Okunamayan numara, çift kayıt, bilinmeyen kitapçık | PDF-9, İ | Vardı | Tanımsız kitapçık “kontrol gerekli” oldu | `services/exams/matching.ts` | COMPLETED_AND_TESTED | PT, TA | Çözülmeden sonraki adım kapalı | |
| G18 | “Sürekli İyileştirme” ayrı menü olmasın | S | Ayrı sayfaydı | Ders sayfasında sekme; raporlara girer | `ImprovementPanel.tsx` | COMPLETED_AND_TESTED | TA | Eski adres derslere yönlenir | |
| G19 | Gereksiz öğelerin kaldırılması | S | Çift menüler, uzun açıklamalar | Rol başına tek menü, kısa metinler, 7 eski sayfa kaldırıldı | `App.tsx`, `navigation.ts` | COMPLETED_AND_TESTED | Bütün sayfalar açıldı | İşlev kaybı yok; eski testler geçiyor | |
| G20 | Soru güvenliği | S, İ | Vardı | Soru belgesi yalnızca ders ekibinde; dışarı gönderim ayrı onay ister | `exams` yolları | COMPLETED_AND_TESTED | PT | Dekan, başkan, diğer hocalar 403 | |

## Arayüz

| No | İstenen | Kaynak | Yapılan | Durum | Test | Sonuç | Sınır |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | Sarı, beyaz, koyu gri düzen; sade ve tutarlı ekranlar | İ, S | Bütün sayfalar ortak bileşenlerle yenilendi; yeni kütüphane eklenmedi | COMPLETED_AND_TESTED | 5 rol, 72 sayfa her üç genişlikte açıldı, görüntüleri incelendi | Konsol hatası yok | Resmî logo yok; nötr “SÜ” işareti kullanılıyor |
| A02 | Bilgisayar, tablet, telefon | İ | Taşmalar giderildi | COMPLETED_AND_TESTED | 1440, 820 ve 390 piksel | Yatay kayma yok; geniş tablolar kendi içinde kayar | Gerçek telefonda denenmedi |
| A03 | Role özel hızlı tur: başlat, atla, çık, yeniden başlat | S, İ | Menü üzerinde adım adım tur | COMPLETED_AND_TESTED | TA | Bir kez önerilir, Yardım’dan yeniden açılır | |
| A04 | Erişilebilirlik: klavye, etiket, odak | İ | Etiketler, odak, Esc, kontrast | IMPLEMENTED_NOT_FULLY_TESTED | Testler öğeleri erişilebilir adlarıyla buluyor | Temel kullanım tamam | Ekran okuyucuyla denenmedi |

## Teslim maddeleri

| No | İstenen | Kaynak | Yapılan | Durum | Kanıt | Kalan |
| --- | --- | --- | --- | --- | --- | --- |
| D01 | GitHub deposu ve README | T-1 | Yerel depo, yeni README, gizli bilgi taraması, temiz kopyadan derleme | BLOCKED | 636 nesne tarandı, gerçek anahtar yok; temiz derleme hatasız | Depoyu açıp `git push` yapmanız |
| D02 | Çalışan canlı adres | T-2 | Tek hizmetli yapı, `render.yaml`, adım adım rehber; üretim kipi yerelde denendi | BLOCKED | ÜK 19/19, TA 73/73 üretim derlemesinde | Render ve Atlas hesapları |
| D03 | Düzeltme açıklaması | T-3 | `PROFESOR-DUZELTME-SON-RAPORU.md` | COMPLETED_AND_TESTED | Belge | |
| D04 | 3–5 dakikalık sesli video | T-4 | Gerçek ekran kaydı, Türkçe anlatım, altyazı, 4 dk 15 sn | COMPLETED_AND_TESTED | Dosya açılıp ses ve kareler denetlendi | Anlatım bilgisayar sesidir |
| D05 | Videonun paylaşım bağlantısı | T-4 | Dosya hazır | BLOCKED | | Google Drive’a yüklemeniz |
| D06 | Rol bazlı resimli kılavuzlar | T-5 | 5 rol, PDF ve Word, yeni ekran görüntüleriyle | COMPLETED_AND_TESTED | Word dosyaları Microsoft Word 16 ile açıldı (toplam 70 sayfa) | |
| D07 | Örnek verisiz temiz sistem | T-6 | `setup:production`; ders ve öğrenci eklemez | COMPLETED_AND_TESTED | ÜK | Canlıda çalıştırmanız |
| D08 | İlk yönetici hesapları | T-7 | Dekanlık ve bölüm başkanı, ilk girişte şifre değişimi | COMPLETED_AND_TESTED | ÜK | |
| D09 | Sekiz maddelik teslim e-postası | T-8 | `TESLIM-EPOSTASI.md` taslağı | BLOCKED | Bağlantı yerleri boş | Bağlantıları ekleyip sizin göndermeniz |
| D10 | Son teslim paketi | İ | ZIP, temiz kurulum ve SHA-256 | COMPLETED_AND_TESTED | Önceki paket değişmeden duruyor | |
| D11 | Kalıcı dosyalar, uyku süresi gibi sınırların yazılması | İ | Rehberde tablo | IMPLEMENTED_NOT_FULLY_TESTED | Resmî sayfalar okundu | Gerçek sunucuda ölçülmedi |
| D12 | Yeni ve eski testlerin çalışması | İ | 12 test grubu | COMPLETED_AND_TESTED | 1140 geçti, 0 kaldı, 1 atlandı | Atlanan test eski yedek dosyası ister |
| D13 | Linux sunucuda kâğıt çizimlerinin yazı tipi | İ | Yazı tipi projeyle geliyor (`fonts.conf`) | IMPLEMENTED_NOT_FULLY_TESTED | Windows’ta doğru | Yayından sonra Word raporuyla kontrol edilecek |
| D14 | Güvenlik uyarıları | İ | Veritabanı sürücüsündeki iki yeni açık sürüm yükseltilerek kapatıldı | COMPLETED_AND_TESTED | Yükseltmeden sonra bütün testler | Excel kitaplığının alt bağımlılıklarında 7 uyarı; açık kod yolu kullanılmıyor |
