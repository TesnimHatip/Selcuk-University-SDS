# Temiz teslim veritabanı: oluşturma ve başlatma

Bu klasör, gerçek kullanım için temiz bir başlangıç kurulumunu yeniden üretmeye yarar. Kurulumda öğrenci, sınav, not, deneme dersi veya örnek kullanıcı oluşturulmaz.

| Dosya | İçerik |
| --- | --- |
| `bologna-bilgisayar-muhendisligi-2026-12-09.json` | Bilgisayar Mühendisliği programının resmî Bologna kataloğu (118 ders, öğrenme çıktılarıyla). SDS’nin 9 Aralık 2026’da resmî siteden HTTPS ile yaptığı aktarımın değiştirilmemiş kopyasıdır. |
| `kurulum-teslim-sablonu.json` | Kurulum dosyası şablonu. Başka bir fakülte veya kadro için `<...>` alanlarını gerçek bilgilerle doldurun. |
| Doldurulmuş kurulum dosyası (`kurulum-teslim.json`) | Gerçek akademik kadroyu (ad, kurumsal e-posta, rol, ders görevlendirmesi) tanımlar; şifre içermez. Gerçek kişi bilgisi içerdiği için Git deposunda ve kaynak kod paketinde yoktur; kurumda güvenli bir klasörde saklanır. |

## Adımlar (Windows PowerShell)

1. Kaynak kodu derleyin (ilk kez veya güncellemeden sonra). `backend/.env` dosyasını `backend/.env.example` dosyasından oluşturup en az `JWT_SECRET` değerini girin:

   ```powershell
   cd C:\yol\SDS-TS\backend; npm ci; npm run build; cd ..\frontend; npm ci; npm run build
   ```

2. Kurulum dosyasını hazırlayın: şablonu güvenli bir klasöre (ör. `C:\guvenli-klasor\kurulum-teslim.json`) kopyalayıp `<...>` alanlarını doldurun ya da kurumda saklanan doldurulmuş dosyayı kullanın. `bologna[].dosya` yolu kurulum dosyasının klasörüne göredir: Bologna kopyasını aynı klasöre koyun veya `docs\kurulum` içindeki dosyanın tam yolunu yazın.

3. Boş bir veritabanına kurun. Komut yalnızca boş veritabanında çalışır; `sds`, `sds_dev`, `sds_demo`, `sds_ai_demo` adlarını reddeder:

   ```powershell
   cd C:\yol\SDS-TS\backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run setup:production -- C:\guvenli-klasor\kurulum-teslim.json
   ```

   Geçici şifreler `C:\yol\SDS-TS\ILK-GIRIS-BILGILERI-sds_teslim.txt` dosyasına bir kez yazılır (git bu dosyayı yok sayar). Kurulum her çalıştırıldığında yeni şifreler üretir; hesaplar, dersler ve görevlendirmeler aynıdır. Dosyayı güvenli bir yere taşıyın, her kişiye yalnızca kendi bilgisini ayrı bir kanaldan iletin, sonra silin.

4. Sunucuyu başlatın (ön yüz ve API tek adreste):

   ```powershell
   cd C:\yol\SDS-TS; $env:NODE_ENV = 'production'; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; $env:PORT = '5070'; $env:CLIENT_URL = 'http://localhost:5070'; $env:WEB_DIR = 'C:\yol\SDS-TS\frontend\dist'; $env:FILE_STORAGE = 'gridfs'; node backend/dist/server.js
   ```

   Tarayıcıda `http://localhost:5070` adresini açın. `JWT_SECRET` ve yapay zekâ anahtarı `backend/.env` dosyasından okunur.

   **5060 ve 5061 portlarını kullanmayın.** Chrome ve Edge bu portları (SIP) güvenlik nedeniyle engeller; sayfa `ERR_UNSAFE_PORT` hatasıyla hiç açılmaz.

## Teknoloji Fakültesi optik formu

Kurulum dosyasındaki `"optikSablonu": "teknoloji-fakultesi"` satırı, resmî **Teknoloji Fakültesi Optik Formu**nu fakültenin varsayılan optik şablonu olarak ekler: öğrenci numarası 10 hane, ad soyad, kitapçık A–D, sınav kodu 2 hane, en çok 100 soru, 5 şık. Okuyucu dosyası (TXT) sütunları ve köşe işaretli, yazdırılabilir A4 form aynı şablon sürümündedir; “Optik Form Tarama” bu formu görüntüden okur. Dekanlık aynı formu “Optik Form Şablonları → Hazır Şablon: Teknoloji Fakültesi” düğmesiyle de ekleyebilir.

Daha önce kurulmuş bir veritabanına eklemek için (başka hiçbir kayıt değişmez; önceki varsayılan şablon kullanımda kalır):

```powershell
cd C:\yol\SDS-TS\backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run optical:teknoloji -- --varsayilan
```

## Geçici şifreleri yenileme

İlk giriş dosyası başkasının eline geçtiyse, ilk girişini henüz yapmamış hesapların şifrelerini aynı kuralla yenileyin (14 karakter, kriptografik rastgele, hesaba özgü). Roller, dersler ve diğer kayıtlar değişmez. Önceki dosya “GEÇERSİZ” işaretiyle `.onceki-<zaman>.txt` olarak saklanır; iki dosyaya da yalnızca komutu çalıştıran kullanıcı erişebilir. İlk girişini yapmış hesaplar reddedilir; onların şifresi “Kullanıcılar” ekranından sıfırlanır.

```powershell
cd C:\yol\SDS-TS\backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run passwords:renew -- --cikti C:\guvenli-klasor\ILK-GIRIS-BILGILERI-sds_teslim.txt
```

## Kurulumdan sonra

- Her hesap ilk girişte “Yeni Şifrenizi Belirleyin” sayfasına yönlendirilir; şifre değişmeden başka sayfa açılmaz.
- Dekanlık ve Bölüm Başkanlığı, üst çubuktaki “Öğretim Elemanı” düğmesiyle kendilerine atanan dersi görür.
- Personel numaralarını “Kullanıcılar” ekranından gerçek değerlerle düzeltin.
- Yapay zekâ veri iznini Bilgi İşlem Yöneticisi “Sistem Ayarları” ekranından değiştirebilir.
- Bologna kataloğunu güncellemek için Bölüm Başkanlığı “Bologna Dersleri” ekranından resmî siteden yeniden aktarır; değişiklikler onaylanmadan uygulanmaz.
