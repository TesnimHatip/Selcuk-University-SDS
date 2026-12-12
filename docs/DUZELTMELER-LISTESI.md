# Teslim Öncesi Son Düzeltmeler Listesi (07–08.12.2026)

Bu liste, teslimden önceki son düzeltme turunda koda yapılan değişiklikleri dosya düzeyinde özetler. Değerlendirme kuralı değiştirilmedi. Mevcut öğrenci notları değiştirilmedi. Arka uç yetkileri gevşetilmedi. `sds`, `sds_dev` ve `sds_demo` veritabanlarına yazılmadı. Testler yalnızca geçici `sds_final_qa_test` ve testlerin kendi sentetik veritabanlarında çalıştırıldı.

Durum etiketleri: **D+T** = düzeltildi ve otomatik test edildi · **D** = uygulandı, tam test edilmedi · **M** = mevcut davranış doğrulandı.

## 1. Sayısal doğrulama (D+T)

| Değişiklik | Dosyalar |
| --- | --- |
| Ortak katı ondalık ayrıştırıcı. Nokta ve Türkçe virgül kabul edilir. `NaN`, `Infinity`, `1e3`, `12abc` ve `4 5` reddedilir. Boş değer “eksik” sayılır, 0 sayılmaz. | `backend/src/utils/number.ts`, `frontend/src/lib/number.ts` |
| `NumberField` bileşeni. Harf girişini engeller ve Türkçe hata mesajı verir. Kurallar: zorunlu, en az, en çok, 0’dan büyük, tam sayı. | `frontend/src/components/ui/FormControls.tsx` |
| Sayı alanlar `NumberField` / `parseDecimal` kullanacak şekilde güncellendi. | Soru Bankası, YZ ayarları, optik şablonlar, değerlendirme kuralları, puanlar ve bonus, açık uçlu puanlama, program çıktıları, çıktı eşleştirme, cevap anahtarı inceleme, iyileştirme sayfaları |
| Arka uç zod iletileri Türkçeleştirildi (`z.config(z.locales.tr())`). Soru bankası puanı zorunlu hâle getirildi (0 < puan ≤ 1000). | `backend/src/app.ts`, `backend/src/validators/phase4Validators.ts` |
| İçe aktarmalar katı ayrıştırıcıyı kullanır. Proje notları sayı değilse hata olarak raporlanır. Bologna dosyasındaki sayı olmayan değer boş bırakılır ve uyarı verilir. | `services/files/spreadsheetParser.ts`, `services/bologna/bolognaParser.ts` |

**Kök neden:** Arayüzde `Number('jjjjjj')` işlemi `NaN` üretiyordu. Bu değer JSON’a `null` olarak gidiyordu ve arka uç soru bankası puanında `null` değerini kabul ediyordu.

## 2. A/B kitapçık eşlemesi ve kısmi analiz (D+T)

Öğrencilerin notları her zaman kendi kitapçıklarının anahtarıyla hesaplanır; eşleme notu değiştirmez. Önceden eşlemesi eksik kitapçıktaki öğrenciler analizden sessizce düşüyordu ve çıktı yüzdeleri 0 görünüyordu.

| Değişiklik | Dosyalar |
| --- | --- |
| `coverage` bilgisi eklendi: analiz edilen ve sınava giren öğrenci sayısı, kitapçığa göre dışarıda kalanlar. Çıktı durumu `KISMI_ANALIZ` ve kapsam etiketi (ör. “9/18 öğrenci”) eklendi. | `services/analysis/analysisService.ts` |
| Eşlemesi olmayan öğrencinin ayrıntısı kendi kitapçık sırasıyla gösterilir (cevap, doğru cevap, puan). Bu öğrencinin çıktı yüzdesi 0 yerine `null` (“Hesaplanamadı”) olur. | `services/analysis/analysisService.ts`, `pages/exams/ExamAnalysisPage.tsx` |
| “Kısmi Analiz” bandı, “Eşlemeyi Tamamla” bağlantısı ve kapsam sütunları eklendi. | `pages/exams/ExamAnalysisPage.tsx`, `pages/exams/components/CanonicalMapPanel.tsx` |
| Kaydedilmiş eşlemeyi değiştirmek gerekçe ister. Değişiklik işlem kaydına ve cevap anahtarı geçmişine yazılır. | `services/exams/examService.ts` |
| Raporlar, MÜDEK tablosu, PÇ hesabı ve YZ kanıtı kısmi kapsamı açıkça belirtir. Bölüm özetinde kısmi çıktılar “eşik altı” olarak sayılmaz. | `services/reports/reportModel.ts`, `services/programOutcomeService.ts`, `services/ai/evaluationService.ts` |

## 3. Optik şablonlar (D+T)

| Değişiklik | Dosyalar |
| --- | --- |
| Yeni sürüm yalnızca alan düzeni, kodlama veya anahtar satırı kuralı değişince oluşur. Yalnızca bilgi değişikliğinde sürüm aynı kalır. Hiçbir şey değişmediyse kayıt “Değişiklik yok” mesajıyla reddedilir. Bu, açıklanamayan “v3” sorununun nedeniydi. | `services/opticalTemplateService.ts`, `controllers/adminController.ts` |
| Liste “vN geçerli · X sürüm” biçiminde gösterilir. Önizlemede yapılandırılmış ve okunan kodlama ayrı yazılır. | `pages/admin/OpticalTemplatesPage.tsx`, `services/files/opticalTextParser.ts` |
| Katılım etiketleri düzeltildi: “Optik kaydı yok” (çoktan seçmeli/karma), “Sınava girmedi” (açık uçlu), “Kontrol Gerekli” (eşleştirme sekmesi). | `analysisService.ts`, `GradesStep.tsx`, `MatchingStep.tsx` |
| Tamamlanmış sınav kendi şablon sürümünü korur (M; test eklendi). | — |

## 4. Bologna (D+T, canlı okuma elle doğrulandı)

| Değişiklik | Dosyalar |
| --- | --- |
| Selçuk Üniversitesi Bologna sitesi sağlayıcısı (`SELCUK_WEB`) eklendi. Program ders sayfasını ve sitenin kendi kullandığı herkese açık ayrıntı isteğini okur. Yalnızca `bolognayeni.selcuk.edu.tr` adresleri kabul edilir. Varsayılan adres Bilgisayar Mühendisliği programıdır. Ulusal kredi sitede yayımlanmadığı için boş bırakılır. | `services/bologna/selcukBolognaWeb.ts`, `services/bologna/bolognaProviders.ts`, `controllers/departmentController.ts`, `routes/departmentRoutes.ts`, `models/Bologna.ts` |
| Ders kodu kuralı sitedeki sayısal kodları (ör. 3301151) da kabul eder. | `models/Course.ts` |
| Arayüze program adresi alanı ve “Resmî site” rozeti eklendi. Dosyadan içe aktarma korunur. | `pages/department/BolognaPages.tsx` |

## 5. Gezinme ve arayüz sadeleştirme (D; derleme ve tip denetimi)

| Değişiklik | Dosyalar |
| --- | --- |
| Dekanlık üst menüsünde yalnızca “Yönetim Paneli” bulunur. Raporlar, arşiv, sürekli iyileştirme, soru bankası, dönemler ve dersler panelin sol menüsündedir. | `components/layout/ManagementNav.tsx` (yeni), `components/layout/AppLayout.tsx`, `pages/admin/AdminLayout.tsx` |
| Bölüm başkanı için tek bir “Bölüm Yönetimi” alanı oluşturuldu. Bölüm sayfaları ile kullanıcı, şifre talebi ve işlem kaydı sayfaları aynı sol menüdedir. | `pages/department/DepartmentLayout.tsx`, `ManagementNav.tsx` |
| Uzun sayfa açıklamaları kısaltıldı (28 metin). | çeşitli sayfalar |
| Dönem kartındaki ders sayısı değiştirilmedi. | — |

## 6. Atama ve “Geri Al” (D+T)

| Değişiklik | Dosyalar |
| --- | --- |
| Öğretim elemanı listesinde bölümü olmayan Dekanlık hesapları yer almaz. Arka uç da bu hesabın atanmasını reddeder. | `services/courseService.ts` (`teachingEligibilityFilter`), `controllers/departmentController.ts` |
| “Geri Al” düğmesi yalnızca yetkili kullanıcıya gösterilir. Örneğin yardımcı, yardımcı atama işlemlerinde bu düğmeyi görmez. Arka uç zaten 403 dönüyordu (M). | `services/undoService.ts`, `controllers/courseController.ts` |

## 7. Soru bankası (D+T)

- Puan zorunlu ve sayısal; ondalık kabul edilir.
- “Düzenle” penceresi eklendi. Güncellemenin eski ve yeni değeri işlem kaydına yazılır.
- Açık uçlu soruda rubrik isteğe bağlıdır.
- Soru numarası sınavın soru sayısıyla sınırlıdır.
- Tamamlanmış sınavda bankadan kullanım yalnızca kayıt olarak tutulur; sınavın içeriği ve notları değişmez.

Dosyalar: `services/questionBankService.ts`, `pages/phase4/QuestionBankPage.tsx`.

## 8. Dönem değerlendirmesi ve sürekli iyileştirme (D+T)

| Değişiklik | Dosyalar |
| --- | --- |
| Planlanan bir bileşen (ör. final) eksikse değerler “Ön değerlendirme — kesinleşmedi” olarak etiketlenir. Etiket şu yerlerde görünür: sayfa, dönem karşılaştırması, dönem raporu, bölüm raporu. | `services/termEvaluationService.ts`, `services/academicHistoryService.ts`, `services/reports/reportModel.ts`, `TermEvaluationPage.tsx`, `TermComparisonPage.tsx` |
| “Tamamlandı” ve “İptal” durumları en az 5 karakterlik gerekçe ister; bu kural arayüzde ve arka uçta uygulanır. İzleme sonucuna “Kısmi veri” notu eklenir. | `validators/phase4Validators.ts`, `services/academicHistoryService.ts`, `pages/phase4/ImprovementPage.tsx` |

## 9. Raporlar (D+T)

`services/reports/reportRender.ts` yeniden düzenlendi:
- PDF, DOCX ve XLSX’te ortak renk düzeni, not kutusu ve başlık–içerik birlikteliği.
- Tablo başlığı her sayfada tekrarlanır; satırlar dönüşümlü renklidir; sayılar sağa hizalıdır; sütun genişlikleri içeriğe göre belirlenir.
- 8’den fazla sütunlu tablo içeren raporlar yatay sayfa kullanır.
- PDF ve DOCX’te sayfa numarası vardır.
- XLSX’te sayısal hücreler sayı türündedir.

Hesaplama kodu değişmedi. Arşivlenmiş raporlar model olarak saklandığından değerleri aynı kalır.

## 10. Testler

- `backend/scripts/final-qa-test.ts` (yeni) ve `npm run test:final-qa`: 66 kontrol. Test `sds_final_qa_test` üzerinde çalışır ve bitince bu veritabanını siler.
- Mevcut tüm paketler yeniden çalıştırıldı. Sonuçlar `docs/test-results-final-*.txt` dosyalarındadır.

## 11. Google Gemini sağlayıcısı (08.12.2026)

- `backend/src/services/ai/geminiProvider.ts` (yeni): resmî `@google/genai` SDK'sı; `models.get` ile model doğrulama (önbellekli); `responseJsonSchema` ile yapılandırılmış çıktı; güvenli Türkçe hata mesajları; sınırlı yeniden deneme (503/500/502/504, ipuçlu 429; `Retry-After`/`RetryInfo`; en çok 3 deneme); üretimde 404 veren modeli hatırlama; tanı yardımcıları.
- `backend/src/services/ai/aiService.ts`: sağlayıcı bağımsız çağrı (`callAnthropic` aynen korundu, `callGemini` eklendi); durum denetimleri (GEMINI_API_KEY, AI_MODEL zorunlu, Anthropic model adı uyarısı).
- `backend/src/config/env.ts`: `GEMINI_API_KEY`, `GEMINI_RETRY_ATTEMPTS`, `GEMINI_RETRY_BASE_MS`; Gemini için varsayılan model yok.
- Dört YZ çıktı şeması tanı testi için dışa açıldı (`export`), davranış değişmedi.
- `backend/scripts/gemini-connection-test.ts` (yeni): güvenli canlı bağlantı testi (`--model-only`, `--list-models`, `--schemas`).
- `backend/scripts/gemini-provider-test.ts` (yeni, 49 kontrol); `phase4-test.ts --gemini` (187 kontrol Gemini ile); `fixtures/aiFixtureServer.ts` Gemini API biçimi ve hata senaryoları.
- `backend/.env.example`: Gemini yer tutucuları, doğrulanmış model `gemini-3.5-flash-lite`; `README.md`, `docs/GEMINI-ENTEGRASYONU.md`, `docs/NPM-AUDIT-DEGERLENDIRMESI.md`.
