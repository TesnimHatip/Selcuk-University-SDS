# Yalıtılmış Yapay Zekâ (Gemini) Demo Ortamı

Bu ortam, SDS'in gerçek Google Gemini özelliklerini **yalnızca kurgusal verilerle** göstermek için hazırlandı. Aynı uygulama kodunu kullanır; yalnızca veritabanı ve portları farklıdır.

| | Normal SDS demo | YZ demo |
| --- | --- | --- |
| Adres | **http://localhost:5173** | **http://localhost:5180** |
| Arka uç | http://localhost:5000/api | http://localhost:5010/api |
| Veritabanı | `sds_demo` (`backend/.env`) | `sds_ai_demo` (yalnızca kurgusal veri) |
| Yapay zekâ | Kapalı (`AI_BLOCKED_DATABASES=sds,sds_dev,sds_demo`) | Açık (Gemini, `gemini-3.5-flash-lite`) |

## Ayrım nasıl sağlanıyor

- İki ortamın arka uçları ayrı süreçlerdir.
  - YZ demo arka ucu yalnızca şu ayarları komut satırından alır: `MONGODB_URI=…/sds_ai_demo`, `PORT=5010`, `CLIENT_URL=http://localhost:5180`, `UPLOAD_DIR=backend/uploads/ai-demo`.
  - Gemini sağlayıcısı, modeli ve anahtarı `backend/.env` dosyasından okunur. Anahtar hiçbir betikte yazılı değildir ve yazdırılmaz.
- `AI_BLOCKED_DATABASES` değiştirilmedi. `sds`, `sds_dev` ve `sds_demo`'da YZ kapalı kalır.
- YZ demo ön yüzü (5180) istekleri yalnızca 5010'a yönlendirir (`VITE_PROXY_TARGET`). Oturumlar tarayıcıda adrese göre ayrıdır.
- Dekanlık izni yalnızca `sds_ai_demo` içinde verildi: "Harici yapay zekâ hizmetine veri gönderilmesine izin ver" açık. "Açık uçlu öğrenci cevaplarının gönderilmesi" izni **kapalı** bırakıldı.

## Demo verisi

- `sds_ai_demo`, projenin kendi seed betiğiyle oluşturuldu (`npm run seed`; yeni veritabanı olduğu için `--force` kullanılmadı). Kurgusal fakülte, kullanıcılar, dersler ve sınavlar içerir.
- Öğretim elemanı hesabı: `ayse.yilmaz@selcuk.edu.tr`. 12.12.2026’dan sonra yapılan kurulumlarda şifreler rastgele üretilir ve `ILK-GIRIS-BILGILERI-<veritabanı>.txt` dosyasına yazılır; önceki kurulumdaki şifreler değişmez.
- YZ demosu için oluşturulan sınav: **BIL301 Veri Yapıları ve Algoritmalar — Final** (çoktan seçmeli, tek kitapçık, 20 soru, 40 kurgusal öğrenci). Dosyaları:
  - `samples/sinif-listesi.xlsx` (sentetik sınıf listesi)
  - `samples/optik-tek-kitapcik.txt` (sentetik optik okuyucu dosyası)
  - `samples/ai-demo/BIL301-YZ-demo-soru-kitapcigi.docx` (kurgusal soru kitapçığı). 1–10. soruların cevabı belgede yazılıdır; 11–20. soruların cevabı yazılı değildir, YZ'nin önermesi beklenir.

## Doğrulanan akış (08.12.2026)

**Tarayıcıda yapılan gerçek işlemler:**
1. Dekanlık, 5180'de "Yapay Zekâ ve Veri Koruma" (yeni adı “Yapay Zekâ ve Analiz”) sayfasında harici YZ iznini açtı. Durum "Kullanılabilir — gemini / gemini-3.5-flash-lite" oldu.
2. Öğretim elemanı Final sınavını oluşturdu. Optik dosya, sınıf listesi ve soru belgesi sınavın yükleme alanlarından yüklendi.
   - Sonuç: 40 optik kayıt, 40 öğrenci, soru belgesi "Yüklendi".
   - Not: Gömülü test tarayıcısı işletim sisteminin dosya seçme penceresini açamadığı için dosyalar sayfanın dosya alanına program aracılığıyla verildi. Yükleme ve doğrulama uygulamanın normal kodundan geçti.
3. "AI Cevap Anahtarı Kontrolü" sayfasında **"Tekrar Analiz Et (Yapay Zekâ)" gerçek Gemini'ye istek gönderdi**: "20 soru okundu", yöntem "Belge metni + yapay zekâ".
   - 1–10. sorular "Belgeden" olarak işaretlendi.
   - 11–20. sorular "Yapay zekâ önerisi" olarak geldi. Gemini'nin 10 önerisinin 10'u doğru.
4. **Öğretmen onayı zorunlu:**
   - YZ önerileri "Kontrol ettim" ile işaretlenmeden "Onayla" pasif kaldı ve "10 soru henüz kontrol edilmedi" uyarısı göründü.
   - Bu sırada sınavın cevap anahtarı boştu.
   - İlk onay denemesi, 1. adım tamamlanmadığı için "Bu adıma geçmeden önce önceki adımları tamamlamalısınız" uyarısıyla reddedildi. Bu, sihirbazın sıra korumasıdır.
   - Öğretmen tüm önerileri kontrol edip onaylayınca "Cevap anahtarı onaylandı (sürüm 1)" mesajı geldi. Anahtar geçmişine kaynak "AI_ONAYLI", onaylayan "Ayşe Yılmaz" olarak yazıldı.
5. Sınav tamamlandı:
   - 40/40 eşleşme;
   - ortalama 65,5, medyan 67,5, geçme oranı %75;
   - ÖÇ1 %65,94, ÖÇ2 %67, ÖÇ3 %63,93; üçü de "Ulaşıldı".

**Gönderilen veri:** YZ istek kaydında tek bir gerçek istek var.
- Görev `CEVAP_ANAHTARI`, model `gemini-3.5-flash-lite`, `testFixture: false`.
- 1815 girdi token, 4960 çıktı token.
- Gönderilen içerik yalnızca kurgusal soru belgesinin metniydi. Öğretim elemanının adı maskelendi; sınıf listesi ve optik kayıtlar gönderilmedi.
- `sds`, `sds_dev` ve `sds_demo`'da kayıt sayıları değişmedi; YZ istek kaydı 0.

## Yeni bir bilgisayarda kurulum (yalnızca sentetik veri)

Gereksinimler: Node.js 20+, yerelde çalışan MongoDB (`mongodb://127.0.0.1:27017`). İsteğe bağlı olarak kişisel bir Google AI Studio Gemini API anahtarı. Anahtar olmadan da her şey çalışır; yalnızca YZ özellikleri “Kullanılamıyor” görünür.

Aşağıdaki komutlarda `<PROJE>`, ZIP'in açıldığı klasördür (ör. `C:\Teslim\SDS-Selcuk-Universitesi-Bitirme-Projesi`). Başlatma betikleri kendi konumlarını kullanır; klasör herhangi bir yerde olabilir.

1. **Kurulum ve derleme:**
   ```powershell
   cd <PROJE>\backend; npm ci; npm run build
   cd <PROJE>\frontend; npm ci
   ```
2. **`backend\.env` oluşturun:**
   ```powershell
   cd <PROJE>\backend; Copy-Item .env.example .env; notepad .env
   ```
   - `JWT_SECRET` değerini uzun ve rastgele bir değerle değiştirin: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
   - YZ demosu için `GEMINI_API_KEY=` satırına kendi anahtarınızı yazın. `AI_PROVIDER=gemini` ve `AI_MODEL=gemini-3.5-flash-lite` örnekte hazırdır.
   - Gizlilik sınırı için `AI_BLOCKED_DATABASES=sds,sds_dev,sds_demo` yazın. Normal demo veritabanı da YZ'ye kapalı olur.
   - `MONGODB_URI` normal demo içindir (`…/sds_demo`). YZ demosu bu ayarı kullanmaz.
3. **Normal demo verisi** (`sds_demo`, bu bilgisayarda yoksa):
   ```powershell
   cd <PROJE>\backend; $env:MONGODB_URI="mongodb://127.0.0.1:27017/sds_demo"; npm run seed; Remove-Item Env:MONGODB_URI
   ```
4. **YZ demo verisi** (`sds_ai_demo`, tamamen kurgusal):
   ```powershell
   cd <PROJE>\backend; $env:MONGODB_URI="mongodb://127.0.0.1:27017/sds_ai_demo"; npm run seed; Remove-Item Env:MONGODB_URI
   ```
   Seed, kullanıcısı olan bir veritabanında `--force` olmadan çalışmaz. `sds` ve `sds_dev` adlarında hiç çalışmaz.
5. **Gemini bağlantısını güvenle deneyin** (yalnızca sentetik cümleler, veritabanı yok, anahtar yazdırılmaz):
   ```powershell
   cd <PROJE>\backend; npx tsx scripts/gemini-connection-test.ts --schemas
   ```
6. **İki ortamı başlatın** (aşağıdaki bölüm).
7. **YZ demosunu hazırlayın** (http://localhost:5180):
   - Dekanlık hesabıyla girin → **Yapay Zekâ ve Analiz**. Yalnızca “Harici yapay zekâ hizmetine veri gönderilmesine izin ver” seçeneğini açın → **Kaydet**. Öğrenci cevapları seçeneği kapalı kalsın.
   - Öğretim elemanı hesabıyla girin (`ayse.yilmaz@selcuk.edu.tr`, şifre `ILK-GIRIS-BILGILERI-sds_ai_demo.txt` dosyasında) → **Derslerim → BIL301 → Final → Çoktan Seçmeli**.
   - 1. adımda şu dosyaları yükleyin:
     - `samples\optik-tek-kitapcik.txt` (optik okuyucu dosyası)
     - `samples\sinif-listesi.xlsx` (sınıf listesi)
     - `samples\ai-demo\BIL301-YZ-demo-soru-kitapcigi.docx` (soru dosyası)

     Ardından **İleri**'ye basın.
   - 2. adımda **Belgeden Oku → Yapay Zekâ ile Kontrol Et**. Açılan pencerede “Cevabı bulunmayan soruları çözüp öneri de versin” kutusunu işaretleyip **Belgeyi Gönder** deyin.
     - 11–20. sorular “Yapay zekânın çözümü” olarak gelir.
     - Her birini kontrol edip “Doğru” kutusunu işaretleyin → **Anahtarı Onayla**.
     - Doğru anahtar `samples\CEVAP-ANAHTARLARI.txt` dosyasındaki “optik-tek-kitapcik.txt” satırındadır.
   - 3–5. adımları tamamlayın. Öğrenme çıktıları için “Bologna’dan Getir”, ardından soru eşlemesi → **Kaydet ve Sonuçları Gör**.

## İki ortamı başlatma (her açılışta)

MongoDB'nin çalıştığından emin olun. PowerShell'de proje klasöründe:

```powershell
cd <PROJE>
powershell -ExecutionPolicy Bypass -File .\baslat-sds.ps1       # normal SDS → http://localhost:5173 (arka uç 5000, .env veritabanı)
powershell -ExecutionPolicy Bypass -File .\baslat-yz-demo.ps1   # YZ demo    → http://localhost:5180 (arka uç 5010, sds_ai_demo)
```

Her betik iki ayrı PowerShell penceresi açar: arka uç ve ön yüz. Port zaten kullanılıyorsa o parçayı yeniden başlatmaz. Durdurmak için ilgili pencerede `Ctrl+C`. `backend\dist` yoksa betik önce derlemenizi ister.

Betik kullanmadan, elle (dört ayrı pencerede, `<PROJE>` yerine kendi klasörünüz):

```powershell
# 1) Normal SDS arka uç (.env içindeki veritabanı, ör. sds_demo)
cd <PROJE>\backend; node dist/server.js
# 2) Normal SDS ön yüz
cd <PROJE>\frontend; npx vite --port 5173 --strictPort
# 3) YZ demo arka uç (sds_ai_demo)
cd <PROJE>\backend; $env:MONGODB_URI="mongodb://127.0.0.1:27017/sds_ai_demo"; $env:PORT="5010"; $env:CLIENT_URL="http://localhost:5180"; $env:UPLOAD_DIR="<PROJE>\backend\uploads\ai-demo"; node dist/server.js
# 4) YZ demo ön yüz
cd <PROJE>\frontend; $env:VITE_PROXY_TARGET="http://localhost:5010"; npx vite --port 5180 --strictPort
```

## Ortamlar arasında geçiş

- Normal SDS demosu için **http://localhost:5173**, YZ demosu için **http://localhost:5180** adresini açın. İkisi aynı anda açık olabilir; oturumlar adrese göre ayrıdır ve birbirini etkilemez.
- YZ demosunda: öğretim elemanı hesabıyla **Derslerim → BIL301 → Final**.
  - “Tekrar Analiz Et (Yapay Zekâ)” her basıldığında Gemini'ye bir istek gönderir.
  - Onaylanmış anahtar yeniden değiştirilirse gerekçe istenir.
- YZ demosunu sıfırlamak gerekirse **yalnızca** bu veritabanı için:
  ```powershell
  cd <PROJE>\backend; $env:MONGODB_URI="mongodb://127.0.0.1:27017/sds_ai_demo"; npm run seed -- --force; Remove-Item Env:MONGODB_URI
  ```
  **Bu komutu başka bir veritabanı adıyla çalıştırmayın**; `--force` o veritabanındaki SDS verisini siler.

## Sınırlar

- Gerçek öğrenci verisiyle YZ kullanılmadı; bu ortam yalnızca kurgusal veri içindir.
- YZ önerileri doğru olsa bile her zaman öğretim elemanı kontrolü gerekir. Uygulama da onaysız kayda izin vermez.
- Google tarafındaki yoğunlukta (503) uygulama sınırlı sayıda yeniden dener, başka modele otomatik geçmez.
