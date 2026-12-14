# Son Düzeltme Raporu (14 Aralık 2026)

Selçuk Üniversitesi Sınav Değerlendirme Sistemi (SDS). Bu rapor, son incelemede bulunan sorunları profesörün istediği biçimde listeler: **Tespit edilen eksiklik – Yapılan düzeltme – Son durum**. Önceki turların ayrıntısı: [INCELEME-DUZELTMELERI-2026-12-13.md](INCELEME-DUZELTMELERI-2026-12-13.md) ve [PROFESOR-DUZELTME-SON-RAPORU.md](PROFESOR-DUZELTME-SON-RAPORU.md). Gereksinim bazında durum: [KABUL-MATRISI-2026-12-14.md](KABUL-MATRISI-2026-12-14.md).

## 1. Yapay zekâ işlevleri görünmüyordu

| | |
| --- | --- |
| **Tespit edilen eksiklik** | Optik işlem ve sınav analizi ekranlarında yapay zekâ işlevleri “kaybolmuş” görünüyordu. Kod yerindeydi; ancak veri izni kapalıyken yapay zekâ düğmeleri tamamen gizleniyor, yalnızca soluk bir satır kalıyordu. İnceleme veritabanında izin kapalı olduğu için öğretim elemanı hiçbir yapay zekâ işlevi göremiyordu. |
| **Yapılan düzeltme** | Yapay zekâ düğmeleri (kitapçıktan cevap anahtarını yapay zekâyla denetleme, öğrenme çıktısı eşleştirme önerisi, açık uçlu puan önerisi, genel değerlendirme taslağı) her zaman görünür; izin yoksa pasif durur ve nedeni yazar. Kapalıyken sarı bir uyarı kutusu, izni kimin vereceğini söyler. Değerlendirme bölümü “Genel değerlendirme (yapay zekâ destekli)” adını aldı. Optik form okumasında yapay zekâ kullanılmadığı (görüntü işleme olduğu) ekranda açıkça yazar. |
| **Son durum** | Gerçek Gemini ile denendi (yalnızca uydurma veri): bağlantı testi, öğrenme çıktısı önerisi ve genel değerlendirme taslağı başarılı; taslak öğretim elemanınca düzenlenip onaylandı, rapor Bölüm Başkanlığına gönderildi, notlar değişmedi. Google’ın 13 Aralık’taki geçici “503 aşırı yoğun” yanıtlarında uygulama hata iletisi gösterdi ve hiçbir kaydı değiştirmedi. |

## 2. Dekanlık hesabına atanan ders görünmüyordu

| | |
| --- | --- |
| **Tespit edilen eksiklik** | Bölüm Başkanlığı ekranından Dekanlık’a ders atanmak istendi, ancak ders Dekanlık hesabının Öğretim Elemanı alanında görünmedi. |
| **Kök neden** | İşlem kayıtları incelendi: atama, varsayılan Dekanlık hesabına değil, bölüme bağlı başka bir Dekanlık hesabına (Derya Yalçın) yapılmıştı; ardından varsayılan hesapla giriş yapılmıştı. Eski kurala göre Dekanlık hesabı yalnızca “Bölüm” alanı doluysa görevlendirme listesinde çıkıyordu; fakülte düzeyindeki varsayılan Dekanlık hesabı listede hiç görünmüyordu. Ek olarak ders listesi pencereye dönüldüğünde yenilenmiyordu. |
| **Yapılan düzeltme** | Görevlendirme kuralı: bölüm başkanı, **kendi fakültesinin** Dekanlık hesaplarını derse sorumlu olarak atayabilir; başka fakültenin Dekanlığı atanamaz. Atama yalnızca o derse erişim verir; yetki sunucuda atama kaydından denetlenir. Ders listesi ve hesabın ders bilgisi pencereye dönüldüğünde ve çalışma alanı değiştirildiğinde yenilenir. |
| **Son durum** | Arayüzle uçtan uca denendi: Bölüm Başkanı “Ders Açma ve Görevlendirme” ekranında dersi Dekanlık’a atadı, Dekanlık Öğretim Elemanı alanında yalnızca o dersi gördü, başka derslere erişemedi (403), atama kaldırılınca ders hemen kayboldu. |

## 3. Bologna aktarımı “ulaşılamadı” diyordu

| | |
| --- | --- |
| **Tespit edilen eksiklik** | Resmî Bologna sitesinden aktarım “İnternet bağlantısını kontrol edin” hatası veriyordu. |
| **Kök neden** | Sitenin HTTPS güvenlik sertifikasının süresi dolmuş (`CERT_HAS_EXPIRED`, 13 Aralık 2026). Bağlantı sorunu değil. |
| **Yapılan düzeltme** | Hata iletisi gerçek nedeni söyler. Veriler şifresiz bağlantıyla alınmaz; dosyadan aktarma çalışmaya devam eder. Temiz kurulumda, uygulamanın 9 Aralık 2026’da (sertifika geçerliyken) HTTPS ile yaptığı resmî aktarımın değiştirilmemiş kopyası kullanıldı. |
| **Son durum** | Site sertifikasını yenileyince canlı aktarım yeniden çalışır; değişiklikler karşılaştırılıp onaylanır. |

## 4. Büyük Bologna aktarımında işlem kaydı yazılmıyordu

| | |
| --- | --- |
| **Tespit edilen eksiklik** | 118 dersin birlikte onaylandığı aktarımda işlem kaydının özeti 1000 karakteri aştığı için kayıt sessizce yazılmıyordu. |
| **Yapılan düzeltme** | Özet en çok 25 ders kodu ve “ve N ders daha” içerir; tam liste kaydın ayrıntısında saklanır. Kayıt servisi hiçbir özet yüzünden kaydı kaybetmez. |
| **Son durum** | Temiz kurulumda 118 derslik aktarımın kaydı yazıldı. |

## 5. Temiz teslim kurulumu

| | |
| --- | --- |
| **İstenen** | Demo kullanıcı, deneme dersi, test sınavı ve örnek öğrenci içermeyen, gerçek kullanım için hazır başlangıç. |
| **Yapılan** | `setup:production` öğretim elemanı hesapları, resmî Bologna kopyasından katalog, açık dönemde ders açma ve görevlendirme, başlangıç yapay zekâ izni için genişletildi. Önce beş yerel veritabanının doğrulanmış yedeği alındı; ardından yeni ve boş `sds_teslim` veritabanı kuruldu. |
| **Son durum** | Teknoloji Fakültesi, Bilgisayar Mühendisliği, 2026-2027 Güz (açık), 118 Bologna dersi, 3 açılmış ders, 5 hesap. Öğrenci, sınav, not ve deneme kaydı yok. Ayrıntı aşağıda. |

| Rol | Ders (2026-2027 Güz) |
| --- | --- |
| Dekanlık | 3301571 MAKİNE ÖĞRENMESİ (5. yarıyıl, seçmeli) |
| Bölüm Başkanlığı (Bilgisayar Mühendisliği) | 3301353 MANTIK DEVRELERİ-1 (3. yarıyıl, zorunlu) |
| Öğretim Elemanı | 3301355 ELEKTRONİK DEVRE ELEMANLARI VE ÖLÇME (3. yarıyıl, zorunlu) |
| Yardımcı Öğretim Elemanı | Atama yok; dersin sorumlusu atar |
| Bilgi İşlem Yöneticisi (sistem hesabı) | Akademik yetki yok |

Kişilerin ad ve e-postaları Git deposuna konmadı. Teslim ZIP’inde şifresiz `teslim-kurulumu/kurulum-teslim.json` dosyasındadır; bu dosya aynı kurulumu boş bir veritabanında yeniden üretir (bkz. 6. bölüm). Geçici şifreler ayrı ve erişimi kısıtlı bir dosyadadır.

- Ders kodları, adları, yarıyılları ve öğrenme çıktıları resmî Bologna aktarımından gelir (6, 10 ve 10 öğrenme çıktısı); hiçbir ders bilgisi elle eklenmedi.
- Bütün hesaplar ilk girişte şifre değiştirmek zorundadır. Geçici şifreler yalnızca depo ve ZIP dışındaki, erişimi kısıtlı yerel dosyadadır. Hiçbir kişiye e-posta gönderilmedi.
- Personel numaraları bilinmediği için geçici `BELIRSIZ-01…05` değerleri verildi; “Kullanıcılar” ekranından düzeltilmelidir.
- Bilgi İşlem hesabı için kişi bilgisi verilmediğinden bir sistem hesabı açıldı; kurum gerçek yöneticinin hesabını açıp bu hesabı pasife alabilir.
- Yapay zekâ: harici hizmet izni açık, öğrenci cevaplarının gönderimi kapalı. Bilgi İşlem değiştirebilir.

## 6. Teslim veritabanının doğrulanması (13–14 Aralık gecesi)

Teslim veritabanı (`sds_teslim`) MongoDB’den salt okunur incelendi; giriş ve şifre değişimi, onun birebir kopyası (`sds_teslim_dogrulama2_test`) ve ZIP’ten sıfırdan kurulan `sds_zip_teslim_test` üzerinde tarayıcıyla denendi. Gerçek teslim veritabanında oturum açılmadı, hiçbir kayıt değiştirilmedi.

| | |
| --- | --- |
| **Tespit 1** | Teslim sunucusu için önerilen `http://localhost:5060` adresi Chrome ve Edge’de hiç açılmıyordu (`ERR_UNSAFE_PORT`). 5060 ve 5061 tarayıcıların güvenlik nedeniyle engellediği SIP portlarıdır. Bu yüzden teslim kurulumu tarayıcıda görülemiyor, açık kalan 5050 adresindeki inceleme ortamının deneme verisi görülüyordu. |
| **Düzeltme** | Teslim sunucusu 5070 portuna taşındı; `docs/kurulum/README.md` ve `README.md` bu portu kullanır ve 5060/5061 için uyarı içerir. |
| **Son durum** | `http://localhost:5070` → `sds_teslim` (sunucu günlüğü: “veritabanı: sds_teslim”); 5050 → `sds_inceleme_test` (inceleme ortamı, uydurma kullanıcılar). |

| | |
| --- | --- |
| **Tespit 2** | ZIP kurulum betiğini, şablonu ve Bologna kopyasını içeriyordu; ancak dört kişinin hesaplarını ve ders görevlendirmelerini tanımlayan doldurulmuş kurulum dosyası ZIP’in dışındaydı. ZIP tek başına aynı kurulumu üretemiyordu. |
| **Düzeltme** | ZIP’e şifresiz `teslim-kurulumu/kurulum-teslim.json` eklendi. Gerçek kişi bilgisi içerdiği için bu klasör Git deposunda tutulmaz (`.gitignore`). |
| **Son durum** | ZIP boş bir klasöre açıldı, `npm ci` ve derleme yapıldı, kurulum boş bir test veritabanında çalıştırıldı. Fakülte, bölüm, dönem, 5 hesap, 118 derslik katalog, 3 ders, görevlendirmeler, yapay zekâ izni, kayıt sayıları ve işlem kayıtları `sds_teslim` ile karşılaştırıldı: **0 fark**. Geçici şifreler her kurulumda yeniden üretilir. |

Doğrulanan durum (`sds_teslim`):

| Soru | Sonuç |
| --- | --- |
| Hesaplar | Tam olarak dört akademik hesap ve bir Bilgi İşlem sistem hesabı; ad, e-posta ve roller istenen gibi; hepsi aktif ve ilk girişte şifre değiştirmek zorunda |
| Deneme verisi | Öğrenci, sınav, not, rapor, yapay zekâ isteği ve deneme kullanıcısı yok (ilgili bütün koleksiyonlar 0) |
| Dekanlık | “Öğretim Elemanı” modunda yalnızca 3301571 MAKİNE ÖĞRENMESİ; ders sayfası açılır; diğer iki ders 403 |
| Bölüm Başkanlığı | “Öğretim Elemanı” modunda yalnızca 3301353 MANTIK DEVRELERİ-1; “Ders Açma ve Görevlendirme” üç dersi ve sorumlularını gösterir |
| Öğretim Elemanı | Yalnızca 3301355 ELEKTRONİK DEVRE ELEMANLARI VE ÖLÇME; ders sayfası açılır; diğer dersler ve kullanıcı yönetimi 403 |
| Yardımcı Öğretim Elemanı | Hiç ders ataması yok; “Bu dönemde dersiniz yok”; üç dersin hiçbirine erişemez (403) |
| İlk giriş | Beş hesap da geçici şifreyle girer, “Yeni Şifrenizi Belirleyin” sayfasına zorunlu yönlendirilir, şifre değişmeden başka sayfa açılmaz; yeni şifreyle yeniden girer; eski geçici şifre artık geçmez |

## 7. Geçici şifre sürecinin standartlaştırılması (14 Aralık)

| | |
| --- | --- |
| **Tespit** | Geçici şifreler kriptografik rastgele üreteçle üretiliyordu, ancak uzunluk duruma göre değişiyordu: yönetici sıfırlaması ve uygulamada hesap açma 10, örnek veri 12, ilk kurulum 14 karakter. İlk giriş dosyası var olan dosyanın üzerine yazılıyordu ve Windows’ta erişimi kısıtlanmıyordu. Tahmin edilebilir sabit şifreler (`…2026!`) yalnızca adı `_test` ile biten otomatik test veritabanlarında vardı. |
| **Düzeltme** | Bütün geçici şifreler tek kurala bağlandı: `crypto.randomInt`, 14 karakter, hesaba özgü, ad/e-posta/yıldan türetilmez, 12’den kısası reddedilir. İlk giriş dosyası yalnızca komutu çalıştıran kullanıcıya açık yazılır; önceki dosya “GEÇERSİZ” işaretiyle ayrı ve korumalı saklanır. `npm run passwords:renew` ilk girişini yapmamış hesapların şifresini aynı kuralla yeniler; kullanılmaya başlanmış hesapları reddeder. |
| **Son durum** | `professor-test` 219/219 (yönetici sıfırlaması da 14 karakter; geçici şifre yeni şifre olamaz; şifre değişmeden hiçbir işlem yapılamaz). Teslim veritabanının tek kullanımlık kopyasında: yalnızca beş hesabın şifre özeti ve oturum sürümü değişti, roller ve dersler aynı; dosya denetimi 12/12; tarayıcı denetimi 52/52. Teslim veritabanında yenileme 14 Aralık’ta kullanıcı onayıyla yapıldı: önce doğrulanmış yedek alındı; yalnızca beş hesabın şifre özeti ve oturum sürümü değişti, beş “şifre yenileme” işlem kaydı eklendi; ad, e-posta, rol, bölüm ve ders görevlendirmeleri aynı; beşi de ilk girişte şifre değiştirmek zorunda; önceki şifrelerin hiçbiri artık geçerli değil. Önceki bilgi dosyası “GEÇERSİZ” işaretiyle korunuyor. |

## 8. Teknoloji Fakültesi optik formu (14 Aralık)

| | |
| --- | --- |
| **Tespit** | Optik şablonlar yalnızca okuyucu dosyasının (TXT) sütunlarını tanımlıyordu; önizlemesi temsili bir çizimdi. Görüntüden okunan SDS formu ise koda sabitti, şablona bağlı değildi; formda ad soyad ve sınav kodu alanı yoktu. Fakülteye özgü resmî bir şablon yoktu. |
| **Düzeltme** | Her şablon sürümü artık aynı alanlardan üretilen köşe işaretli, yön çubuklu, yazdırılabilir A4 formu da saklar (öğrenci numarası, elle yazılan ad soyad ve imza kutusu, kitapçık, sınav kodu, soru ve şık sayısı, fakülte başlığı). “Optik Form Tarama” sınavın şablonunun veya fakültenin varsayılan şablonunun formunu okur; sınav kodu da okunur ve her okuma şablonunu ve sürümünü kaydeder. Dekanlık ekranına “Hazır Şablon: Teknoloji Fakültesi” düğmesi, gerçek A4 form önizlemesi ve A4 PDF eklendi; kurulum dosyasına `optikSablonu`, var olan kurulumlar için `npm run optical:teknoloji` eklendi. |
| **Son durum** | “Teknoloji Fakültesi Optik Formu” temiz teslim veritabanına sürüm 1 ve fakültenin varsayılan formu olarak eklendi (önce yedek alındı; yalnızca şablon ve bir işlem kaydı eklendi, eski şablonun yalnızca varsayılan işareti kaldırıldı). Testte doldurulan formlar görüntüden okundu: numara, kitapçık, sınav kodu ve bütün cevaplar doğru; okumalar normal puanlamaya aktarıldı. |

## 9. Yapay zekâ işlevlerinin bulunabilirliği (14 Aralık)

| | |
| --- | --- |
| **Tespit** | Yapay zekâ düğmeleri ilgili alt sayfalardaydı (cevap anahtarı denetimi, puan payları, açık uçlu puanlama, değerlendirme metni); sınav sayfasında hepsini bir arada gösteren bir yer yoktu. Bilgi İşlem ekranında API yapılandırmasının geçerliliği denetlenemiyordu. |
| **Düzeltme** | Her sınav sayfasına ve sonuç sayfasına “Yapay Zekâ Desteği (Google Gemini)” paneli eklendi: kitapçıktan cevap anahtarı denetimi, öğrenme çıktısı eşleştirme önerisi, açık uçlu puan önerisi, genel değerlendirme ve istatistiğe dayalı iyileştirme önerileri; her birinin adımı, durumu, açma bağlantısı ve kapalıyken nedeni ile izni verecek yetkili (Bilgi İşlem). Adım çubuğunda yapay zekâ destekli adımlar “YZ” ile işaretlendi. Sistem Ayarları’na anahtarın tanımlı olup olmadığı (anahtarın kendisi değil), veri izinleri ve veri göndermeden çalışan “Bağlantıyı Doğrula” eklendi. Optik okumanın yapay zekâ olmadığı açıkça yazılıdır. Dekanlık menüsüne yapay zekâ yönetimi eklenmedi. |
| **Son durum** | Yalıtılmış sentetik veritabanında gerçek tarayıcıyla ve gerçek Gemini ile denendi: bağlantı doğrulandı; cevap anahtarı denetimi, öğrenme çıktısı önerisi ve genel değerlendirme taslağı başarılı; öğretim elemanı taslağı düzenleyip onayladı; notlar değişmedi (33/33). |

## Tamamlanamayan veya kullanıcıya kalan işler

- GitHub’a gönderme, canlı yayın ve teslim e-postası kullanıcı onayıyla yapılacaktır.
- Resmî Bologna sitesinin sertifikası site yönetimince yenilenmelidir.
- Gerçek öğrenci verisiyle yapay zekâ kullanımı kurumun KVKK kararına bağlıdır.
