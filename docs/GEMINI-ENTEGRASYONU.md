# Google Gemini entegrasyonu (08.12.2026)

SDS'e ikinci yapay zekâ sağlayıcısı olarak Google Gemini eklendi. Resmî `@google/genai` SDK'sı (2.32.0, Node 20 uyumlu) kullanılır. Anthropic desteği değişmedi.

## Yapılandırma (`backend/.env`)

| Değişken | Değer |
| --- | --- |
| `AI_PROVIDER` | `gemini` (Anthropic için `anthropic`) |
| `GEMINI_API_KEY` | Kişisel Google AI Studio anahtarı. Yalnızca sunucuda tutulur. SDK anahtarı yalnızca `x-goog-api-key` başlığında gönderir. Yanıtlara, loglara, hata mesajlarına ve kayıtlara yazılmaz. `AI_API_KEY` Gemini için kullanılmaz. |
| `AI_MODEL` | Gemini için zorunlu. Doğrulanan model: **`gemini-3.5-flash-lite`** |
| `GEMINI_RETRY_ATTEMPTS` / `GEMINI_RETRY_BASE_MS` | Geçici hatalarda toplam deneme sayısı (varsayılan 3) ve ilk bekleme (varsayılan 2000 ms) |
| `AI_ENABLED`, `AI_TIMEOUT_MS`, `AI_BLOCKED_DATABASES` | Önceki anlamlarıyla aynı |

Gerçek `.env` dosyası `.gitignore` ile dışarıda tutulur ve teslim paketine konmaz. `.env.example` dosyasında yalnızca boş yer tutucular var.

## Mimari

- `services/ai/aiService.ts`: sağlayıcıdan bağımsız giriş noktasıdır (`runStructured`). Durum ve izin denetimleri, istek kaydı (`AiRequest`), Zod doğrulaması ve güvenli hata mesajları her iki sağlayıcıda ortaktır. Anthropic çağrısı aynen korunmuştur (`callAnthropic`).
- `services/ai/geminiProvider.ts`:
  - `models.get` ile model erişimini doğrular: model bu anahtarla var mı, `generateContent` destekliyor mu? Sonuç 10 dakika önbellekte tutulur.
  - Çağrıyı `models.generateContent` ile, `responseMimeType: application/json` ve aynı Zod şemasından üretilen `responseJsonSchema` ile yapar. Gemini'nin desteklemediği şema anahtarları çıkarılır; yanıt yine tam Zod şemasıyla doğrulanır.
  - Yanıtı ortak sonuç biçimine çevirir. Güvenlik engelleri (`SAFETY`, `PROHIBITED_CONTENT`, `promptFeedback.blockReason` …) "model reddetti" sayılır. `MAX_TOKENS`, boş yanıt ve JSON olmayan yanıt "geçersiz çıktı" sayılır.
  - Hataları güvenli Türkçe mesajlara çevirir: geçersiz anahtar, yetki, kota, bulunamayan model, 503 yoğunluk, zaman aşımı, bağlantı.
  - Listede görünüp üretimde 404 veren modeli "kullanılamıyor" olarak kaydeder ve yeniden istek göndermez.
- **Sınırlı yeniden deneme** (yalnızca Gemini):
  - Yeniden denenen hatalar: 500, 502, 503, 504, ağ hataları ve bekleme süresi bildirilen 429.
  - Bekleme: 2 sn, sonra 4 sn (±%20 sapmayla). `Retry-After` başlığı veya Google `RetryInfo` süresi varsa ona uyulur.
  - Tek bekleme en fazla 20 sn, toplam bekleme en fazla 45 sn.
  - Kota hatası (bekleme süresi bildirilmeyen 429) ve zaman aşımı yeniden denenmez.
  - **Başka bir modele otomatik geçilmez.** Anthropic'in sağlayıcı tarafı yedek model ayarı (`AI_FALLBACK_ENABLED`) Gemini'de etkisizdir.
- **Korunan kurallar:**
  - Dekanlık izni olmadan veri gönderilmez.
  - `AI_BLOCKED_DATABASES` listesindeki veritabanlarında yapay zekâ kapalıdır.
  - Öğrenci kimlikleri maskelenir; belgeler "yalnızca veri" olarak işaretlenir.
  - Yapay zekâ çıktısı yalnızca öneri olarak saklanır ve öğretim elemanı onayı gerekir; notlar hiçbir zaman doğrudan değiştirilmez.

## Testler

Yerel test sunucusuyla yapıldı; bu testlerde Google'a istek gitmez.

| Komut | Kapsam | Sonuç |
| --- | --- | --- |
| `npm run test:phase4:gemini` | Faz 4'ün 187 kontrolü Gemini sağlayıcısıyla: cevap anahtarı çıkarma (PDF dahil), ÖÇ eşleştirme, değerlendirme, puan önerisi, izinler, gizlilik, anahtar sızıntısı | 187/187 |
| `npm run test:gemini` | 49 kontrol: yapılandırma (anahtar/model eksik, yanlış model, `AI_ENABLED=false`, engelli veritabanı), model erişimi, hata türleri, 503/`Retry-After`/`RetryInfo` yeniden denemesi, deneme sınırı, üretimde 404, sızıntı taraması | 49/49 |
| `npm run test:phase4` | Anthropic regresyonu | 187/187 |

## Canlı doğrulama (gerçek Google Gemini API'si, yalnızca sentetik veri)

Komut: `npx tsx scripts/gemini-connection-test.ts --schemas`. Bu test veritabanına bağlanmaz. Gönderilen içerik yalnızca sabit sentetik cümlelerdir; anahtar yazdırılmaz.

| Adım | `gemini-3.5-flash-lite` |
| --- | --- |
| Model erişimi (`models.get`) | Başarılı |
| Düz metin üretimi | Başarılı (“5”) |
| Yapılandırılmış JSON | Başarılı ve doğrulandı: `{"durum":"TAMAM","toplam":5}` |
| SDS şeması: cevap anahtarı çıkarma | Google kabul etti, yanıt doğrulandı |
| SDS şeması: ÖÇ eşleştirme | Google kabul etti, yanıt doğrulandı |
| SDS şeması: akademik değerlendirme | Google kabul etti, yanıt doğrulandı |
| SDS şeması: açık uçlu puan önerisi | Google kabul etti, yanıt doğrulandı (bir 503 hatası 2 sn sonra yeniden denemeyle aşıldı) |

Aynı gün başka modellerde gözlenenler (temizlenmiş Google yanıtları):
- `gemini-3.8-flash` ve `gemini-3.7-flash`: sürekli `503 UNAVAILABLE` (“This model is currently experiencing high demand…”). Şemasız düz metinde de aynı hata alındı, yani neden şema değil, Google tarafındaki yoğunluktu.
- `gemini-3.5-flash`: düz metin başarılı, JSON isteği 503.
- `gemini-3.1-flash-lite`: bir kez 503, sonra başarılı.
- `gemini-2.5-flash`: listede görünüyor ama üretimde `404 NOT_FOUND` (“no longer available to new users”).

## Sınırlar

- Uygulama içindeki YZ akışları gerçek Gemini modeliyle uçtan uca çalıştırılmadı. Gerçek modelle yalnızca bağlantı testi ve dört şemanın sentetik örneği denendi.
- **Gerçek öğrenci kayıtlarıyla hiçbir test yapılmadı.** Gerçek veriyle kullanım için kurumsal KVKK onayı, Dekanlık izni ve Google'ın veri kullanım koşullarının incelenmesi gerekir. Ücretsiz katmanda Google gönderilen içeriği ürün geliştirmede kullanabilir.
- Model kullanılabilirliği ve çıktı kalitesi zamanla değişebilir. Model değiştirildiğinde bağlantı testi `--schemas` ile yeniden çalıştırılmalıdır.
