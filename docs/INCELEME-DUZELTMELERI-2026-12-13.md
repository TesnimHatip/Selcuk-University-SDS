# İnceleme düzeltmeleri (13 Aralık 2026)

Kişisel incelemede istenen arayüz ve rol düzeltmeleri. Hiçbir koleksiyon, akademik kayıt veya geçmiş veri silinmedi; yetkiler sunucuda denetlenir.

## Birinci tur

| Konu | Yapılan |
| --- | --- |
| Gereksiz etiketler | “Bitirme projesi · 2026” ve kullanıcıya gerekmeyen teknik ayrıntılar (model adları, karakter kodlaması, “Sentetik” rozeti) kaldırıldı. Model adı yalnızca Bilgi İşlem’e görünür. |
| Giriş sayfası | Açık renkli, sade kart; koyu lacivert alan ve süsler kaldırıldı. Türkçe doğrulama iletileri, şifreyi gösterme ve “Şifremi Unuttum” korundu. |
| Herkese açık sayfalar | Karşılama (`/`), dokuz adımlık Hızlı Tur (`/hizli-tur`), Kullanım Kılavuzu (`/kilavuz`). Yalnızca genel bilgi ve örnek verili görüntüler; akademik API çağrılmaz. |
| İyileştirme | Ayrı “İyileştirme” sekmesi kaldırıldı; öneriler dersin “Raporlar” sekmesinde. Eski `?sekme=iyilestirme` bağlantısı Raporlar’ı açar. |
| Görünüm | Nötr kömür grisi, beyaz ve altın renk düzeni; açık renkli yan menü. |

## İkinci tur

| Konu | Yapılan |
| --- | --- |
| Kullanıcı Rolleri | Ayrı sayfa ve bütün bağlantıları kaldırıldı (karşılama, üst menü, Yardım menüsü). `/roller` → `/kilavuz`. Rollerin görevleri ve sınırları rol kılavuzlarında yazar. Herkese açık menü: Sisteme Giriş, Hızlı Tur, Kullanım Kılavuzu. |
| Yapay Zekâ ve Analiz | Dekanlık menüsünden kaldırıldı. Yapay zekâ veri izinleri, hizmet durumu ve istek kayıtları Bilgi İşlem’in “Sistem Ayarları” ekranında. Analiz eşikleri Dekanlığın “Değerlendirme Kuralları” ekranında. Dekanlık için `/yonetim/ayarlar` → Değerlendirme Kuralları. Sunucu: yapay zekâ izni yalnızca Bilgi İşlem (`403 AI_POLICY_TECHNICAL_ONLY`), istek kayıtları yalnızca Bilgi İşlem. Gemini entegrasyonu ve öğretim elemanlarının kullanımı değişmedi. |
| Dekanlık / Öğretim Elemanı | “Dekanlık Yönetimi \| Öğretim Elemanı” düğmesi her Dekanlık hesabında görünür. Öğretim Elemanı alanında yalnızca bölüm başkanının atadığı dersler listelenir; atama yoksa “Henüz öğretim elemanı olarak atandığınız ders bulunmuyor.” görünür. Düğme yeni yetki vermez; ders ve sınav istekleri sunucuda atamaya göre denetlenir (`CourseInstructor`, `requireTeaching`). |
| Program Çıktıları | Bölüm Başkanlığı menüsünden kaldırıldı; `/bolum/program-ciktilari` → `/bolum`. PÇ listeleri, ÖÇ→PÇ eşleştirmeleri ve API korunuyor; MÜDEK raporundaki PÇ katkısı aynı hesapla çalışır. Öğrenme çıktısı analizi ve Bologna aktarımı etkilenmedi. |
| Geliştirme verisi | Sentetik Bologna kaynağı üretim ortamında listelenmez ve istenemez. Test sunucusu uyarıları yalnızca `AI_BASE_URL` tanımlı test ortamında görünür. |

## Doğrulama

Ayrıntılı sonuçlar için commit iletisine ve `tests/tarayici/README.md` dosyasına bakın. Arka uç test paketleri, rol akışları (`akislar.mjs`), çalışma alanları testi (`calisma-alanlari.mjs`) ve boş kurulum testi (`bos-kurulum.mjs`) yalnızca adı `_test` ile biten tek kullanımlık veritabanlarında çalışır.

## Bilinen sınırlar

- Program çıktısı tanımları arayüzden artık girilemez; var olan veriler kullanılmaya devam eder, yeni veri yalnızca API ile girilebilir.
- Bilgi İşlem hesabı olmayan bir kurulumda yapay zekâ veri izni verilemez; yapay zekâ kapalı kalır ve bütün işler elle yapılır.
