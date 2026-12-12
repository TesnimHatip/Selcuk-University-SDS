# Yerel OCR değerlendirmesi (isteğe bağlı madde)

Tarih: 01.12.2026. Sonuç: **uygulanmadı.** Bu madde zorunlu değildir ve teslimi engellemez.

## Değerlendirilen seçenek

Değerlendirilen seçenek, Node.js içinde çalışan WebAssembly tabanlı Tesseract'tır (`tesseract.js`).

- **Paket bilgisi:** npm kayıt bilgisi 01.12.2026'da okundu.
  - `tesseract.js` 7.0.0 sürümünün açılmış boyutu yaklaşık 1,4 MB'tır.
  - Bağımlılığı `tesseract.js-core` ^7.0.0'dır; bu paketin `latest` etiketi 6.1.2'yi gösteriyor ve açılmış boyutu yaklaşık 30,6 MB'tır.
  - Bağımlılıkları arasında `node-fetch` ve `opencollective-postinstall` bulunur.
- **Dil verisi:** Türkçe dil verisi (`tur.traineddata`) varsayılan olarak çalışma anında harici bir CDN'den indirilir. Çevrim dışı çalışmak için bu dosyanın projeye ayrıca eklenmesi gerekir.

## Neden uygulanmadı

1. **Güvenilir biçimde test edilemiyor.**
   - Doğruluğu ölçmek için gerçek taranmış sınav kâğıtları gerekir: el yazısı, düşük çözünürlüklü tarama, formül, tablo ve Türkçe karakterler.
   - Bu tür veriler projede yoktur. Gerçek öğrenci verisi kullanmak da yasaktır.
   - Yalnızca sentetik, temiz metinle yapılacak bir test, gerçek kullanımda doğruluk iddiası için yeterli olmaz.
2. **Bağımlılık ve ağ riski var.**
   - Yaklaşık 30 MB'lık ek bir WebAssembly çekirdeği eklenmesi gerekir.
   - Sürüm etiketlerinde tutarsızlık vardır (7.0.0 sürümü, `latest` etiketi 6.1.2'de olan bir çekirdeğe bağlı).
   - Varsayılan ayarda dil verisi harici bir sunucudan indirilir. Bu, onaylanmamış bir dış bağlantıdır.
3. **Akademik içerik için yetersiz.**
   - OCR denklemleri, kod girintisini ve tablo yapısını korumaz. Bu sistemde öncelik bu içeriklerin bozulmadan korunmasıdır.
   - Yanlış okunan bir soru metni cevap anahtarı incelemesini yanıltabilir.
4. **Mevcut davranış güvenli.**
   - Metin katmanı olmayan (taranmış) bir belge yüklendiğinde soru üretilmez.
   - Kullanıcıya açık bir uyarı gösterilir: “Belgede okunabilir metin katmanı yok (taranmış belge olabilir)…”.
   - Sorular elle girilebilir.
   - Dekanlık izin verirse yapay zekâ belge analizi kullanılabilir. Bu yol gerçek veride `AI_BLOCKED_DATABASES` ile kapalıdır.
   - Özgün belge her zaman indirilebilir.

## İleride uygulanırsa

- Dil verisi projeye eklenmeli ve harici indirme kapatılmalıdır.
- Gerçek ve izinli taranmış örneklerle doğruluk ölçülmelidir.
- OCR sonucu yalnızca “inceleme gerekli” işaretli bir taslak olmalı, hiçbir zaman otomatik onaylanmamalıdır.
