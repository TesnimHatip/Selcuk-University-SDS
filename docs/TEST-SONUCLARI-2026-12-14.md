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
| professor | 219 | 0 | Roller, yapay zekâ izni, program çıktısı verisi, başka fakültenin Dekanlığı |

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

## Teslim veritabanı doğrulaması (13–14 Aralık gecesi)

| Denetim | Ortam | Sonuç |
| --- | --- | --- |
| `sds_teslim` içeriği (MongoDB, salt okunur) | 37 koleksiyon | 5 hesap, 3 ders, 3 görevlendirme, 118 katalog dersi; öğrenci, sınav, not, rapor, yapay zekâ isteği 0 |
| Çalışan sunucuların veritabanları | Sunucu günlükleri | 5050 → `sds_inceleme_test`, 5070 → `sds_teslim` |
| 5060 portu | Edge | `ERR_UNSAFE_PORT`: tarayıcı açmaz; teslim sunucusu 5070’e taşındı |
| Dört hesap ve Bilgi İşlem: ilk giriş, zorunlu şifre değişimi, yeniden giriş, ders erişimi | `sds_teslim`’in birebir kopyası | 51/52; kalan denetim betik hatasıydı (rol etiketi “Dekanlık Yönetimi” hesap adı sanıldı), ekran görüntüsü doğru listeyi gösterir |
| ZIP’ten sıfırdan kurulum | Boş klasör, `npm ci`, derleme, `teslim-kurulumu/kurulum-teslim.json` | Kurulum tamam; `sds_teslim` ile karşılaştırma 11 alanda 0 fark |
| Aynı tarayıcı denetimi | ZIP’ten kurulan sunucu (üretim kipi) | 52/52 |

## Geçici şifre kuralı ve son temiz kurulum (14 Aralık)

| Denetim | Ortam | Sonuç |
| --- | --- | --- |
| `professor-test` (yönetici sıfırlaması 14 karakter, geçici şifre yeni şifre olamaz, şifre değişmeden işlem yapılamaz) | `sds_prof_test` | 219/219 |
| `seed-guard-test` | test veritabanı | 23/23 |
| `passwords:renew` iki kez | `sds_teslim`’in tek kullanımlık kopyası | Yalnızca 5 hesabın şifre özeti ve oturum sürümü değişti; roller, dersler, katalog aynı |
| İlk giriş dosyası (14 karakter, hepsi farklı, ad/e-posta/yıldan türemez, çıktıda ve işlem kayıtlarında şifre yok, erişim yalnızca bu kullanıcıda, önceki dosya “GEÇERSİZ” ve korumalı, eski şifreler 401) | aynı kopya | 12/12 |
| İlk girişini yapmış hesap için yenileme | aynı kopya | Reddedildi, hiçbir şifre değişmedi |
| Tarayıcı denetimi (yenilenmiş şifrelerle) | aynı kopya | 52/52 |
| ZIP’ten temiz kurulum: boş klasör, `npm ci`, derleme, `teslim-kurulumu/kurulum-teslim.json` | `sds_zip3_teslim_test` | Kurulum tamam; `sds_teslim` ile 11 alanda 0 fark; ilk giriş dosyası 5 farklı 14 karakterlik şifre, erişim yalnızca bu kullanıcıda |
| README’deki üretim komutuyla sunucu ve tarayıcı denetimi | aynı | 52/52 |

## Teslim veritabanında geçici şifre yenileme (14 Aralık, kullanıcı onayıyla)

| Denetim | Sonuç |
| --- | --- |
| Önceden alınmış yedek ile `sds_teslim` | Yenilemeden önce 0 fark |
| Yenilemeden sonra yedekle fark | Yalnızca 5 hesabın şifre özeti, oturum sürümü ve güncellenme zamanı; 5 “şifre yenileme” işlem kaydı. Ad, e-posta, rol, bölüm, ders ve görevlendirmeler aynı |
| Bilgi dosyası ve özet denetimi (oturum açmadan, bcrypt karşılaştırmasıyla) | 13/13: yeni şifreler 5/5 eşleşiyor, eski şifreler 0/5; dosyalara yalnızca bu kullanıcı erişiyor; önceki dosya “GEÇERSİZ”; çıktıda ve işlem kayıtlarında şifre yok |
| `localhost:5070` | 6/6 |

## Kaynak kod paketi (`SDS-SOURCE-CODE-FINAL-2026-12-14.zip`, commit `f236081`)

Ayrı bir klasöre açıldı; gerçek `.env` dosyası olmadan, JWT anahtarı yalnızca ortam değişkeniyle verildi. Kullanılan test veritabanlarının hiçbiri önceden yoktu.

| Denetim | Sonuç |
| --- | --- |
| `npm ci`, tür denetimi, derleme (arka uç ve ön yüz) | Hepsi başarılı |
| Temiz kurulum (paket dışındaki kurulum dosyasıyla) ve `sds_teslim` ile karşılaştırma | 10 alan aynı; tek fark beklenen: `sds_teslim`’deki 5 şifre yenileme kaydı |
| Yardım menüsü kılavuzları ve görseller (sunucudan) | 18/18 |
| Tarayıcı: giriş, zorunlu şifre değişimi, roller, ders görevlendirmeleri | 52/52 |
| smoke / exams / phase3 | 59 / 94 / 127 (1 atlandı) |
| phase4 / phase4 Gemini biçimi | 192 / 192 |
| e2e / completion / final-qa | 75 / 71 / 70 |
| gemini-provider / seed-guard / professor | 50 / 23 / 219 |
| omr-robustness | Kendinden emin yanlış değer 0 |
| Gerçek Gemini (uydurma metin, 4 çıktı şeması) | Hepsi kabul edildi ve doğrulandı; çıktıda anahtar yok |
| Gizli bilgi taraması | Gerçek `.env` değeri, ilk giriş şifresi, gerçek kişi bilgisi yok; iki test dosyasında yalnızca sahte sunucu için uydurulmuş anahtar biçimli değer |

## Teknoloji Fakültesi optik formu ve yapay zekâ paneli (14 Aralık)

| Denetim | Ortam | Sonuç |
| --- | --- | --- |
| `professor-test` (16 yeni denetim: hazır şablon, yetki, sürüm, A4 önizleme ve PDF, öğretim elemanı erişimi, boş sınav formu, doldurulmuş formun görüntüden okunması, puanlamaya aktarım) | `sds_prof_test` | 235/235 |
| `omr-robustness` (yerleşik form) | veritabanı yok | Kendinden emin yanlış değer 0 |
| Tarayıcı: yapay zekâ kapalı/açık paneli, Bilgi İşlem bağlantı doğrulaması (gerçek Gemini), Dekanlık hazır şablonu ve A4 önizleme, yenileme sonrası kalıcılık, öğretim elemanı optik form ekranı, gerçek Gemini ile cevap anahtarı denetimi, öğrenme çıktısı önerisi, genel değerlendirme taslağı, düzenleme ve onay, notların değişmemesi, rol sınırları | yeni sentetik `sds_optik_yz3_test` | 33/33 |
| `sds_teslim`’e resmî form (`npm run optical:teknoloji -- --varsayilan`) | önce yedek | Yalnızca 1 şablon ve 1 işlem kaydı eklendi; eski şablonun yalnızca varsayılan işareti değişti |

## Kaynak kod paketi, ikinci sürüm (`SDS-SOURCE-CODE-FINAL-2026-12-14.zip`, commit `0a40109`, 310 dosya)

Ayrı bir klasöre açıldı; gerçek `.env` dosyası olmadan. Kullanılan test veritabanlarının hiçbiri önceden yoktu.

| Denetim | Sonuç |
| --- | --- |
| `npm ci`, tür denetimi, derleme (arka uç ve ön yüz) | Hepsi başarılı |
| Temiz kurulum (paket dışındaki kurulum dosyası, `optikSablonu` ile) | Akademik yapı `sds_teslim` ile aynı; farklar yalnızca `sds_teslim`’deki kullanıcı işlemleri (Dekanlık girişi, bir sınav) ve onaylı bakım işlemleri |
| Yardım kılavuzları ve görseller / giriş, şifre değişimi, roller, görevlendirmeler | 18/18 · 52/52 |
| smoke / exams / phase3 / phase4 / phase4 Gemini biçimi | 59 / 94 / 127 (1 atlandı) / 192 / 192 |
| e2e / completion / final-qa / gemini-provider / seed-guard / professor | 75 / 71 / 70 / 50 / 23 / 235 |
| omr-robustness | Kendinden emin yanlış değer 0 |
| Gerçek Gemini bağlantısı (uydurma metin, 4 şema) | Başarılı; çıktıda anahtar yok |
| Paketten derlenen uygulamada Teknoloji Fakültesi formu ve gerçek Gemini akışı | 33/33; istekler: cevap anahtarı, öğrenme çıktısı, değerlendirme başarılı |

