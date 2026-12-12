# SDS-TS — Nihai Doğrulama ve Kalite İnceleme Raporu

Tarih: 01.12.2026 · Kapsam: mevcut projenin denetimi ve güvenle giderilebilen sorunların düzeltilmesi (yeniden yazım yok).
Asıl `sds` veritabanı **değiştirilmedi**; tüm işlemler `sds_dev` (salt okuma), `sds_p3_test`, `sds_p4_test`, `sds_e2e_test`, `sds_completion_test`, `sds_seedguard_demo` ve geçici `sds_clean_install` üzerinde yapıldı.

> **Tamamlama çalışması (01.12.2026, ikinci bölüm).** Kodla tamamlanabilen kalan maddeler uygulandı ve test edildi:
> - **Akademik içeriğin korunması:**
>   - DOCX/PDF’teki gerçek görseller yetkili bir uç noktadan PNG olarak gösterilir.
>   - Word denklemleri (OMML) okunabilir doğrusal biçime ve LaTeX’e çevrilir; özgün OMML kaynağı saklanır.
>   - Kod girintisi ve tablo hücre yapısı korunur.
>   - PDF’te görsel, tablo ve kod korunur.
>   - Özgün belge indirilebilir.
> - **Asgari program çıktısı (PÇ) mimarisi:**
>   - Sürümlü PÇ’ler ve ÖÇ→PÇ payları; tanımları bölüm başkanı girer.
>   - Katkı çift sayım olmadan hesaplanır.
>   - MÜDEK raporunda isteğe bağlı bir bölüm vardır.
>   - Arayüz eklendi.
> - **Seed koruması:** test edilebilir mantık ve 23 otomatik test.
> - **OMR:** PDF içindeki PNG/Flate sayfa görüntüleri okunur; HEIC için açık uyarı verilir; biçim tablosu `docs/omr-robustness.md` dosyasındadır.
> - **Yerel OCR:** değerlendirildi ve uygulanmadı; gerekçesi `docs/OCR-DEGERLENDIRME.md` dosyasındadır.
>
> **Sürüm paketi doğrulaması (01.12.2026, temiz kurulum):** teslim edilecek ZIP’in kendisi boş bir klasöre açılıp kuruldu, derlendi, çalıştırıldı ve test edildi. Sonuç: **sentetik verili tam demo için hazır**. Ayrıntı: §9.
>
> Yeni test paketi `test:completion` 71/71 geçti; tüm regresyonlar yeniden çalıştırıldı (toplam **639/639**). Madde madde durum `docs/REQUIREMENTS-CHECKLIST.md` §11’dedir.

---

## 1. Başarısız arka uç görevlerinin incelenmesi (çıkış kodu 4)

| Görev | Günlükteki son durum | Bulgu |
| ----- | -------------------- | ----- |
| `bcpmb0s2y` — 5002 / `sds_dev` (`npx tsx watch`) | 17:20’de dosya değişikliği sonrası yeniden başladı: “MongoDB connected … sds_dev”, “listening on 5002”; ardından hata satırı olmadan “exited with code 4” (17:39) | Uygulama hatası **yok** |
| `bsidi7k29` — 5001 / `sds_p3_test` | Önceki yeniden başlatmalarda 18 kez `EADDRINUSE :::5001`; son yeniden başlatmada “listening on 5001”; ardından hata satırı olmadan “exited with code 4” (17:39) | Uygulama hatası **yok**; port çakışması geçmişi var |
| `bcek6gigb`, `bcj1qibiz`, `buzi1l6xy` — hepsi 5001 / `sds_p3_test` | Her kod değişikliğinde `EADDRINUSE :::5001` ile çöküp izleme kipinde beklediler | Aynı porta **dört ayrı izleme sunucusu** başlatılmıştı |

**Kök neden (kanıta dayalı):**

1. **Çıkış kodu 4 uygulamadan gelmiyor.** `server.ts` yalnızca `exit(0)` (SIGINT/SIGTERM sonrası, “shutting down” yazarak) veya `exit(1)` (başlatma hatası) kullanır; günlüklerde ikisi de yok. İki görev de sağlıklı çalışırken aynı dakikada (17:39, önceki oturumun kesildiği an), hata ya da kapanış mesajı olmadan sonlandı. Bu, **arka plan sürecinin dışarıdan sonlandırılmasıyla** (oturum kapanışı) tutarlıdır. Kodun 4 olarak raporlanması araç tarafındadır; uygulama içinde 4 üreten bir yol yoktur. Bu nedenle bir uygulama başlatma hatası değildir.
2. **Gerçek ama altyapı kaynaklı sorun:** önceki çalışmada aynı porta (5001) dört `tsx watch` sunucusu başlatılmıştı (benim hatam). Her dosya kaydında biri portu alıp diğerleri `EADDRINUSE` ile çöküyordu.
3. **Windows’a özgü ek bulgu (bugün yeniden üretildi):** `npx tsx …` ile başlatılan bir görev durdurulduğunda yalnızca sarmalayıcı süreç kapanıyor, asıl `node` süreci (PID 21960 ve 14992) portu tutmaya devam ediyor. Önceki oturumdaki yinelenen sunucuların kaynağı budur.

**Kontroller:** MongoDB 127.0.0.1:27017 erişilebilir; `sds`, `sds_dev`, `sds_p3_test`, `sds_p4_test` mevcut. `backend/.env` değişmedi (anahtar boş). Bekleyen migration yok.

**Yapılan düzeltmeler:**
- `server.ts`: port doluysa işlenmemiş istisna yerine açık Türkçe mesaj (“Port … zaten kullanımda”) ve `exit(1)`. Elle doğrulandı: ikinci sunucu bu mesajla çıkış kodu 1 verdi.
- Başlangıç günlüğü bağlanılan veritabanı adını yazar.
- Kalıcı sunucular derlenmiş tek süreçle çalıştırılıyor (`node dist/server.js`); yetim süreçler PID ile doğrulanıp durduruldu. Not README §20’de.

**Yeniden başlatma ve doğrulama:** 5001 → `sds_p3_test`, 5002 → `sds_dev`; her portta tek süreç; `/api/health` ikisinde de `database: connected`, günlükte doğru veritabanı adı. Doğrulama sonrası bilinçli durdurmalar “durduruldu” olarak kaydedildi, hata değildir.

## 2. Tam doğrulanan gereksinimler

Matris (`docs/REQUIREMENTS-CHECKLIST.md`): **89 TAMAMLANDI, 8 KISMEN, 1 YAPILMADI** (01.12 tamamlama çalışmasından önce 86 / 11 / 1). Tam doğrulananların başlıcaları:
- **Roller ve erişim:** dört rol, ders/bölüm yalıtımı, yardımcı atama ve anında kaldırma, kurum ve ders kuralı sürümleri, kesinleşmiş sonuçların korunması.
- **Bologna:** dosyadan aktarma, alan düzeyinde karşılaştırma ve onay, sürüm geçmişi, aktif/pasif dersler.
- **Sınav süreci:** altı adım, ÇS/açık uçlu/karma, çoklu kitapçık ve kanonik eşleme, iptal soru, bonus/proje, not geçmişi.
- **Belge ve anahtar:** soru belgesinden okuma ve AI Cevap Anahtarı Kontrolü; YZ önerisi ile belge içeriğinin ayrılması; görsel, denklem (doğrusal + LaTeX + OMML), kod ve tabloların korunması, özgün belge indirme.
- **Optik:** ortak puanlama motoru (TXT = görüntü).
- **Öğrenme ve program çıktıları:** çoklu ÖÇ ve pay; çift sayım yok; sürümlü PÇ ve ÖÇ→PÇ katkısı (bağımsız hesapla doğrulandı), MÜDEK isteğe bağlı PÇ bölümü.
- **Analizler:** sınıf, soru, açık uçlu, ÖÇ, öğrenci, dönem; tek final ve proje ağırlıklı dersler.
- **Raporlar:** 9 rapor × 3 biçim, ekranla aynı değerler.
- **Arşiv ve izleme:** Arşiv, Dönem Karşılaştırması, Sürekli İyileştirme, Soru Bankası.
- **Kayıtlar ve geri alma:** E1/E2/E3.
- **YZ güvenliği:** yedek model varsayılan kapalı, gerçek veri veritabanı engeli, anonimleştirme.
- **Güvenlik ve bütünlük:** sınav silinince kişisel verinin ve çıkarılan soru görsellerinin temizlenmesi, bağımlılık güvenliği, seed koruması (23 test).
- **Kabul kriterleri:** 9/9 otomatik test.

## 3. Kısmen doğrulanan gereksinimler

| Gereksinim | Neden kısmi |
| ---------- | ----------- |
| YZ ile ÖÇ eşleştirme, AI ile Değerlendir, AI Puan Önerisi, taranmış soru belgesi (YZ ile) | Mekanizmalar (şema, kanıt doğrulama, onay, gizlilik) **test sunucusuyla** doğrulandı; **canlı model ile test yapılmadı** |
| AI ile Optik Tara | Sentetik bozulmalarda ve PDF içinde PNG/JPEG sayfalarda %100 doğru, 0 kendinden emin yanlış; **gerçek telefon fotoğrafı, gerçek perspektif ve resmî üniversite formu test edilmedi**; yalnızca sistemin kendi formu; HEIC desteklenmiyor (kod çözücü yok, arayüz uyarır) |
| Bologna aktarımı (2 satır) | Resmî Bologna API’si sağlanmadı; dosyadan aktarma çalışıyor |
| Taranmış soru belgesi (yerel OCR) | İsteğe bağlı; değerlendirildi, güvenilir biçimde test edilemediği için uygulanmadı (`docs/OCR-DEGERLENDIRME.md`) |

## 4. Doğrulanmamış veya dış engelli gereksinimler

- **Canlı YZ:** API anahtarı yok. Hiçbir YZ özelliği canlı model ile doğrulanmış sayılmamalıdır.
- **Kurumsal kimlik doğrulama (SSO):** YAPILMADI; kurumsal servis yok (yönerge “tercih edilir” diyor).
- **Resmî Bologna API sözleşmesi:** yok.
- **Gerçek telefon fotoğraflarıyla OMR ve üniversitenin mevcut basılı formları:** test edilmedi / desteklenmiyor.
- **Yerel OCR:** isteğe bağlı; uygulanmadı (gerekçe `docs/OCR-DEGERLENDIRME.md`).

## 5. Test kanıtları (01.12.2026, son kod)

| Paket | Sonuç |
| ----- | ----- |
| Faz 1 `test:smoke` | 59 / 59 |
| Faz 2 `test:exams` | 94 / 94 |
| Faz 3 `test:phase3` (yedek kopyasında migration dahil) | 130 / 130 |
| Faz 4 `test:phase4` | 187 / 187 |
| Uçtan uca `test:e2e` (26 adım, iki dönem) | 75 / 75 |
| Tamamlama `test:completion` (içerik koruma, PÇ, PDF içinde PNG optik form, görsel temizliği) | 71 / 71 |
| Seed koruması `test:seed-guard` | 23 / 23 |
| **Toplam** | **639 / 639** |
| OMR dayanıklılık ölçümü | 18 durum + PDF kapsayıcı; 17 durumda ve PDF içinde PNG/JPEG sayfalarda %100, kırpılmış formun tamamı incelemeye; kendinden emin yanlış değer 0 |
| Derlemeler | arka uç ve ön yüz başarılı |
| `npm audit` | iki projede 0 açık |
| Tarayıcı | yeni ekranlar açıldı; değerler API ile aynı; konsol hatası yok. 01.12: inceleme ekranında gerçek görsel, denklem + Kaynak (LaTeX/OMML), kod bloğu, tablo; Program Çıktıları sayfası |
| `sds_dev` (salt okuma) | ekran = rapor değerleri; YZ engelli (503) |
| Temiz kurulum | Son ZIP (SHA-256 `74764277…60bf`) ile **yapıldı**: §9 | boş klasörde `npm ci` + iki derleme + `npm audit` (0 açık) + demo seed (`sds_clean_install`) + `node dist/server.js`: sağlık, giriş, YZ durumu doğru; durdurulunca port serbest kaldı; geçici veritabanı ve klasör silindi |
| Seed koruması | 23/23: saf koruma fonksiyonu (tanımsız/boş URI, büyük-küçük harf, sorgu parametresi, `--force`), gerçek seed betiği erişilemeyen port (127.0.0.1:1) ile `sds`/`sds_dev`/`SDS` adlarında bağlantıdan önce reddedildi; sentetik veritabanı hâlâ seed edilebiliyor |

**Gerçek YZ testi ile benzetilmiş YZ yanıtının ayrımı:** yukarıdaki YZ adımlarının tamamı yerel test sunucusuyla çalışır. Uygulama bu yanıtları “Test ortamı — gerçek model değil” olarak işaretler (`testFixture`). Canlı YZ testi sayısı: **0**.

**Raporların doğrulanmış istatistiklerle uyumu:** Faz 4 testi 9 rapor türünün her birinde modeldeki her değerin PDF, XLSX ve DOCX’te aynen bulunduğunu, sınav/soru/ÖÇ raporlarının web istatistiğine eşit olduğunu doğrular. E2E testi aynı kontrolü yeni bölüm verisiyle tekrarlar. `sds_dev` üzerinde rapor = ekran.

## 6. Güvenlik bulguları

| Bulgu | Önem | Durum |
| ----- | ---- | ----- |
| OMR: >~20 soruda dolu cevap daireleri sol alt köşe işareti aramasını kaydırıyor ve cevaplar **inceleme istenmeden yanlış** okunuyordu (40 soruda %57 doğruluk); döndürme ≥5°, uzak çekim, yan/ters çekimde de kendinden emin yanlış değerler | **Yüksek** (yanlış not riski) | **Düzeltildi:** kare bileşen tabanlı 4 köşe işareti, homografi, yön çubuğu, yerel parlaklık; konum bulunamazsa tüm değerler incelemeye. Ölçüm: kendinden emin yanlış 3581 → 0 |
| Sağlayıcı yedek modeli her istekte açıktı (başka model, ek ücret) | Orta | **Düzeltildi:** `AI_FALLBACK_ENABLED` varsayılan kapalı; yanıt veren model ve ayar kaydediliyor |
| Gerçek veri kopyası (`sds_dev`) YZ’ye gönderilebilirdi (yalnızca anahtarın boş olmasına bağlıydı) | Orta | **Düzeltildi:** `AI_BLOCKED_DATABASES` (varsayılan `sds,sds_dev`) |
| `npm run seed -- --force` varsayılan `MONGODB_URI` ile asıl `sds`’yi silebilirdi; `.env.example` varsayılanı `sds` idi | **Yüksek** | **Düzeltildi:** seed `sds`/`sds_dev`’i reddeder (URI verilmese bile); `.env.example` → `sds_demo` |
| `follow-redirects` (yüksek; yalnızca Node.js’te) | Düşük gerçek etki | **Düzeltildi:** 1.16.3 |
| `react-router` (yüksek; SSR ve turbo-stream — bu SPA’da kullanılmıyor) | Düşük gerçek etki | **Düzeltildi:** 7.18.5 |
| Port çakışmasında işlenmemiş istisna | Düşük | **Düzeltildi** |
| Soru okuma sonucunu oluşturma/reddetme yanıtında çıkarılan görsellerin sunucudaki dosya adı (`storedName`) dönüyordu (liste yanıtında gizliydi) | Düşük | **Düzeltildi (01.12, yeni testle bulundu):** tüm yanıtlar `publicExtraction` ile süzülür; test: "image stored as asset… storage name not exposed", "reject response does not expose server storage names either" |
| Faz 3 testinde hocanın örnek sınıf listesinden **iki öğrenci adı** kaynak koda ve test çıktısına yazılmıştı | Orta (KVKK) | **Düzeltildi:** test adsız kontrol ediyor; yeni ZIP’te örnek dosyaların öğrenci satırlarından hiçbir değer yok (35 değer tarandı, 0 eşleşme). Eski `SDS-Selcuk-University-Phase3.zip` onayınızla masaüstünden kaldırıldı (Geri Dönüşüm Kutusu’na taşındı; kutu boşaltılırsa kalıcı olarak silinir). |
| `sds` içeriği | Bilgi | Salt okuma kontrolü: `sds`’deki 136 öğrenci numarası ve 118 adın tamamı projenin kendi sentetik üreticilerinden geliyor (demo verisi); yine de dokunulmadı |
| `sds_dev`’de YZ reddi sırasında 1 hata kaydı (503) yazıldı | Bilgi | Beklenen davranış; `sds` etkilenmedi |

## 7. Üniversite teslimi öncesi kalan işler

1. Canlı YZ doğrulaması: kurumun API anahtarı, KVKK onayı, `AI_PROVIDER`/`AI_API_KEY`; Dekanlık izinleri; yalnızca sentetik veriyle deneme.
2. Gerçek telefon fotoğrafları ve tarayıcı çıktılarıyla OMR denemesi; gerekirse üniversite formu için koordinat şablonu.
3. Asıl `sds` veritabanına migration 001/002: **ayrı onayınızla**, önce yedek alınarak.
4. `SDS-TS-backups` klasöründeki yedekler gerçek veri içerir; güvenli saklanmalı, pakete girmez.
5. İsteğe bağlı / dış: resmî Bologna API adresi, kurumsal SSO, yerel OCR (gerçek taranmış örneklerle).
6. Program çıktıları: bölüm başkanları resmî PÇ metinlerini ve ÖÇ→PÇ paylarını sisteme girmelidir (sistem PÇ uydurmaz).

## 8. Nihai hazır olma değerlendirmesi

Sistem; kimlik doğrulama, akademik yönetim, yetkiler, Bologna (dosya), dersler, optik işleme (TXT ve sistemin formu için görüntü), sınavlar, puanlama, öğrenme çıktıları, istatistik, raporlama, MÜDEK, arşiv ve güvenlik modülleriyle **entegre çalışmaktadır**. 639 otomatik kontrolün tamamı geçmiştir ve 26 adımlık iş akışı iki dönemde kesintisiz doğrulanmıştır.

**Sentetik verili demo ve akademik değerlendirme için hazırdır.** Yönergedeki bazı zorunlu kalemler (canlı YZ doğrulaması, gerçek fotoğraflarla optik okuma) dış bağımlılıklar nedeniyle doğrulanamamıştır. Bu nedenle sistem **“tamamen tamamlandı” olarak ilan edilmemektedir.** Gerçek öğrenci verisiyle üretim kullanımı öncesinde 7. bölümdeki maddeler tamamlanmalıdır.

## 9. Sürüm paketi doğrulaması — temiz kurulum (01.12.2026)

Doğrulanan dosya: `SDS-Selcuk-University-Final.zip`.

- SHA-256: `747642777caffc6a1d48da92dc59f51bebeb73a76c8e7c662ae41d187e2560bf`. Paket oluşturulurken kaydedilen değerle aynı.
- 246 dosya; CRC denetimi hatasız.
- Bu raporu güncellemek için ZIP yeniden oluşturuldu. Yeni pakette yalnızca belge dosyaları farklıdır (aşağıda).

| Adım | Sonuç |
| --- | --- |
| Açma | ZIP, yeni ve boş bir geçici klasöre açıldı (246 dosya). |
| Bağımlılıklar | Arka uç ve ön yüzde `npm ci` başarılı; `npm audit` iki projede **0 açık**. Node 22.20.0, npm 10.9.3. |
| Üretim derlemeleri | Açılan kopyada arka uç (`tsc`) ve ön yüz (`tsc --noEmit && vite build`) başarılı. |
| Yalıtılmış ortam | `.env.example`’dan `.env` oluşturuldu:<br>• veritabanı `sds_release_demo` (sentetik)<br>• rastgele `JWT_SECRET`<br>• `AI_API_KEY` boş<br>`npm run seed` çalıştırıldı (7 kullanıcı, 10 ders, 3 sınav). `sds` / `sds_dev`’e hiç yazılmadı. |
| Çalıştırma | Derlenmiş arka uç `node dist/server.js` (5010) ve derlenmiş ön yüz `vite preview` (5180, `/api` vekili) açılan kopyadan çalıştı. `/api/health`: `database: connected`, bekleyen migration yok. Derin bağlantılar 200 döndü. |
| Giriş ve roller | Dekanlık, bölüm başkanı, öğretim elemanı ve yardımcı rolleri doğru (`DEKANLIK`, `BOLUM_BASKANI`, `OGRETIM_ELEMANI`, `YARDIMCI_OGRETIM_ELEMANI`). Arayüzde bölüm başkanı Dekanlık sayfasında 403 sayfası gördü. Ön yüz vekili üzerinden 12 yetki denetiminin tamamı beklenen sonucu verdi.<br>• Başka ders, başka sınav, başka bölüm ve yönetim uç noktaları: 403.<br>• Oturumsuz istek: 401.<br>• Yetkili istekler: 200.<br>Bölüm başkanının başka bölümün ders açılışlarına isteği, `termId` eksikken 400 (girdi doğrulaması), geçerli `termId` ile 403 döndü. |
| Akademik yönetim | Dekanlık arayüzünde 2026-2027 Bahar dönemi “Taslak”tan “Açık”a alındı; işlem kayda geçti. |
| Bologna dosyadan aktarma | Bölüm başkanı arayüzde `samples/bologna-ornek.xlsx` dosyasını gerçek dosya alanından yükledi.<br>• Alan düzeyinde karşılaştırma gösterildi: 1 yeni, 1 güncellenen, 7 kaynakta yok.<br>• Onaydan sonra BIL301 v2 oldu, BIL465 eklendi; içe aktarma geçmişine “Uygulandı” kaydı düştü. |
| Ders yönetimi | BIL465 dönem için açıldı ve öğretim elemanı atandı (arayüz). |
| Sınav işleme ve not | Öğretim elemanı arayüzde 6 adımın tamamını yürüttü:<br>• Ara Sınav oluşturuldu.<br>• `optik-tek-kitapcik.txt` ve `sinif-listesi.xlsx` yüklendi (40 kayıt, 20 soru).<br>• 20 soruluk cevap anahtarı girildi; 40/40 öğrenci otomatik eşleşti.<br>• Notlar hesaplandı; ÖÇ bağlandı; sınav tamamlandı.<br>**40 notun tamamı**, optik dosyadan bağımsız olarak hesaplanan değerlerle aynı (0 fark). |
| İstatistik | Arayüzdeki değerler bağımsız hesapla aynı: ortalama 65,5; medyan 67,5; standart sapma 20,85 (popülasyon); en düşük 20; en yüksek 100; geçme oranı %75. |
| Raporlar | Sınav Başarı Raporu PDF, XLSX ve DOCX olarak indirildi ve açılan kopyanın kendi ayrıştırıcılarıyla okundu: üç dosyada da 65,5 / 67,5 / 20,85 / 75 ve “Selçuk Üniversitesi” başlığı var. Rapor arayüzden arşive kaydedildi; arşivde 1 kayıt göründü. |
| MÜDEK ve Program Çıktıları | Eşleştirme yokken MÜDEK raporu PÇ bölümü içermedi ve nedenini açıklayan not taşıdı.<br>Bölüm başkanı arayüzde sentetik PÇ sürüm 1’i (2 PÇ) girdi ve BIL465 ÖÇ1’i %70 PÇ1, %30 PÇ2 olarak eşleştirdi. Ardından:<br>• PÇ1 = PÇ2 = 65,5 (= ÖÇ1).<br>• Ölçülen 4000 puan 2800 + 1200 olarak dağıtıldı (çift sayım yok).<br>• MÜDEK raporunda “Program Çıktılarına Katkı (isteğe bağlı)” bölümü göründü. |
| API anahtarı olmadan YZ | YZ durumu “Kullanılamıyor — Yapay zekâ API anahtarı tanımlanmamış (AI_API_KEY)” (`available:false`, `testFixture:false`). “AI ile Değerlendir” düğmesi devre dışı; ekranda “Henüz değerlendirme yok”. YZ istek kaydı boş, uydurma veya benzetilmiş YZ sonucu gösterilmedi. |
| Tarayıcı | Uygulama oturumunda konsol hatası yok. Oturum boyunca yapılan tüm API istekleri 2xx döndü. Derlenmiş ön yüz paketinde sır yok (yalnızca değişken adını anan yardım metni). |
| Paket içeriği | Bulunanlar:<br>• kaynak kod (arka uç 100, ön yüz 99 dosya)<br>• migration 001 ve 002 + çalıştırıcı<br>• 8 test betiği + 2 sentetik test fikstürü<br>• 12 belge ve test sonucu dosyası<br>• sentetik örnek dosyalar<br>• iki `.env.example`<br>Bulunmayanlar: gerçek `.env`, `node_modules`, `dist`, `uploads`, günlük, yedek (`.bson/.gz`). |
| Sır ve gerçek veri taraması | API anahtarı, özel anahtar ve gerçek parola içeren URI bulunmadı. Tek eşleşme, testteki sahte `mongodb+srv://u:p@h/…` adresi. Hocanın örnek dosyalarındaki 35 gerçek değerin hiçbiri pakette yok (xlsx hücreleri dâhil tarandı). |

**Açılan kopyadan çalıştırılan otomatik testler** (sonuçlar `docs/test-results-release-verification.txt`):

| Paket | Sonuç |
| --- | --- |
| Faz 1 smoke | 59 / 59 |
| Faz 2 sınavlar | 94 / 94 |
| Faz 3 | 104 / 104, **2 bölüm bilerek atlandı** |
| Faz 4 | 187 / 187 |
| Uçtan uca (26 adım) | 75 / 75 |
| Tamamlama | 71 / 71 |
| Seed koruması | 23 / 23 |
| **Toplam** | **613 başarılı, 0 hatalı** |
| OMR ölçümü | 17 durumda ve PDF içinde PNG/JPEG sayfalarda %100; kırpılmış form incelemeye gitti; kendinden emin yanlış değer 0 |

Faz 3’te bilerek atlanan iki bölüm “yalnızca sentetik veri” kuralı gereğidir:

- **Hocanın gerçek örnek dosyaları:** `Sinif_Listesi.xlsx` ve `ornek_optik_cikti.txt`.
- **Asıl `sds` yedeğinin kopyası** üzerinde migration denemesi.

Bu iki bölüm aynı gün çalışma klasöründe 130/130 içinde geçmişti, ancak bu sürüm doğrulamasında **çalıştırılmadı**.

**Süreç temizliği:**

- Açılan kopyanın üç sunucusu (5010, 5011, 5180) ve çalışma klasöründeki iki sunucu (5001, 5002) durduruldu.
- Doğrulama sonrasında proje portlarının (5000–5005, 5010, 5011, 5099, 5173, 5174, 5180) hiçbiri dinlenmiyor.
- Projeye ait yetim `node` süreci yok.
- `sds_release_demo` ve `sds_release_p3_test` silindi.

**Son durum:**

- Asıl `sds` değişmedi (salt okuma: 6 koleksiyon, 4 kullanıcı, 5 sınav, 8 ders, `migrations` koleksiyonu yok).
- `sds_dev` yalnızca okundu.
- Kod değişikliği gerekmedi; kurulum, çalıştırma, güvenlik veya zorunlu gereksinimleri etkileyen bir hata bulunmadı.

**Dış kaynak gerektiren ve doğrulanmamış kalanlar:**

- Canlı YZ (API anahtarı yok; canlı model testi sayısı 0).
- Resmî Bologna API’si.
- Kurumsal SSO.
- Gerçek telefon fotoğraflarıyla ve resmî üniversite formuyla optik okuma.

**Karar:** Paket, **sentetik verili tam bir akademik demo için hazırdır**. Gerçek öğrenci verisiyle üretim kullanımı için §7’deki dış doğrulamalar gerekir.

## 10. Teslim öncesi son düzeltme turu (08.12.2026)

Bu turun ayrıntıları ayrı belgelerdedir:
- `docs/TESLIM-ONCESI-SON-RAPOR.md`: madde madde durum raporu.
- `docs/DUZELTMELER-LISTESI.md`: dosya düzeyinde değişiklikler.
- `docs/test-results-final-2026-12-08.txt`: tüm test çıktıları.

Özet:
- Testler en son kodla çalıştırıldı: **698 başarılı, 0 hatalı, 1 bilerek atlanan**. Bu sayıya yeni `npm run test:final-qa` paketinin 66 kontrolü dahildir.
- Testler yalnızca sentetik veritabanlarında çalıştı. `sds`, `sds_dev` ve `sds_demo` değiştirilmedi. `sds_demo` başta ve sonda salt okuma ile sayıldı: 4 sınav, 65 işlem kaydı, 9 kullanıcı, 2 optik şablon.
- **TLS bulgusu:** Selçuk Bologna sitesi sertifika zincirini eksik gönderiyor. Bu yüzden Node yalnızca kendi CA listesiyle bağlanamıyordu (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`). Canlı alma artık Node CA listesini işletim sistemi sertifika deposuyla birlikte kullanıyor. Sertifika doğrulaması kapatılmadı. `NODE_USE_SYSTEM_CA` olmadan 116 ders yaklaşık 17 saniyede önizlemeye geldi.
- **`npm audit`:**
  - mongoose yüksek önemli açığı 8.24.12 ile giderildi.
  - exceljs → archiver → glob zincirinde 6 orta önemli açık kaldı. Düzeltmesi kıran bir sürüm değişikliği gerektiriyor; bu, kabul edilen risk olarak not edildi.
- **Tarayıcıda doğrulananlar:**
  - Dekanlık üst menüsünde tek “Yönetim Paneli”; bölüm başkanında tek “Bölüm Yönetimi”.
  - Bologna canlı içe aktarma önizlemesi.
  - İyileştirme gerekçe penceresi.
  - Soru bankası puan alanı: harf reddedildi, “7,5” kaydedildi.
  - “Kısmi Analiz” uyarısı ve “Eşlemeyi Tamamla” bağlantısı.
- **Temiz kurulum:** `SDS-Selcuk-Universitesi-Bitirme-Projesi-FINAL.zip` boş klasöre açıldı. `npm ci` ve derleme başarılı. Seed ve sağlık kontrolü başarılı. smoke 59/59, sınav iş akışı 94/94, final QA 66/66.

## 11. Google Gemini entegrasyonu (08.12.2026)

İkinci YZ sağlayıcısı olarak Google Gemini (`@google/genai` 2.32.0, `AI_PROVIDER=gemini`) eklendi. Anthropic desteği değişmedi. Geçici hatalar için sınırlı yeniden deneme eklendi (`Retry-After`/`RetryInfo`'ya uyar, otomatik model değişikliği yok).

- **Test sonuçları (08.12.2026, en son kod):** 11 paketin hepsi başarılı. smoke 59, sınav iş akışı 94, Faz 3 123 (+1 bilerek atlanan), Faz 4 Anthropic 187, uçtan uca 75, tamamlama 71, seed koruması 23, final QA 66, **Faz 4 Gemini 187**, **Gemini yapılandırma/hata/yeniden deneme 49** kontrol; OMR kendinden emin yanlış değer 0. Toplam **934 başarılı, 0 hatalı**. Çıktılar: `docs/test-results-gemini-2026-12-08.txt`.
- **Canlı Gemini (gerçek Google API'si, yalnızca sentetik veri):** `gemini-3.5-flash-lite` ile model erişimi, düz metin üretimi, yapılandırılmış JSON ve SDS'in dört YZ çıktı şemasının tamamı başarılı oldu. Veritabanına bağlanılmadı, öğrenci verisi gönderilmedi.
- **Değişmeyen sınırlar:** Gerçek öğrenci kayıtlarıyla hiçbir YZ testi yapılmadı. Uygulama içi YZ akışları gerçek modelle uçtan uca çalıştırılmadı (sahte sunucuyla test edildi). Anthropic canlı denenmedi. Gerçek telefon fotoğraflarıyla OMR, SSO, ulusal kredi ve DOCX'in Word'de açılması da doğrulanmadı.
- Ayrıntılar: `docs/GEMINI-ENTEGRASYONU.md`; bağımlılık bulguları: `docs/NPM-AUDIT-DEGERLENDIRMESI.md`.
