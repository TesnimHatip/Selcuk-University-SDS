# Temiz teslim veritabanı: oluşturma ve başlatma

Bu klasör, gerçek kullanım için temiz bir başlangıç kurulumunu yeniden üretmeye yarar. Kurulumda öğrenci, sınav, not, deneme dersi veya örnek kullanıcı oluşturulmaz.

| Dosya | İçerik |
| --- | --- |
| `bologna-bilgisayar-muhendisligi-2026-12-09.json` | Bilgisayar Mühendisliği programının resmî Bologna kataloğu (118 ders, öğrenme çıktılarıyla). SDS’nin 9 Aralık 2026’da resmî siteden HTTPS ile yaptığı aktarımın değiştirilmemiş kopyasıdır. |
| `kurulum-teslim-sablonu.json` | Kurulum dosyası şablonu. `<...>` alanlarını gerçek bilgilerle doldurup **depo dışına** kaydedin. Gerçek kişilerin bilgileri depoya eklenmez. |

## Adımlar (Windows PowerShell)

1. Kaynak kodu derleyin (ilk kez veya güncellemeden sonra):

   ```powershell
   cd C:\yol\SDS-TS\backend; npm ci; npm run build; cd ..\frontend; npm ci; npm run build
   ```

2. Şablonu kopyalayıp doldurun; Bologna kopyasını aynı klasöre koyun (ör. `C:\SDS-Kurulum\kurulum.json` ve `C:\SDS-Kurulum\bologna-bilgisayar-muhendisligi-2026-12-09.json`).

3. Boş bir veritabanına kurun. Komut yalnızca boş veritabanında çalışır; `sds`, `sds_dev`, `sds_demo`, `sds_ai_demo` adlarını reddeder:

   ```powershell
   cd C:\yol\SDS-TS\backend; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; npm run setup:production -- C:\SDS-Kurulum\kurulum.json
   ```

   Geçici şifreler `C:\yol\SDS-TS\ILK-GIRIS-BILGILERI-sds_teslim.txt` dosyasına bir kez yazılır (git bu dosyayı yok sayar). Dosyayı güvenli bir yere taşıyın, her kişiye yalnızca kendi bilgisini ayrı bir kanaldan iletin, sonra silin.

4. Sunucuyu başlatın (ön yüz ve API tek adreste):

   ```powershell
   cd C:\yol\SDS-TS; $env:NODE_ENV = 'production'; $env:MONGODB_URI = 'mongodb://127.0.0.1:27017/sds_teslim'; $env:PORT = '5060'; $env:CLIENT_URL = 'http://localhost:5060'; $env:WEB_DIR = 'C:\yol\SDS-TS\frontend\dist'; $env:FILE_STORAGE = 'gridfs'; node backend/dist/server.js
   ```

   Tarayıcıda `http://localhost:5060` adresini açın. `JWT_SECRET` ve yapay zekâ anahtarı `backend/.env` dosyasından okunur (örnek: `backend/.env.example`).

## Kurulumdan sonra

- Personel numaralarını “Kullanıcılar” ekranından gerçek değerlerle düzeltin.
- Yapay zekâ veri iznini Bilgi İşlem Yöneticisi “Sistem Ayarları” ekranından değiştirebilir.
- Bologna kataloğunu güncellemek için Bölüm Başkanlığı “Bologna Dersleri” ekranından resmî siteden yeniden aktarır; değişiklikler onaylanmadan uygulanmaz.
