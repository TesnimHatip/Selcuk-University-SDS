# Test Sonuçları (12 Aralık 2026)

Testler yalnızca adı `_test` ile biten, uydurma verili ve silinebilir veritabanlarında çalıştı. `sds`, `sds_dev`, `sds_demo` ve `sds_ai_demo` veritabanlarının kayıt sayıları testlerden önce ve sonra aynıdır.

Sonuçlar, veritabanı sürücüsü güncellendikten (Mongoose 9.13.4) sonraki son koşuya aittir. Ham çıktılar `docs/test-ciktilari` klasöründe, tarayıcı testleri `tests/tarayici` klasöründedir.

## Sunucu testleri

| Test | Komut | Geçen | Kalan |
| --- | --- | --- | --- |
| Danışman düzeltmeleri: roller, kitapçıklar, ağırlıklar, kâğıtlar, rapor akışı, kayıtlar, boş kurulum | `test:professor` | 195 | 0 |
| Temel uç noktalar | `test:smoke` | 59 | 0 |
| Sınav akışı | `test:exams` | 94 | 0 |
| Akademik yapı | `test:phase3` | 127 | 0 (1 atlandı: eski yedek dosyası ister) |
| Analiz, raporlar, belge okuma | `test:phase4` | 190 | 0 |
| Aynı testler, Gemini biçimiyle (sahte sunucu) | `test:phase4:gemini` | 190 | 0 |
| İki dönemlik uçtan uca senaryo | `test:e2e` | 75 | 0 |
| Belge içeriği ve program çıktıları | `test:completion` | 71 | 0 |
| Sayısal denetimler ve geri alma | `test:final-qa` | 67 | 0 |
| Gemini bağdaştırıcısı (sahte sunucu) | `test:gemini` | 49 | 0 |
| Veritabanı koruması | `test:seed-guard` | 23 | 0 |
| **Toplam** | | **1140** | **0** |
| Form görüntüsü dayanıklılığı (sentetik) | `test:omr-robustness` | [tablo](omr-robustness.md) | yanlış okunan değer: 0 |

## Tarayıcı testleri (Microsoft Edge, gerçek tıklama ve dosya yükleme)

| Kapsam | Sonuç |
| --- | --- |
| Beş rolün uçtan uca akışı, üretim derlemesinde: ilk şifre, hızlı tur, bölüm ve başkan atama, optik şablon, ders açma, sınavın bütün adımları, iki kitapçık, kâğıtlar, rapor gönderme, revizyon, yeniden gönderme, kesinleştirme, çıkış | 73 / 73 |
| Boş kurulum, üretim derlemesi, dosyalar GridFS’te: yönetici ilk girişi, Bologna dosyası, ders açma, hesap, sınav yükleme, belgenin aynen geri inmesi, sayfa yenileme, güvenlik başlıkları | 19 / 19 |
| 72 sayfa; 1440, 820 ve 390 piksel genişlikte | Konsol hatası ve yatay taşma yok |
| Mevcut YZ demo veritabanının bir kopyası yeni sürümle | 82 sayfa sorunsuz |

## Diğer denetimler

| Denetim | Sonuç |
| --- | --- |
| Temiz kopyadan kurulum ve derleme (`render.yaml` komutları) | Hatasız |
| Git geçmişinde gizli bilgi taraması | 636 nesne; `JWT_SECRET` ve `GEMINI_API_KEY` bulunmadı |
| Gerçek Gemini (`gemini-3.5-flash-lite`), yalnızca uydurma istatistiklerle | Değerlendirme taslağı 4 saniyede geldi, ifadelerin sayıları doğrulandı |
| Selçuk Bologna sitesinden canlı ders alma | Çalıştı (14 saniye); deneme uygulanmadan reddedildi |
| Microsoft Word 16 ile açma | Sınav, dönem ve MÜDEK raporu, üretilen B kitapçığı ve 5 kılavuz açıldı |
| Microsoft Excel ile açma | Sınav raporu açıldı |

## Denenmeyenler

- Gerçek canlı sunucu (Render ve Atlas hesabı gerekiyor). Üretim kipi yalnızca yerelde denendi.
- Linux sunucuda sınav kâğıdı çizimlerinin yazı tipi.
- Gerçek telefon fotoğrafı veya üniversitenin resmî optik formu.
- Gerçek Gemini ile çıktı eşleştirme ve açık uçlu puan önerisi; Anthropic sağlayıcısı.
- Ekran okuyucu ve gerçek telefon.
