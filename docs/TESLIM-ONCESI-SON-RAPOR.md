# SDS — Teslim Öncesi Son Düzeltme ve Doğrulama Raporu (08.12.2026)

Kapsam: teslimden önceki son düzeltme talebi (sayısal doğrulama, A/B kitapçık eşlemesi, optik şablonlar, Bologna, arayüz sadeleştirme, atama, soru bankası, istatistik, raporlar, sürekli iyileştirme, YZ, güvenlik, testler ve paket).

Dosya düzeyinde değişiklik listesi `docs/DUZELTMELER-LISTESI.md` dosyasındadır. Test çıktılarının tamamı `docs/test-results-final-2026-12-08.txt` dosyasındadır.

Durum etiketleri:
- **Düzeltildi ve test edildi**
- **Uygulandı, tam test edilmedi**
- **Mevcut davranış doğrulandı**
- **Dış nedenle engelli**
- **Tamamlanmadı**

Veri güvenliği:
- `sds`, `sds_dev` ve `sds_demo` veritabanlarına yazılmadı, bu veritabanlarında seed ya da migration çalıştırılmadı.
- `sds_demo` salt okunur olarak denetlendi; kayıt sayıları başta ve sonda aynı: 4 sınav, 65 işlem kaydı, 9 kullanıcı, 2 optik şablon.
- Otomatik testler yalnızca sentetik veritabanlarında çalıştı: `sds_final_qa_test`, `sds_p4_test`, `sds_e2e_test`, `sds_completion_test`. Tarayıcı denemeleri için ayrıca geçici `sds_final_qa_ui` kullanıldı. Bu veritabanları sonunda silindi. Önceden var olan `sds_p3_test` olduğu gibi bırakıldı.
- Değerlendirme kuralı ve mevcut notlar değiştirilmedi. Arka uç yetkileri gevşetilmedi.

---

## 1. Sayısal doğrulama

| Madde | Durum |
| --- | --- |
| “jjjjjj” reddedilir (arayüz harf kabul etmez, arka uç 400 ve Türkçe mesaj döner) | Düzeltildi ve test edildi |
| “4”, “2.5” ve “2,5” kabul edilir; `NaN`, `Infinity`, `1e3`, “12abc” reddedilir | Düzeltildi ve test edildi |
| Boş değer 0 olarak saklanmaz; zorunlu alanda “… zorunludur” uyarısı verilir | Düzeltildi ve test edildi |
| Geçersiz yüzde, ağırlık ve eşik değerleri reddedilir | Düzeltildi ve test edildi |
| İçe aktarmalarda (proje notu XLSX, Bologna dosyası) sayı olmayan değer hata veya uyarı verir; 0 yazılmaz | Düzeltildi ve test edildi |
| Doğrudan API çağrısıyla kontrol atlatılamaz | Düzeltildi ve test edildi |
| Kimlik alanları (ders kodu, ÖÇ/PÇ kodu, öğrenci numarası, kitapçık, A–E) sayısal kurala tabi değildir | Mevcut davranış doğrulandı |

**Kök neden:** Arayüzdeki `Number('jjjjjj')` işlemi `NaN` üretiyordu. Bu değer JSON’da `null` oluyordu ve arka uç soru bankası puanında `null` değerini kabul ediyordu.

## 2. A/B kitapçık eşlemesi

| Madde | Durum |
| --- | --- |
| Notlar her öğrencinin kendi kitapçık anahtarıyla hesaplanır; eşleme kaydı notları değiştirmez | Düzeltildi ve test edildi |
| Eşleme eksikken analiz “Kısmi Analiz” olarak işaretlenir ve kapsamı gösterilir (ör. “9/18 öğrenci”) | Düzeltildi ve test edildi |
| Eksik veri %0 gösterilmez; çıktı yüzdesi yerine “Hesaplanamadı” yazar | Düzeltildi ve test edildi |
| B öğrencisi, eşleme yokken kendi kitapçık sırasıyla cevap, anahtar ve puanını görür | Düzeltildi ve test edildi |
| Eşleme arayüzü (cevap anahtarı adımı) ve analiz sayfasından “Eşlemeyi Tamamla” bağlantısı | Uygulandı ve tarayıcıda doğrulandı (eşlemesi kaldırılmış sınavda “Kısmi Analiz — kitapçık eşleştirmesi eksik”, “15/30 öğrenci”; bağlantı 2. adımdaki “Kitapçık Soru Eşlemesi” bölümünü açtı) |
| Hatalı eşleme reddedilir; kayıtlı eşlemeyi değiştirmek gerekçe ister; değişiklik işlem kaydına ve anahtar geçmişine yazılır | Düzeltildi ve test edildi |
| Raporlar, MÜDEK tablosu, PÇ hesabı ve YZ kanıtı kısmi kapsamı belirtir | Düzeltildi ve test edildi (rapor); PÇ/YZ uygulandı, tam test edilmedi |

## 3. Optik şablonlar

| Madde | Durum |
| --- | --- |
| Değişmeyen kayıt yeni sürüm oluşturmaz (“Değişiklik yok”). Yalnızca bilgi düzeltmesinde sürüm aynı kalır. Bu, açıklanamayan “v3” sürümünün nedeniydi. | Düzeltildi ve test edildi |
| Geçerli sürüm ve toplam sürüm sayısı gösterilir; yapılandırılmış ve okunan kodlama ayrı yazılır | Uygulandı, tam test edilmedi |
| Tamamlanmış sınav kendi şablon sürümünü korur | Mevcut davranış doğrulandı (test eklendi) |
| Katılım etiketleri: “Optik kaydı yok” (çoktan seçmeli/karma), “Sınava girmedi” (açık uçlu), “Kontrol Gerekli” (eşleştirme sekmesi) | Düzeltildi ve test edildi (ilk iki etiket); “Kontrol Gerekli” uygulandı |

## 4. Bologna

| Madde | Durum |
| --- | --- |
| Resmî Selçuk Bologna sitesinden canlı ders alma. Kaynaklar: program ders sayfası ve sitenin kendi kullandığı herkese açık ayrıntı isteği. Giriş gerekmez, koruma aşılmaz. | Düzeltildi ve test edildi |
| Uygulama üzerinden canlı deneme: 116 ders önizlemeye geldi (kod, dönem, AKTS, T/U, tür, ÖÇ). Onaylanmadan hiçbir ders değişmedi. | Doğrulandı (geçici veritabanında, uygulanmadı) |
| TLS sorunu: Sitenin sertifika zinciri eksik olduğu için Node yalnızca kendi CA listesiyle bağlanamıyordu. Bu nedenle canlı alma, profesörün bilgisayarında “ulaşılamadı” hatası verebilirdi. Çözüm: Node CA listesi işletim sistemi sertifika deposuyla birlikte kullanılıyor; doğrulama açık kalıyor. | Düzeltildi ve test edildi (`NODE_USE_SYSTEM_CA` olmadan 116 ders) |
| Yalnızca `bolognayeni.selcuk.edu.tr` adresleri kabul edilir | Düzeltildi ve test edildi |
| Dosyadan içe aktarma korundu | Mevcut davranış doğrulandı |
| Ulusal kredi sitede yayımlanmadığı için boş bırakılır (uydurulmaz) | Dış nedenle engelli |
| Sitenin sayfa yapısı değişirse okuma bozulur (açık hata verir) | Dış risk |

## 5. Arayüz sadeleştirme ve gezinme

| Madde | Durum |
| --- | --- |
| Dekanlık üst menüsünde yalnızca “Yönetim Paneli” var. Tüm işlevler (raporlar, arşiv, sürekli iyileştirme, soru bankası, dönemler, dersler…) panelin sol menüsünde. | Uygulandı ve tarayıcıda doğrulandı |
| Bölüm başkanı için tek “Bölüm Yönetimi” alanı (bölüm sayfaları + kullanıcılar, şifre talepleri, işlem kayıtları) | Uygulandı ve tarayıcıda doğrulandı |
| 28 uzun sayfa açıklaması kısaltıldı | Uygulandı (derleme) |
| Dönem kartındaki ders sayısı değiştirilmedi | Mevcut davranış korundu |
| Altı adımlı sınav sihirbazının yerleşimi değiştirilmedi (bildirilen hata yok; son anda risk alınmadı) | Tamamlanmadı (bilinçli) |

## 6. Öğretim elemanı atama ve “Geri Al”

| Madde | Durum |
| --- | --- |
| Bölümü olmayan (ders vermeyen) Dekanlık hesabı listede yok; arka uç atamayı reddeder | Düzeltildi ve test edildi |
| Yardımcı, yardımcı atama işlemlerinde “Geri Al” düğmesini görmez | Düzeltildi ve test edildi |
| Arka uç yardımcının geri alma denemesini 403 ile reddeder | Mevcut davranış doğrulandı |

## 7. Soru bankası

| Madde | Durum |
| --- | --- |
| Puan zorunlu ve sayısal (0 < puan ≤ 1000, ondalık kabul) | Düzeltildi ve test edildi (tarayıcıda: “jjjjjj” yazılamadı ve Türkçe uyarı çıktı; “7,5” kaydedildi ve “Puan 7,5” göründü) |
| Kayıtlı soruyu düzenleme (eski/yeni değer işlem kaydında) | Düzeltildi ve test edildi (düzenleme penceresi tarayıcıda da denendi) |
| Açık uçlu soruda rubrik isteğe bağlı | Düzeltildi ve test edildi |
| Tamamlanmış sınavın içeriği ve notları bankadan kullanımla değişmez; soru numarası sınırlıdır | Düzeltildi ve test edildi |
| Görünürlük (Kişisel/Ders/Bölüm) | Mevcut davranış doğrulandı (Faz 4 testi) |

## 8. İstatistik (dönem değerlendirmesi)

| Madde | Durum |
| --- | --- |
| Final gibi planlı bir bileşen eksikse “Ön değerlendirme — kesinleşmedi” etiketi gösterilir. Etiket sayfada, dönem karşılaştırmasında, dönem raporunda ve bölüm raporunda yer alır. Bu durumda kesinleştirme yapılamaz. | Düzeltildi ve test edildi |

## 9. Raporlar (PDF / XLSX / DOCX / MÜDEK)

| Madde | Durum |
| --- | --- |
| Ortak tasarım: lacivert başlık ve altın çizgi, not kutusu, başlık ile içerik birlikte | Düzeltildi ve test edildi (PDF görsel olarak incelendi) |
| Tablo başlığı her sayfada tekrarlanır; satırlar dönüşümlü renkli; sayılar sağa hizalı; sütun genişliği içeriğe göre | Düzeltildi ve test edildi |
| 8’den fazla sütunlu tablolarda yatay sayfa; PDF/DOCX’te sayfa numarası | Düzeltildi ve test edildi |
| XLSX’te sayılar sayı hücresi | Düzeltildi ve test edildi |
| Kısmi kapsam ve ön değerlendirme notları rapor başında | Düzeltildi ve test edildi |
| Arşivlenmiş raporların değerleri değişmez (model olarak saklanır) | Mevcut davranış doğrulandı |
| DOCX’in Word’de açılması | Uygulandı, tam test edilmedi (XML geçerliliği denetlendi; Word ile açılmadı) |

## 10. Sürekli iyileştirme

| Madde | Durum |
| --- | --- |
| “Tamamlandı” ve “İptal” için gerekçe zorunlu (en az 5 karakter); arayüzde ve arka uçta uygulanır; gerekçe geçmişte saklanır | Düzeltildi ve test edildi (tarayıcıda: gerekçe girilmeden “Kaydet” pasif; kayıttan sonra durum “Tamamlandı”, gerekçe geçmişte) |
| İzleme sonucunda kısmi ölçüm için “Kısmi veri” notu | Uygulandı, tam test edilmedi |

## 11. Yapay zekâ ve güvenlik

| Madde | Durum |
| --- | --- |
| YZ akışları yerel test sunucusuyla (gerçek model değil) test edildi. YZ notları doğrudan değiştirmez. Anahtar yalnızca arka uçta tutulur. | Mevcut davranış doğrulandı |
| Gerçek bir YZ modeliyle canlı test | Dış nedenle engelli (API anahtarı yok; ücretli servis açılmadı) |
| Yetki atlatma denemeleri: token yok → 401, yetkisiz rol → 403, sorgu enjeksiyonu → 400 | Düzeltildi ve test edildi |
| `npm audit`: mongoose yüksek önemli açığı 8.24.12 yamasıyla giderildi; tüm paketler yeni sürümle yeniden geçti | Düzeltildi ve test edildi |
| `npm audit`: 6 orta önemli açık kaldı (exceljs → archiver → glob). Düzeltme exceljs’i kıran bir sürüm değişikliği gerektiriyor; uygulama glob’a kullanıcı girdisi vermiyor. | Tamamlanmadı (kabul edilen risk) |
| ZIP sızıntı taraması: `.env`, anahtar, JWT değeri, özel anahtar, `node_modules`, `dist`, `uploads` yok | Doğrulandı |

## 12. Testler, paket ve temiz kurulum

**Testler (en son kod, mongoose 8.24.12):**

| Paket | Sonuç |
| --- | --- |
| smoke | 59/59 |
| sınav iş akışı | 94/94 |
| Faz 3 | 123/123; 1 kontrol bilerek atlandı (gerçek `sds` yedeğinin kopyasını gerektirir) |
| Faz 4 | 187/187 |
| uçtan uca | 75/75 |
| tamamlama | 71/71 |
| seed koruması | 23/23 |
| **final QA (yeni)** | **66/66** |
| OMR dayanıklılık | önceki ölçümle aynı; kendinden emin yanlış değer 0 |

Toplam: **698 başarılı, 0 hatalı, 1 bilerek atlanan.** İki projede de tip denetimi ve derleme başarılı.

**Paket:** `SDS-Selcuk-Universitesi-Bitirme-Projesi-FINAL.zip` — temiz kurulum sonuçları aşağıdadır.

ZIP boş bir geçici klasöre açıldı ve sıfırdan kuruldu (gerçek veritabanlarına dokunulmadı):

| Adım | Sonuç |
| --- | --- |
| Açılan dosya | 254; `node_modules` yok, `.env` yok |
| Arka uç `npm ci` + derleme | Başarılı |
| Ön uç `npm ci` + derleme | Başarılı (17 dosya) |
| `.env` | `.env.example` dosyasından üretildi (yeni gizli anahtar, `sds_final_qa_test`, port 5021) |
| Seed | Başarılı |
| Sağlık kontrolü | `status: ok`, bekleyen migration yok |
| Dekan girişi / token’sız istek | 200 / 401 |
| smoke | 59/59 |
| sınav iş akışı | 94/94 |
| final QA (açılan kopyadan) | 66/66 |
| Sonrasında açık port | Yok |

Not: Bu temiz kurulum, belgeler güncellenmeden önceki pakette yapıldı. Son pakette yalnızca belge dosyaları farklıdır; kod dosyalarının aynı olduğu manifest karşılaştırmasıyla denetlendi.

**Hâlâ doğrulanmamış olanlar (dürüst durum):**
- Gerçek YZ modeliyle canlı kullanım.
- Gerçek telefon fotoğraflarıyla ve resmî optik formlarla OMR.
- Kurumsal tek oturum açma (SSO): servis yok.
- Ulusal kredi bilgisi.
- DOCX dosyasının Microsoft Word ile açılması.
- Optik şablon listesinde sürüm sayısı ve kodlama gösterimi ile iyileştirme izlemesindeki “Kısmi veri” notu tarayıcıda ayrıca denenmedi (arka uç davranışı test edildi).

Sistemin tamamının kusursuz olduğu iddia edilmez. Yukarıdaki tablolar, neyin test edildiğini ve neyin edilmediğini ayrı ayrı gösterir.

---

## Ek — Google Gemini entegrasyonu (08.12.2026)

Bu rapordaki önceki tespitler geçerliliğini korur. Önceki “Gerçek bir YZ modeliyle canlı test — Dış nedenle engelli” maddesi kısmen güncellendi: Gemini ile **sentetik verili** canlı test yapıldı (aşağıda); gerçek öğrenci verisiyle test yapılmadı.

- **Test sonuçları (08.12.2026, en son kod):** 11 paketin hepsi başarılı. smoke 59, sınav iş akışı 94, Faz 3 123 (+1 bilerek atlanan), Faz 4 Anthropic 187, uçtan uca 75, tamamlama 71, seed koruması 23, final QA 66, **Faz 4 Gemini 187**, **Gemini yapılandırma/hata/yeniden deneme 49** kontrol; OMR kendinden emin yanlış değer 0. Toplam **934 başarılı, 0 hatalı**. Çıktılar: `docs/test-results-gemini-2026-12-08.txt`.
- **Canlı Gemini (gerçek Google API'si, yalnızca sentetik veri):** `gemini-3.5-flash-lite` ile model erişimi, düz metin üretimi, yapılandırılmış JSON ve SDS'in dört YZ çıktı şemasının tamamı başarılı oldu. Veritabanına bağlanılmadı, öğrenci verisi gönderilmedi.
- **Değişmeyen sınırlar:** Gerçek öğrenci kayıtlarıyla hiçbir YZ testi yapılmadı. Uygulama içi YZ akışları gerçek modelle uçtan uca çalıştırılmadı (sahte sunucuyla test edildi). Anthropic canlı denenmedi. Gerçek telefon fotoğraflarıyla OMR, SSO, ulusal kredi ve DOCX'in Word'de açılması da doğrulanmadı.
- Ayrıntılar: `docs/GEMINI-ENTEGRASYONU.md`; bağımlılık bulguları: `docs/NPM-AUDIT-DEGERLENDIRMESI.md`.
