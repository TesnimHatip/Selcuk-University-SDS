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

Kişilerin ad ve e-postaları kaynak koda ve ZIP’e konmadı; teslim klasöründeki şifresiz `ILK-HESAPLAR.md` belgesindedir. Geçici şifreler ayrı ve erişimi kısıtlı bir dosyadadır.

- Ders kodları, adları, yarıyılları ve öğrenme çıktıları resmî Bologna aktarımından gelir (6, 10 ve 10 öğrenme çıktısı); hiçbir ders bilgisi elle eklenmedi.
- Bütün hesaplar ilk girişte şifre değiştirmek zorundadır. Geçici şifreler yalnızca depo ve ZIP dışındaki, erişimi kısıtlı yerel dosyadadır. Hiçbir kişiye e-posta gönderilmedi.
- Personel numaraları bilinmediği için geçici `BELIRSIZ-01…05` değerleri verildi; “Kullanıcılar” ekranından düzeltilmelidir.
- Bilgi İşlem hesabı için kişi bilgisi verilmediğinden bir sistem hesabı açıldı; kurum gerçek yöneticinin hesabını açıp bu hesabı pasife alabilir.
- Yapay zekâ: harici hizmet izni açık, öğrenci cevaplarının gönderimi kapalı. Bilgi İşlem değiştirebilir.

## Tamamlanamayan veya kullanıcıya kalan işler

- GitHub’a gönderme, canlı yayın ve teslim e-postası kullanıcı onayıyla yapılacaktır.
- Resmî Bologna sitesinin sertifikası site yönetimince yenilenmelidir.
- Gerçek öğrenci verisiyle yapay zekâ kullanımı kurumun KVKK kararına bağlıdır.
