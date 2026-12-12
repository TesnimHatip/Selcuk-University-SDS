# Sınav Değerlendirme Sistemi: Düzeltme ve Son Durum Raporu

Selçuk Üniversitesi, BMU Projesi. Rapor tarihi: 12 Aralık 2026. Teslim tarihi: 14 Aralık 2026.

## Özet

Değerlendirmede istenen 12 teknik maddenin tamamı ve sözlü düzeltmeler uygulandı. Arayüz baştan düzenlendi. Sunucu testlerinde 1140 denetimin tamamı, tarayıcı testlerinde 92 denetimin tamamı geçti.

Üç iş, kişisel hesap girişi gerektirdiği için henüz yapılmadı: kaynak kodun GitHub’a gönderilmesi, canlı adresin açılması ve videonun paylaşılması. Dosyaları ve adım adım talimatı hazırdır.

## Düzeltmeler

| No | Tespit edilen eksiklik | Yapılan düzeltme | Son durum | Test kanıtı |
| --- | --- | --- | --- | --- |
| 1 | **Yetkiler.** Dekanlık fakülte sınırı olmadan çalışıyordu. Ders eşleştirme Dekanlıktaydı. Yardımcının yetkisi net değildi. | Dekanlık kendi fakültesiyle, bölüm başkanı kendi bölümüyle sınırlandı. Ders açma ve görevlendirme Bölüm Başkanlığına geçti. Yardımcı, atandığı derste sınav işlemlerinin tamamını yapar. | Tamamlandı | Başka fakülte, bölüm ve derse yapılan bütün erişim denemeleri sunucuda reddedildi |
| 2 | **İlk şifreler.** Örnek hesaplarda tahmin edilebilir kalıplar vardı. | Her hesaba ayrı rastgele şifre üretilir ve bir kez gösterilir. İlk girişte değiştirilmeden hiçbir ekran açılmaz. | Tamamlandı | Boş kurulumda üç hesapla denendi |
| 3 | **Cevap anahtarı.** Yapay zekâ soruları çözmeye çalışıyordu. | Doğru şık, kitapçıktaki kalın yazı, vurgu, arka plan rengi veya “Cevap: B” ifadesinden okunur. Yapay zekâ kullanılmaz. Elle ve optik satırdan giriş de vardır. Öğretim elemanı onaylamadan puanlama yapılmaz. | Tamamlandı | Dört Word ve üç PDF işaretleme biçiminde 10/10 doğru okuma; iki şık işaretliyse boş bırakma |
| 4 | **Yapay zekâ bağımlılığı.** Ücretsiz kota dolduğunda işlerin durmaması istendi. | Anahtar yalnızca sunucuda tutulur. Yapay zekâ kapalıyken düğmeleri görünmez ve bütün adımlar elle yapılır. | Tamamlandı | Kapalıyken bütün akış; gerçek Gemini ile bir değerlendirme taslağı (uydurma veriyle) |
| 5 | **Bologna bilgileri.** Ders bilgilerinin eksiksiz alınması ve güncellemenin denetlenmesi istendi. | Ders kodu, adı, dönemi, türü, çıktıları ve koordinatörü alınır. Değişiklikler listelenir, bölüm başkanı onaylar. Kaynakta olmayan alan boş kalır. | Tamamlandı | 12 Aralık’ta resmî siteden canlı alındı |
| 6 | **Temsili kâğıtlar.** Kâğıdın kendisi gösterilmiyordu. | En yüksek, orta ve en düşük puanlı kâğıtlar optik form üzerinde gösterilir: doğru yeşil, yanlış kırmızı, puan sağ üstte, ad ve numara üstte. Sayıyı öğretim elemanı seçer; PDF iner ve yazdırılır. | Tamamlandı | Kâğıtlardaki her renkli işaret cevaplarla tek tek karşılaştırıldı |
| 7 | **Ağırlıklar.** Tek düzeyliydi. | Dönem içi %40 (ara sınav %70, proje %20, kısa sınav %10) ve dönem sonu %60 gibi iki düzeyli plan. Her düzeyde toplam 100 denetlenir. Bonus ayrıdır ve üst sınırlıdır. Her öğrencide hesabın açıklaması görünür. | Tamamlandı | Notlar bağımsız bir hesapla karşılaştırıldı; %28 + %8 + %4 + %60 doğrulandı |
| 8 | **İşlem kayıtları.** Giriş, çıkış ve dışa aktarma yoktu. | Giriş, çıkış, hatalı giriş ve bütün işlemler kaydedilir. Her rol kendi kapsamını görür. Kişi, tür, tarih ve bölüme göre süzülür; Excel ve CSV iner. | Tamamlandı | Kapsam, gizleme ve dosya testleri |
| 9 | **Çoklu kitapçık.** Yalnızca soru sırası eşleniyordu. | A, B, C, D… kitapçıklarında hem soru hem şık sırası eşlenir. B kitapçığı yüklenince eşleme önerilir ve anahtarı A’dan oluşur. Kitapçıklar sistemde de üretilebilir. | Tamamlandı | Üç kitapçık ve 28 öğrencide bütün puanlar bağımsız hesapla aynı |
| 10 | **Genel değerlendirme.** Taslağın düzenlenebilmesi veya kişinin kendi metnini yazabilmesi istendi. | Öğretim elemanı kendi metnini yazar veya yapay zekâ taslağını düzenler. Sayısı tutmayan ifade kabul edilemez. | Tamamlandı | Tarayıcıda ve gerçek Gemini ile |
| 11 | **Rapor gönderimi.** Bölüm başkanı ders verilerini doğrudan görüyordu. | Rapor ancak “Bölüm Başkanlığına Gönder” ile iletilir. Durumlar: taslak, gönderildi, revizyon istendi. Her gönderim sabit bir sürümdür. | Tamamlandı | Taslağın görünmemesi, revizyon ve yeniden gönderme |
| 12 | **Bilgi İşlem rolü** (isteğe bağlı). | Fakülteleri ve Dekanlık hesaplarını açar, hata kayıtlarını izler. Akademik veriyi göremez. | Tamamlandı | Yetki testleri |
| 13 | **Optik form şablonu önizlemesizdi.** | Sütunlar değiştikçe formun çizimi yanda yenilenir. Örnek dosyayla denenir. Çakışma kaydı engeller. | Tamamlandı | Alan değerleri ile çizim karşılaştırıldı |
| 14 | **Başkan ve öğretim elemanı ekranları karışıktı.** | Üst çubuktaki düğme iki çalışma alanı arasında geçiş yapar. | Tamamlandı | Tarayıcı testi |
| 15 | **Gereksiz menüler, ayrı “Sürekli İyileştirme” sayfası, uzun açıklamalar.** | Rol başına tek menü kaldı. İyileştirme, ders sayfasında bir sekmedir ve raporlara girer. | Tamamlandı | 72 sayfa, üç ekran genişliği |
| 16 | **Yönlendirme ve kılavuz yoktu.** | Role özel hızlı tur; beş rol için ekran görüntülü PDF ve Word kılavuzu. | Tamamlandı | Word’de açıldı |

## Test sırasında bulunan ve düzeltilen hatalar

Arayüz gerçek bir senaryoyla denenirken şu hatalar ortaya çıktı ve giderildi:

1. A kitapçığı onaylandıktan sonra B kitapçığı eklemek için önce B’nin anahtarını elle girmek gerekiyordu. Artık kitapçık sayısı, eşleme ve anahtar birlikte kaydedilir.
2. Kitapçık karşılaştırması `O(n)` ile `O(n²)` gibi yalnızca üs veya işaretle ayrılan şıkları ayırt edemiyordu. Yanlış eşleme yapmıyor, boş bırakıyordu; artık doğru eşliyor.
3. Dönem notu tablosunda sağdaki düğmeler dar ekranda görünmüyordu.
4. Telefonda geniş tablolar bütün sayfayı kaydırıyordu.
5. Sınav kâğıdında E şıkkının dairesi doğru/yanlış işaretiyle üst üste geliyordu.
6. Veritabanı sürücüsünde yeni yayımlanan iki güvenlik açığı vardı. Sürücü güncellendi ve bütün testler yeniden çalıştırıldı.

## Teslim maddeleri

| İstenen | Durum | Açıklama |
| --- | --- | --- |
| GitHub bağlantısı ve README | **Hazır, gönderilmedi** | Depo hazır; geçmişinde gizli bilgi yok. Gönderim için GitHub girişi gerekiyor |
| Canlı adres | **Hazır, yayımlanmadı** | Üretim kipi yerelde denendi. Render ve MongoDB Atlas hesapları gerekiyor: [CANLI-YAYIN-REHBERI.md](CANLI-YAYIN-REHBERI.md) |
| Düzeltme açıklaması | Tamamlandı | Bu belge |
| Sesli video | Tamamlandı | 4 dakika 15 saniye, gerçek ekran kaydı. Anlatım bilgisayar sesidir. Paylaşım bağlantısı için Drive’a yüklenmesi gerekiyor |
| Rol bazlı resimli kılavuzlar | Tamamlandı | Beş rol, PDF ve Word |
| Örnek verisiz temiz sistem | Tamamlandı | Kurulum komutu yalnızca fakülte, bölüm, dönem, kural ve yönetici hesaplarını oluşturur |
| İlk yönetici hesapları | Tamamlandı | Dekanlık ve bölüm başkanı; ilk girişte şifre değişimi zorunlu |
| Teslim e-postası | Taslak hazır | [TESLIM-EPOSTASI.md](TESLIM-EPOSTASI.md). Gönderilmedi |

## Bilinen sınırlar

- Gerçek canlı sunucuda test yapılmadı. Yayından sonra rehberdeki kontrol listesi uygulanmalıdır.
- Form görüntüsünden okuma, gerçek telefon fotoğrafı veya üniversitenin resmî formuyla denenmedi. Sentetik görüntülerde yanlış okunan değer çıkmadı.
- Taranmış (metni olmayan) soru kitapçığı yapay zekâ olmadan okunamaz. PDF’te yalnızca yazı rengiyle işaretlenen cevap algılanmaz.
- Optik okuyucu yalnızca metin dosyası verdiği için sınav kâğıdı bu kayıttan yeniden çizilir. Formlar taranmışsa işaretler özgün görüntünün üzerine konur.
- Yapay zekâ yalnızca uydurma verilerle denendi. Gerçek öğrenci verisi için kurumun KVKK onayı gerekir.
- Birden fazla fakültede akademik takvim ortaktır.
- Üniversitenin tek oturum açma sistemi ve e-posta gönderimi bağlı değildir.
- Excel kitaplığının alt bağımlılıklarında bilinen güvenlik uyarıları vardır; etkisi [NPM-AUDIT-DEGERLENDIRMESI.md](NPM-AUDIT-DEGERLENDIRMESI.md) belgesinde açıklandı.

Ayrıntılar: [gereksinim matrisi](PROFESOR-SON-KONTROL-GEREKSINIM-MATRISI.md), [test sonuçları](TEST-SONUCLARI-2026-12-12.md).
