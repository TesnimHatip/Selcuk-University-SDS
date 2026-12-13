# Canlı Yayın Rehberi

Bu rehber SDS’yi herkesin erişebileceği bir adreste yayımlar. Hesap açma ve giriş adımları size aittir; kod ve ayarlar hazırdır.

**Seçilen yapı:** GitHub (kaynak kod) → Render (ön yüz ve API tek hizmette, HTTPS hazır) → MongoDB Atlas (veritabanı ve yüklenen dosyalar).

Ön yüz ile API aynı adresten sunulduğu için CORS ve ayrı bir ön yüz sunucusu gerekmez. Render’ın ücretsiz diskinde dosyalar yeniden başlatmada silindiğinden, yüklenen belgeler ve rapor arşivi MongoDB içinde (GridFS) tutulur.

## Ücretsiz planların sınırları

| Hizmet | Sınır | SDS’ye etkisi |
| --- | --- | --- |
| Render Free | 15 dakika istek gelmezse uyur; ilk istekte uyanması yaklaşık 1 dakika sürer | Değerlendirmeden önce adresi bir kez açın. Sürekli açık kalması için ücretli plan gerekir |
| Render Free | Çalışma alanı başına ayda 750 saat; kalıcı disk yok | Tek hizmet için yeterli. Dosyalar GridFS’te olduğu için kaybolmaz |
| Atlas Free | 0,5 GB depolama, 500 bağlantı, saniyede 100 işlem | Deneme kullanımı için yeterli |
| Atlas Free | Otomatik yedek yok; uzun süre kullanılmayan küme duraklatılabilir | Yedeği siz alın: `npm run db:backup` |

Kaynaklar: [Render, uyku ve başlangıç süresi](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts), [Render, ücretsiz planlar](https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026), [Atlas ücretsiz küme sınırları](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/). Sınırlar değişebilir; kayıt sırasında sayfalardan kontrol edin.

## 1. Kaynak kodu GitHub’a gönderin

1. [github.com](https://github.com) hesabınızla giriş yapın, **New repository** deyin. Ad: `sds-sinav-degerlendirme-sistemi`. README, .gitignore ve lisans **eklemeyin**; depo boş kalsın.
2. Hocanızın görebilmesi için depoyu **Public** yapın veya **Private** bırakıp **Settings → Collaborators** ekranından hocanızı ekleyin.
3. Bilgisayarınızda proje klasöründe PowerShell açıp şu iki komutu çalıştırın. Adresi kendi deponuzunkiyle değiştirin:

```powershell
git remote add origin https://github.com/KULLANICI/sds-sinav-degerlendirme-sistemi.git
```

```powershell
git push -u origin main
```

İlk gönderimde GitHub giriş penceresi açılır; girişi siz yaparsınız.

> `.env`, şifre dosyaları, yedekler ve yüklenen belgeler `.gitignore` ile dışarıda tutulur. Gönderilecek geçmişte anahtar veya gizli değer bulunmadığı denetlendi.

## 2. MongoDB Atlas veritabanını açın

1. [mongodb.com/atlas](https://www.mongodb.com/atlas) üzerinde hesap açın.
2. **Create cluster → Free** seçin. Bölge: Frankfurt (Render ile aynı bölge, daha hızlı).
3. **Database Access → Add New Database User:** kullanıcı adı `sds_uygulama`, **Autogenerate Secure Password**, yetki **Read and write to any database**. Şifreyi bir yere not edin.
4. **Network Access → Add IP Address → Allow access from anywhere** (`0.0.0.0/0`). Render’ın ücretsiz planında çıkış adresi sabit olmadığı için gereklidir. Güvenlik bu durumda uzun ve rastgele veritabanı şifresine dayanır.
5. **Connect → Drivers** ekranındaki adresi kopyalayın, `<db_password>` yerine şifreyi yazın ve `/` işaretinden sonra veritabanı adını ekleyin:

```
mongodb+srv://sds_uygulama:SIFRE@KUME.mongodb.net/sds_canli?retryWrites=true&w=majority
```

Bu adres gizlidir. GitHub’a, e-postaya veya sohbete yazmayın.

## 3. İlk kayıtları oluşturun (kendi bilgisayarınızda, bir kez)

1. `docs/kurulum-ornegi.json` dosyasını proje klasörü dışına `kurulum.json` adıyla kopyalayın; fakülte, bölüm, Dekanlık ve bölüm başkanı bilgilerini girin. E-postalar gerçek olmak zorunda değildir.
2. PowerShell’de:

```powershell
cd backend
```

```powershell
$env:MONGODB_URI = Read-Host "Atlas adresi"
```

```powershell
npm run setup:production -- C:\yol\kurulum.json
```

Yalnızca fakülte, bölümler, açık dönem, değerlendirme kuralı, optik şablon ve yönetici hesapları oluşur. Örnek ders, öğrenci veya sınav eklenmez. Geçici şifreler proje klasöründe `ILK-GIRIS-BILGILERI-sds_canli.txt` dosyasına bir kez yazılır; hocanıza ayrı bir kanaldan iletin, sonra dosyayı silin. Her hesap ilk girişte şifresini değiştirir.

## 4. Render’da yayımlayın

1. [render.com](https://render.com) üzerinde **GitHub ile** giriş yapın ve depoya erişim izni verin.
2. **New → Blueprint** deyip depoyu seçin. Render, `render.yaml` dosyasını okur.
3. İstenen değerleri girin:
   - `MONGODB_URI`: 2. adımdaki adres.
   - `GEMINI_API_KEY`: yapay zekâ kullanılacaksa kendi anahtarınız. Boş kalırsa sistem yapay zekâ olmadan çalışır.
   - `JWT_SECRET` kendiliğinden üretilir.
4. **Apply** deyin. İlk derleme birkaç dakika sürer. Bitince Render `https://….onrender.com` biçiminde bir adres verir.

## 5. Yayından sonra kontrol edin

| Kontrol | Beklenen |
| --- | --- |
| `https://ADRES/api/health` | `"status":"ok"`, `"database":"connected"` |
| Giriş sayfası gizli pencerede | Sayfa HTTPS ile açılır |
| Dekanlık ve bölüm başkanı girişi | Geçici şifreden sonra şifre değiştirme istenir |
| `https://ADRES/yonetim` sayfasında yenileme | “Bulunamadı” hatası çıkmaz |
| Bölüm başkanı: Bologna’dan ders alma | Dersler gelir; gelmezse `samples/bologna-ornek.xlsx` ile dosyadan alın |
| `ornek-dosyalar/video-senaryosu` dosyalarıyla bir sınav | Yükleme, eşleştirme, sonuçlar çalışır |
| Raporu Word olarak indirme | Sınav kâğıtlarındaki Türkçe harfler doğru görünür |
| Render’da **Manual Deploy → Restart**, ardından soru belgesini indirme | Belge hâlâ iner (GridFS) |

Kontrol için oluşturduğunuz sınavı sonra silin veya denemeleri ayrı bir veritabanı adıyla yapın.

## Sorun çıkarsa

| Belirti | Neden ve çözüm |
| --- | --- |
| Derleme durdu | Render günlüğündeki ilk kırmızı satıra bakın. Node sürümü `render.yaml` içinde 22.20.0’dır |
| `MongoServerSelectionError` | Atlas Network Access izni veya adresteki şifre yanlış |
| Şifredeki özel karakter hatası | Şifreyi yalnızca harf ve rakamdan yeniden üretin |
| İlk açılış uzun sürüyor | Hizmet uykudan uyanıyor; yaklaşık 1 dakika bekleyin |
| Yapay zekâ “izin verilmedi” diyor | Bilgi İşlem Yöneticisi → Sistem Ayarları ekranından yapay zekâ veri iznini açın |

## Güncelleme ve yedek

- `git push` yapıldığında Render yeni sürümü kendiliğinden yayımlar.
- Yedek (kendi bilgisayarınızda, `MONGODB_URI` Atlas adresiyle): `npm run db:backup`. Geri yükleme: `npm run db:restore`.
- Bir anahtar yanlışlıkla paylaşılırsa hemen yenileyin: Gemini anahtarı Google AI Studio’da, veritabanı şifresi Atlas’ta, `JWT_SECRET` Render’da.
