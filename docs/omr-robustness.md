# OMR dayanıklılık ölçümü (yalnızca sentetik görüntüler)

Komut: `npx tsx scripts/omr-robustness.ts` — 12 form × 40 soru, 01.12.2026 (PDF satırı: 6 form × 2 kapsayıcı). **Gerçek telefon fotoğrafı değildir.** Gerçek perspektif (izdüşüm) bozulması, gölge, kâğıt kıvrımı, kurşun kalem silintisi ve farklı yazıcı/tarayıcılar test edilmedi.

| Durum | Hizalandı | Öğrenci no doğru | Cevap doğruluğu | İncelemeye giden form | Kendinden emin YANLIŞ değer |
| --- | --- | --- | --- | --- | --- |
| Temiz PNG (150 dpi) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| JPEG kalite 50 | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Düşük çözünürlük (%50, ~75 dpi) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Çok düşük çözünürlük (%30) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Yüksek çözünürlük (300 dpi) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Gri tonlamalı JPEG | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Kenar boşluklu kadraj (%92, kaydırılmış) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Uzak çekim (%75, fon üzerinde) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| 2° döndürme | 12/12 | 12/12 | %100.0 | 0 | 0 |
| 5° döndürme | 12/12 | 12/12 | %100.0 | 0 | 0 |
| 10° döndürme | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Yamukluk (hafif eğme, afin) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Bulanıklık (sigma 1,5) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Güçlü bulanıklık (sigma 4) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Düzensiz ışık (köşeye doğru koyulaşan) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Yan çevrilmiş (90°, EXIF yok) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Ters çevrilmiş (180°) | 12/12 | 12/12 | %100.0 | 0 | 0 |
| Kırpılmış (bir köşe işareti dışarıda) | 0/12 | 0/12 | %9.0 | 12 | 0 |
| PDF içinde PNG (Flate) ve JPEG (DCT) sayfa | 12/12 | 12/12 | %100.0 | 0 | 0 |

HEIC/HEIF (iPhone varsayılanı): HEVC kod çözücü yok; sharp 0.35.5 / libheif 1.23.5 yalnızca .avif (AV1) okuyabiliyor, HEIC desteklenmiyor. Uygulama yalnızca JPG/JPEG/PNG/PDF kabul eder; arayüz HEIC dosyasında kullanıcıya iPhone'da “En Uyumlu” (JPG) ayarını önerir.
Vektörel (yalnızca çizim/metin) PDF: sayfa görüntüsü olmadığından açık hata mesajıyla reddedilir.

## Biçim durumu

| Biçim | Durum |
| --- | --- |
| JPG/JPEG, PNG | Destekleniyor (sentetik testlerle doğrulandı) |
| PDF içinde JPEG (DCT) sayfa görüntüsü | Destekleniyor (sentetik) |
| PDF içinde PNG/Flate (öngörücülü dâhil) sayfa görüntüsü | Destekleniyor (sentetik; pdfjs ile çözülür) |
| PDF içinde CCITT/JBIG2/JPX sayfa | pdfjs çözebilir, ancak **test edilmedi** |
| Vektörel PDF (görüntüsüz) | Desteklenmiyor, açık hata mesajı |
| HEIC/HEIF | Desteklenmiyor (kod çözücü yok); arayüz uyarır |
| Gerçek telefon fotoğrafı, resmî üniversite optik formu | **Test edilmedi** |

Toplam kendinden emin yanlış değer: 0
