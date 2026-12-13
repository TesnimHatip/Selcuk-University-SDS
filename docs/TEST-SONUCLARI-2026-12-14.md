# Test Sonuçları (13–14 Aralık 2026)

Bütün testler yalnızca adı `_test` ile biten tek kullanımlık veritabanlarında çalıştı. Korunan veritabanlarına (`sds`, `sds_dev`, `sds_demo`, `sds_ai_demo`) yazılmadı; teslim kurulumundan önce bu dört veritabanı ve `sds_inceleme_test` yedeklendi ve yedekler doğrulandı.

## Derleme

| Denetim | Sonuç |
| --- | --- |
| Ön yüz tür denetimi (`tsc --noEmit`) ve üretim derlemesi (`vite build`) | Temiz |
| Arka uç tür denetimi ve derleme (`tsc`) | Temiz |

## Arka uç test paketleri

| Paket | Geçen | Kalan | Not |
| --- | --- | --- | --- |
| smoke | 59 | 0 | |
| exams | 94 | 0 | |
| phase3 | 127 | 0 | 1 atlandı: yedekten taşıma denemesi bir yedek klasörü ister |
| phase4 | 192 | 0 | yapay zekâ yerel taklit sunucuyla |
| phase4 --gemini | 192 | 0 | Gemini API biçimini taklit eden yerel sunucu; gerçek anahtar gerekmez |
| e2e | 75 | 0 | |
| completion | 71 | 0 | |
| seed-guard | 23 | 0 | |
| omr-robustness | — | — | Kendinden emin yanlış değer: 0 |
| final-qa | 70 | 0 | Dekanlık ataması ve geri alma dahil |
| gemini-provider | 50 | 0 | Yerel taklit sunucu |
| professor | 218 | 0 | Roller, yapay zekâ izni, program çıktısı verisi, başka fakültenin Dekanlığı |

## Tarayıcı testleri (gerçek Edge ve Chrome, görünmez pencere)

| Test | Sonuç |
| --- | --- |
| Rol akışları (`tests/tarayici/akislar.mjs`), boş test veritabanında | 75/75 |
| Çalışma alanları ve herkese açık sayfalar (`calisma-alanlari.mjs`) | 54/54 |
| Dekanlık ataması, arayüzden uçtan uca (Bölüm Başkanı atar → Dekanlık görür → geri alınır) | 7/7 |
| Bütün sayfalar, masaüstü / tablet / telefon | 72 / 72 / 72 sayfa, hata ve yatay taşma yok |
| İnceleme ortamı (http://localhost:5050) | 41/42 ve 21/21. Tek fark beklenen davranıştır: incelemede BIL463 de Derya Yalçın’a atandığı için Öğretim Elemanı alanında iki atanmış ders görünür; betik yalnızca BIL207’yi bekliyordu |
| Boş kurulum, son commit’ten temiz klon (`bos-kurulum.mjs`) | 19/19 |

## Gerçek Google Gemini (yalnızca uydurma veri)

| Denetim | Sonuç |
| --- | --- |
| Bağlantı testi (`npm run ai:gemini-check`: model erişimi, düz metin, yapılandırılmış JSON) | Başarılı |
| Kitapçıktan cevap anahtarını yapay zekâyla denetleme (10 soru) | Başarılı; sonuç öğretim elemanının onayını bekler |
| Öğrenme çıktısı eşleştirme önerisi (11 öneri) | Başarılı; kabul öğretim elemanındadır |
| Genel değerlendirme taslağı → düzenleme ve onay → rapor gönderimi → Bölüm Başkanlığında görüntüleme | Başarılı; notlar değişmedi |
| Google’ın geçici “503 aşırı yoğun” yanıtları | Uygulama hata iletisi gösterdi; kayıt değişmedi, elle çalışma sürdü |

## Temiz teslim kurulumu

Önce `sds_kurulum3_test` üzerinde denendi, sonra `sds_teslim` kuruldu: 5 hesap (hepsi ilk girişte şifre değiştirmek zorunda), 118 resmî Bologna dersi, 3 açılmış ders ve doğru sorumlular, 1 açık dönem; öğrenci, sınav, not ve rapor kaydı 0.
