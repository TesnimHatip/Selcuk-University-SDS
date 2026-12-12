# Gereksinim Matrisi — nihai doğrulama (01.12.2026; son düzeltmeler 08.12.2026)

Kaynak: `Sinav_Basarisi_Analiz_Degerlendirme_Sistemi_Yonerge.docx` (resmî yönerge) ve Faz 4 talimatı. Ek açıklamalar **[EK]** olarak işaretlidir.

Durumlar: **TAMAMLANDI** · **KISMEN TAMAMLANDI** · **YAPILMADI**. Bir satır, yalnızca uygulaması ve uygun doğrulaması gerçekten başarılıysa TAMAMLANDI olarak işaretlenmiştir.

Sütunlar: Ö = ön yüz, A = arka uç, V = veritabanı, Y = yetki ve girdi doğrulaması (✓ var, ~ kısmen, — yok/gerekmez).

## Test kanıtları — son düzeltme turu (08.12.2026, gerçek çalıştırma, en son kod)

Tüm paketler son kodla ve mongoose 8.24.12 ile yeniden çalıştırıldı. Çıktıların tamamı `docs/test-results-final-2026-12-08.txt` dosyasındadır. Yalnızca sentetik test veritabanları kullanıldı: `sds_final_qa_test` her paketten önce yeniden seed edildi ve sonunda silindi. `sds`, `sds_dev` ve `sds_demo` kullanılmadı; `sds_demo` kayıt sayıları değişmedi (4 sınav, 65 işlem kaydı).

| Test paketi | Veritabanı | Sonuç |
| --- | --- | --- |
| `test:smoke` | `sds_final_qa_test` | 59 başarılı, 0 hatalı |
| `test:exams` | `sds_final_qa_test` | 94 başarılı, 0 hatalı |
| `test:phase3` | `sds_final_qa_test` | 123 başarılı, 0 hatalı, 1 atlanan (yedek kopyasında migration; gerçek `sds` yedeği gerektirdiği için bilerek atlandı) |
| `test:phase4` | `sds_p4_test` + yerel YZ test sunucusu (gerçek model değil) | 187 başarılı, 0 hatalı |
| `test:e2e` | `sds_e2e_test` + yerel YZ test sunucusu | 75 başarılı, 0 hatalı |
| `test:completion` | `sds_completion_test` | 71 başarılı, 0 hatalı |
| `test:seed-guard` | geçici | 23 başarılı, 0 hatalı |
| `test:omr-robustness` | — | önceki ölçümle aynı; kendinden emin yanlış değer 0 |
| **`test:final-qa` (yeni, 66 kontrol)** | `sds_final_qa_test` (sonunda silinir) | 66 başarılı, 0 hatalı |
| Arka uç/ön yüz `tsc --noEmit` ve `npm run build` | — | başarılı |
| `npm audit` | — | ön yüz 0 açık. Arka uç: yüksek önemli mongoose açığı 8.24.12 yamasıyla giderildi. 6 orta önemli açık kaldı (exceljs → archiver → glob); düzeltmesi exceljs’i kıran bir sürüm değişikliği gerektirir ve uygulama glob’a kullanıcı girdisi vermez. |
| Tarayıcı kontrolü (geçici `sds_final_qa_ui`, sonra silindi) | — | Dekanlık üst menüsü yalnızca “Yönetim Paneli”; sol menüden Raporlar ve Arşiv açıldı, panel korundu. Bölüm başkanında tek “Bölüm Yönetimi”. Bologna penceresinde resmî adres hazır geliyor. Canlı okuma uygulama üzerinden: 116 ders önizlemeye geldi, uygulanmadı. |

**Toplam: 698 otomatik kontrol başarılı, 0 hatalı, 1 bilerek atlanan.**

## Test kanıtları (01.12.2026, gerçek çalıştırma, son kod üzerinde)

| Test paketi | Veritabanı | Sonuç | Çıktı |
| ----------- | ---------- | ----- | ----- |
| `npm run test:smoke` (Faz 1) | `sds_p3_test` (sentetik) | 59 başarılı, 0 hatalı | `docs/test-results-phase1-smoke.txt` |
| `npm run test:exams` (Faz 2) | `sds_p3_test` | 94 başarılı, 0 hatalı | `docs/test-results-phase2-exams.txt` |
| `npm run test:phase3` (Faz 3, hocanın örnek dosyaları ve yedek kopyasında migration) | `sds_p3_test` | 130 başarılı, 0 hatalı, 0 atlanan | `docs/test-results-phase3.txt` |
| `npm run test:phase4` (Faz 4, E1–E3, 9 kabul kriteri) | `sds_p4_test` (sentetik) + yerel YZ **test sunucusu** | 187 başarılı, 0 hatalı | `docs/test-results-phase4.txt` |
| `npm run test:e2e` (26 adımlık iş akışı, iki dönem, tek kesintisiz senaryo) | `sds_e2e_test` (sentetik) + yerel YZ **test sunucusu** | 75 başarılı, 0 hatalı | `docs/test-results-e2e.txt` |
| `npm run test:omr-robustness` (sentetik görüntü bozulmaları) | — | 18 bozulma durumu × 12 form × 40 soru + PDF kapsayıcı (PNG/Flate ve JPEG); 17 durumda ve PDF satırında %100 doğru, kırpılmış form incelemeye gönderildi; kendinden emin yanlış değer 0 | `docs/omr-robustness.md` |
| `npm run test:completion` (içerik koruma, PÇ mimarisi, PDF içinde PNG optik form, sınav silinince görsellerin silinmesi) | `sds_completion_test` (sentetik, test sonunda silinir) | 71 başarılı, 0 hatalı | `docs/test-results-completion.txt` |
| `npm run test:seed-guard` (seed koruması) | erişilemeyen port + geçici `sds_seedguard_demo` | 23 başarılı, 0 hatalı | `docs/test-results-seed-guard.txt` |
| Ön yüz `npm run build`, arka uç `npm run build`; `npm audit` (iki proje, geliştirme bağımlılıkları dahil) | — | derlemeler başarılı; 0 açık | — |
| Temiz kurulum — **son teslim ZIP’i** (SHA-256 `74764277…60bf`; ayrıntı `docs/DOGRULAMA-RAPORU.md` §9; açılan kopyadan 613 test, 0 hata) (ZIP açıldı → `npm ci` + `npm run build` arka uç ve ön yüz → `.env.example`’dan `.env` → seed → `node dist/server.js`) | geçici `sds_clean_install` | başarılı: `/api/health` ok, giriş ok, YZ durumu “yapılandırılmamış”; test sonrası veritabanı ve klasör silindi | — |
| Tarayıcı kontrolü (uygulama içi tarayıcı, sentetik veri) | `sds_p3_test` | 29.11: tüm Faz 4 ekranları; 01.12 (tamamlama): AI Cevap Anahtarı Kontrolü ekranında sentetik akademik DOCX — gerçek görsel (48×48), denklem + “Kaynak” (LaTeX/OMML), girintili kod bloğu, birleşik hücreli tablo; Bölüm → Program Çıktıları sayfası (sürüm, ÖÇ×PÇ payları, geçmiş); uygulama konsol hatası yok; 01.12 (react-router güncellemesi sonrası): Analiz, AI ile Optik Tara, Dönem Karşılaştırması açıldı, değerler API ile aynı, konsol hatası yok | — |
| `sds_dev` uyumluluğu (salt okuma) | `sds_dev` (yedekten, migration 001+002) | 01.12: istatistik = rapor değerleri (Final ort. 64,5 / geçme %83,33; Ara Sınav 59,5 / %63,33); YZ durumu “veritabanı engelli”, YZ çağrısı 503 ile reddedildi, sağlayıcıya hiçbir şey gönderilmedi | — |

Test adları `scripts/*-test.ts` içindeki `check(...)` metinleridir: **P3:** = Faz 3, **P4:** = Faz 4.

**Güncelleme (08.12.2026):** Google Gemini sağlayıcısı eklendi; gerçek Gemini API'siyle `gemini-3.5-flash-lite` kullanılarak yalnızca sentetik veriyle bağlantı testi yapıldı (metin üretimi, JSON çıktısı ve dört SDS YZ şeması başarılı; `docs/GEMINI-ENTEGRASYONU.md`). Gemini ile 187 + 49 otomatik kontrol (sahte sunucu) başarılı. Uygulama içi akışlar ve gerçek öğrenci verisi canlı modelle denenmedi; aşağıdaki “Canlı YZ denenmedi” notları bu anlamda geçerlidir.

**Canlı YZ testi yapılmadı (01.12.2026 durumu).** Bu ortamda sağlayıcı API anahtarı yoktur. YZ akışları, Anthropic Messages API biçiminde yanıt veren yerel test sunucusuyla (`scripts/fixtures/aiFixtureServer.ts`, gerçek model değil) test edildi; uygulama bu yanıtları “Test ortamı — gerçek model değil” olarak etiketler.

---

## 1. Sistemin amacı ve kapsamı

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dönem, bölüm, ders, kullanıcı yetkilerinin merkezi yönetimi | §1 | `models/Organization.ts`, `services/organizationService.ts`, `pages/admin/*` | ✓ | ✓ | ✓ | ✓ | P3: "Dekanlık creates a department", "TASLAK -> ACIK -> KAPALI" | — | TAMAMLANDI |
| Bologna’dan ders ve öğrenme çıktısı aktarımı | §1, §2 | `services/bologna/*`, `models/Bologna.ts`, `pages/department/BolognaPages.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "XLSX import creates a pending comparison", "CSV import works", "JSON import works" | Resmî Bologna API’si sağlanmadı; bağdaştırıcı yalnızca `BOLOGNA_API_URL` ile çalışır, gerçek servisle denenmedi | KISMEN TAMAMLANDI |
| ÇS, açık uçlu, karma sınav değerlendirme; optik eşleştirme | §1, §3 | `services/exams/*`, `pages/exams/*` | ✓ | ✓ | ✓ | ✓ | test:exams 94/94; P3: "mixed exam: total = automatic MC part + manual open part" | — | TAMAMLANDI |
| YZ destekli soru–çıktı eşleştirme ve iyileştirme önerileri | §1, §4 | `services/analysis/outcomeService.ts`, `services/ai/evaluationService.ts` | ✓ | ✓ | ✓ | ✓ | P4: "AI ile Öğrenme Çıktısı Eşleştir…", "claim matching the real mean is verified" | Canlı sağlayıcı testi yapılamadı (API anahtarı yok) | KISMEN TAMAMLANDI |
| Öğrenci, soru, sınıf, ders, ÖÇ analizleri; kurumsal ve MÜDEK raporları | §1, §5 | `services/analysis/*`, `services/reports/*` | ✓ | ✓ | ✓ | ✓ | P4 istatistik ve rapor bölümleri | — | TAMAMLANDI |
| Geçmiş dönemlerin arşivlenmesi ve karşılaştırılması | §1, §7 | `academicHistoryService.ts`, `pages/phase4/ArchivePages.tsx`, `TermComparisonPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "archiving freezes term-end results"; P4: "Dönem Karşılaştırması returns offerings with comparability notes", "term archived with term-end snapshots" | — | TAMAMLANDI |

## 2. Kullanıcı rolleri

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Dört işlevsel rol | §2 | `utils/constants.ts`, `middleware/auth.ts`, `lib/roles.ts` | ✓ | ✓ | ✓ | ✓ | P3: "roles: Dekanlık, Bölüm Başkanlığı, Öğretim Elemanı, Yardımcı" | — | TAMAMLANDI |
| Dekanlık: dönem aç/kapat/arşivle | §2 | `OrgPages.tsx`, `/api/admin/terms` | ✓ | ✓ | ✓ | ✓ | P3: "invalid transition TASLAK -> ARSIV -> 400"; P4: "term archived with term-end snapshots" | — | TAMAMLANDI |
| Dekanlık: fakülte/bölüm tanımı, bölüm başkanı ataması | §2 | `organizationService.ts` | ✓ | ✓ | ✓ | ✓ | P3: "Dekanlık assigns a department head", "ending the headship removes the role and the access" | — | TAMAMLANDI |
| Dekanlık: optik form şablonları | §2 | `opticalTemplateService.ts`, `OpticalTemplatesPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "editing creates version 2" | — | TAMAMLANDI |
| Dekanlık: harf aralıkları ve varsayılan ağırlıklar | §2 | `policyService.ts`, `PoliciesPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3/P4: "Dekanlık saves a new institution rule" | — | TAMAMLANDI |
| Dekanlık: fakülte ve bölüm raporları | §2 | `reports/reportModel.ts` (FAKULTE, BOLUM), `ReportsPage.tsx` | ✓ | ✓ | — | ✓ | P4: "Fakülte Raporu: … identical in PDF, XLSX and DOCX", "faculty report is Dekanlık-only -> 403" | — | TAMAMLANDI |
| Dekanlık: işlem kayıtları | §2 | `AuditLog`, `AuditLogPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "audit log records department head assignment with actor name" | — | TAMAMLANDI |
| Dekanlık: hata kayıtları (**E1**) | §2 | `models/History.ts#ErrorLog`, `middleware/errorHandler.ts`, `ErrorLogsPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "E1: 403 attempts recorded in the error log (no token or body stored)", "E1: Dekanlık marks an entry as resolved", "E1: error log is Dekanlık-only" | — | TAMAMLANDI |
| Bölüm Başkanlığı: Bologna’dan dersleri getirme ve kontrol | §2 | `BolognaPages.tsx`, `bolognaService.ts` | ✓ | ✓ | ✓ | ✓ | P3: "field-level comparison", "department head approves selected changes" | Resmî servis yok (dış) | KISMEN TAMAMLANDI |
| Bölüm Başkanlığı: derslere öğretim elemanı atama | §2 | `courseService.setResponsibleInstructors`, `OfferingsPage.tsx` | ✓ | ✓ | ✓ | ✓ | smoke: "department head assigns ayse to BIL401" | — | TAMAMLANDI |
| Bölüm Başkanlığı: hesap ve şifre işlemleri (kendi bölümü) | §2 | `adminController.ts`, `scopeService.ts` | ✓ | ✓ | ✓ | ✓ | P3: "EEM head cannot reset a BM user password -> 403" | — | TAMAMLANDI |
| Bölüm Başkanlığı: bölüm raporları | §2 | `reportModel.ts#departmentReport` | ✓ | ✓ | — | ✓ | P4: "Bölüm Raporu: … identical …", "department report of another department -> 403" | — | TAMAMLANDI |
| Bölüm Başkanlığı: tamamlanma takibi | §2 | `CompletionPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "department completion monitoring lists offerings" | — | TAMAMLANDI |
| Öğretim Elemanı: sınav oluşturma; soru, optik, liste yükleme | §2, §3 | `examService.ts`, `UploadStep.tsx`, `QuestionFileCard.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "question document (DOCX) uploaded", "class list uploaded" | — | TAMAMLANDI |
| Öğretim Elemanı: cevap anahtarını elle girme veya YZ anahtarını onaylama/düzeltme | §2, §3 | `AnswerKeyStep.tsx`, `AnswerKeyReviewPage.tsx`, `questionExtractionService.ts` | ✓ | ✓ | ✓ | ✓ | P4: "instructor corrects the wrong AI answer (C -> D) and approves" | YZ kısmı yalnızca test sunucusuyla doğrulandı (canlı YZ denenmedi) | TAMAMLANDI |
| Öğretim Elemanı: açık uçlu puan; değişiklikte gerekçe | §2 | `OpenScoresStep.tsx`, `OpenScoringPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "grade history shows old/new value, reason…"; P4: "Kabul Et applies the suggested score through the normal path" | — | TAMAMLANDI |
| Öğretim Elemanı: soru–çıktı eşleştirmesini onaylama | §2 | `OutcomeMappingPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "instructor edits and accepts (final authority) -> DUZENLENDI" | — | TAMAMLANDI |
| Öğretim Elemanı: analiz inceleme ve rapor indirme | §2 | `ExamAnalysisPage.tsx`, `ReportsPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4 rapor bölümü; tarayıcı kontrolü | — | TAMAMLANDI |
| Öğretim Elemanı: yardımcı atama / yetki kaldırma | §2 | `AssistantsCard.tsx`, `courseService.ts` | ✓ | ✓ | ✓ | ✓ | P3: "revoked assistant loses access immediately" | — | TAMAMLANDI |
| Yardımcı: atandığı derste aynı işlemler, yardımcı atayamaz, ayar değiştiremez | §2 | `middleware/courseAccess.ts` | ✓ | ✓ | ✓ | ✓ | P3: "assistant cannot assign other assistants -> 403"; P4: "course assistant may upload forms", "assistant cannot create improvement actions -> 403" | — | TAMAMLANDI |
| Herkes yalnızca yetkili olduğu ders ve bölüme erişir | §2 | `courseAccessService.ts`, `scopeService.ts`, `reportModel.ts` | ✓ | ✓ | ✓ | ✓ | P4: "statistics of another instructor’s course -> 403", "other department head -> 403" | — | TAMAMLANDI |
| Merkezi kurallar yürürlük dönemiyle sürümlenir; kesinleşmiş sonuçlar değişmez | §2 | `policyService.ts`, `TermEvaluation` | ✓ | ✓ | ✓ | ✓ | P4: "finalized term report unchanged after the rule change" | — | TAMAMLANDI |
| Kimlik servisi yoksa kullanıcı/şifre işlemleri sistemde | §2 | `UsersPage.tsx`, `ResetRequestsPage.tsx` | ✓ | ✓ | ✓ | ✓ | smoke şifre bölümü | Kurumsal SSO yok (dış) | TAMAMLANDI |

## 3. Sınav süreci

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Sınav türü ve bileşenleri | §3 | `constants.ts`, `ExamTypeDialog.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "second quiz gets sequence 2" | — | TAMAMLANDI |
| Soru dosyası yükleme ve okuma (PDF metin katmanı, DOCX) | §3, F4-3 | `files/questionDocParser.ts`, `AnswerKeyReviewPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "document read deterministically (no AI): 10 questions", "PDF text layer read…", "missing question 3 reported, not invented", "math content flagged" | `.doc` otomatik okunmaz | TAMAMLANDI |
| Görsel, denklem, kod ve tabloların mümkün olduğunca korunması | §3 | `questionDocParser.ts`, `omml.ts`, `pdfImages.ts`, `questionExtractionService.readAsset`, `RichContent.tsx`, `AnswerKeyReviewPage.tsx` | ✓ | ✓ | ✓ | ✓ | Tamamlama testi (sentetik DOCX/PDF): "image stored as asset (PNG preview, size)…", "asset pixels are the original colour", "Word equation (fraction, power, radical, sum) as readable linear form", "equation keeps LaTeX and the original OMML source", "code kept in a fenced block with its indentation", "table kept as rows; merged cell padded; \"|\" inside a cell escaped", "PDF: monospace code kept with indentation", "PDF: column table kept as rows", "PDF: embedded image extracted in place and served", "nothing invented…", "original document stays downloadable, byte-identical", "unassigned instructor cannot view the asset -> 403"; P4: "DOCX image kept in place as ⟦Görsel g1⟧…"; tarayıcı (01.12): görsel, denklem + “Kaynak” (LaTeX/OMML), kod bloğu, tablo inceleme ekranında görüntülendi | Denklemler dizgi (2B) olarak değil, okunabilir doğrusal biçim + LaTeX + özgün OMML olarak gösterilir; EMF/WMF görseller tarayıcıda önizlenemez (özgün belge indirilebilir); PDF’te denklem yapısı yoktur (yalnızca metin); karmaşık iç içe tablolar yalnızca hücre metni olarak korunur; gerçek ders belgeleriyle değil sentetik belgelerle test edildi | TAMAMLANDI |
| Taranmış soru belgesi (OCR/görüntü) | F4-3 | `questionExtractionService.ts` (PDF belge bloğu), `docs/OCR-DEGERLENDIRME.md` | ✓ | ✓ | ✓ | ✓ | P4: "scanned PDF without text layer: nothing invented…", "scanned PDF sent to AI as a PDF document block" | Yerel OCR **isteğe bağlı**; değerlendirildi ve güvenle test edilemediği için uygulanmadı (gerekçe: `docs/OCR-DEGERLENDIRME.md`); YZ yolu canlı denenmedi (dış: API anahtarı) | KISMEN TAMAMLANDI |
| Belgeden okunan / YZ önerisi / okunamayan ayrımı; uydurma yok; onaysız kullanılmaz | F4-3 | `questionDocParser.ts`, `questionExtractionService.ts` | ✓ | ✓ | ✓ | ✓ | P4: "explicit answers marked as BELGE; missing answers marked YOK", "AI-claimed answer for Q4 is shown as AI_ONERI", "approval refused until uncertain/AI items are confirmed -> 400" | — | TAMAMLANDI |
| AI Cevap Anahtarı Kontrolü: Onayla / Düzenle / Reddet / Tekrar Analiz Et; kaynak, model, kararlar saklanır | F4-3 | `AnswerKeyReviewPage.tsx`, `models/Phase4.ts#QuestionExtraction` | ✓ | ✓ | ✓ | ✓ | P4: "Tekrar Analiz Et with AI (test fixture) supersedes…", "extraction history keeps source file, method, model and decisions" | Yalnızca A kitapçığı anahtarı oluşturulur | TAMAMLANDI |
| Veri eşleştirme; şüpheli eşleşme onaysız birleşmez | §3 | `matching.ts` | ✓ | ✓ | ✓ | ✓ | P3: "uncertain numbers are suggestions only…"; P4: "invalid/uncertain student number is not matched to anyone" | — | TAMAMLANDI |
| Yeni optik şablonları kod değişikliği olmadan **[EK]** | §3 | `OpticalTemplatesPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3 şablon testleri | — | TAMAMLANDI |
| AI ile Optik Tara (JPG/JPEG/PNG/PDF): numara, kitapçık, işaretli/boş/çoklu, belirsiz | F4-4 | `services/omr/omrService.ts`, `services/files/pdfImages.ts`, `OmrPage.tsx`, `scripts/omr-robustness.ts` | ✓ | ✓ | ✓ | ✓ | P4: "30 forms read (JPEG, PNG and a 2-page scanned PDF)", "half-dark mark reported as BELIRSIZ"; E2E: "every student graded correctly from the images"; tamamlama testi: "student numbers and answers read exactly from the PNG-in-PDF pages", "vector-only PDF rejected with a clear Turkish message -> 400", "HEIC upload rejected"; OMR ölçümü: 18 durumun 17’sinde %100 (PDF içinde PNG/Flate ve JPEG dâhil), kırpılmış form incelemeye gider, kendinden emin yanlış değer 0 | Yalnızca sistemin kendi formu ve sentetik görüntüler; gerçek telefon fotoğrafı, gerçek perspektif ve resmî üniversite optik formu **test edilmedi** (dış kaynak gerekli); HEIC desteklenmiyor (sharp/libheif’te HEVC kod çözücü yok; arayüz JPG önerir); PDF içinde CCITT/JBIG2/JPX sayfalar test edilmedi | KISMEN TAMAMLANDI |
| Optik Okuma Kontrolü: belirsizler düzeltilmeden aktarım yok | F4-4 | `omrService.reviewScan/importScans` | ✓ | ✓ | ✓ | ✓ | P4: "import blocked while uncertain forms are unreviewed -> 400", "instructor enters the unreadable student number (correction recorded)" | — | TAMAMLANDI |
| Ortak puanlama motoru (TXT ve görüntü) | F4-4 | `examService.importScannedRecords` | — | ✓ | ✓ | ✓ | P4: "OMR and TXT paths give identical scores for every student (one grading engine)" | — | TAMAMLANDI |
| Not düzenleme: ham not, iptal soru, çoklu doğru şık, farklı kitapçık, proje, bonus | §3 | `grading.ts`, `GradesStep.tsx` | ✓ | ✓ | ✓ | ✓ | P3: "TAM_PUAN…", "PUANI_DAGIT…"; P4: "booklet A and booklet B graded with their own keys" | — | TAMAMLANDI |
| Her değişiklikte eski/yeni değer, kullanıcı, tarih, gerekçe | §3 | `Exam.history`, `AuditLog` | ✓ | ✓ | ✓ | ✓ | P3: "grade history shows old/new value…" | — | TAMAMLANDI |
| Bir soru birden fazla ÖÇ; birincil/ikincil; paylar; çift sayım yok; revizyon geçmişi | §3, F4-5 | `outcomeService.ts`, `OutcomeMappingPage.tsx`, `LearningOutcomeRevision` | ✓ | ✓ | ✓ | ✓ | P4: "shares of one question above 1 rejected (double counting) -> 400", "two primary outcomes … rejected", "allocated points equal mapped question points", "revision history includes the AI-approved version" | — | TAMAMLANDI |
| YZ ile ÖÇ eşleştirme önerisi (gerekçe, belirsizlik, Kabul Et / Düzenle / Sil) | §4, F4-5 | `outcomeService.suggestMapping/decideSuggestion` | ✓ | ✓ | ✓ | ✓ | P4: "suggestion with an unknown outcome flagged invalid", "instructor edits and accepts" | Canlı YZ denenmedi | KISMEN TAMAMLANDI |
| Sınav ağırlıkları ayarlanabilir; bütünleme finalin yerine geçebilir | §3 | `policyService.ts`, `termEvaluationService.ts` | ✓ | ✓ | ✓ | ✓ | P3: "weighted term score = 40% Ara Sınav + 60% Final", "Bütünleme replaces Final" | — | TAMAMLANDI |
| Çok kitapçıkta aynı akademik soru (kanonik eşleme), analizde birlikte | §3, F4-6B | `grading.positionsFor`, `analysisService.ts` | ✓ | ✓ | ✓ | ✓ | P4: "same question in different booklet positions analysed together (canonical identity)" | — | TAMAMLANDI |

## 4. Yapay zekâ destekli özellikler

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Sağlayıcıdan bağımsız güvenli mimari; anahtar yalnızca arka uçta | F4-2 | `services/ai/aiService.ts`, `config/env.ts`, `.env.example` | ✓ | ✓ | ✓ | ✓ | P4: "AI status never contains the API key", "API key never appears in any API response or downloaded file", "API key never written to the backend log" | — | TAMAMLANDI |
| Sağlayıcı yedek modeli yalnızca yetkili yapılandırmayla; yanıt veren model kaydı | F4-2, §4 | `aiService.ts`, `AI_FALLBACK_ENABLED` | ✓ | ✓ | ✓ | ✓ | P4: "provider-side model fallback NOT requested by default", "AI_FALLBACK_ENABLED=true sends the fallback beta and setting", "AI request records fallback setting and the model that actually answered" | — | TAMAMLANDI |
| Gerçek veri kopyasının (sds, sds_dev) harici YZ’ye gönderilmemesi | §4, §6 | `AI_BLOCKED_DATABASES`, `getAiStatus` | ✓ | ✓ | — | ✓ | P4: "blocked database: AI call refused (503) and nothing sent to the provider"; `sds_dev` üzerinde elle doğrulandı (503) | — | TAMAMLANDI |
| YZ yokken iş akışları çalışır, doğru mesaj; sahte sonuç üretilmez | F4-2 | `getAiStatus`, `AiStatusNotice` | ✓ | ✓ | — | ✓ | P4: "AI status: provider configured but Dekanlık permission missing -> unavailable"; tarayıcı: buton kapalı ve neden gösteriliyor | — | TAMAMLANDI |
| Şema doğrulama, zaman aşımı, hata yönetimi, model kaydı, zaman damgası, insan onayı, denetim | F4-2 | `aiService.runStructured`, `AiRequest` | ✓ | ✓ | ✓ | ✓ | P4: "invalid model output rejected (502) and nothing stored", "model refusal handled (502 AI_REFUSED)", "provider error mapped to a safe Turkish message", "every AI call recorded" | — | TAMAMLANDI |
| Veri minimizasyonu ve anonimleştirme (KVKK), Dekanlık izinleri | F4-2, §6 | `aiService.anonymize`, `SystemSettings.aiPolicy`, `AiSettingsPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "no student names or numbers sent for evaluation", "student names and numbers removed before sending", "no suggestion without Dekanlık permission -> 403" | Kurumun hukuki dayanağı kurum tarafından sağlanmalı | TAMAMLANDI |
| Yüklenen dosyalardan istem enjeksiyonuna karşı önlem | F4-13 | `asUntrustedData`, `UNTRUSTED_DATA_RULE` | — | ✓ | — | ✓ | P4: "document sent as untrusted data with the anti-injection rule", "injection text kept as plain question text" | Azaltma önlemidir; asıl güvence şema + insan onayı | TAMAMLANDI |
| AI ile Değerlendir: kanıta dayalı, doğrulanmış; Kabul Et / Düzenle / Kendi Değerlendirmemi Yaz / Reddet | §4, F4-7 | `evaluationService.ts`, `EvaluationPanel.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "fabricated percentage flagged as unverified with the real value", "evidence includes the most-chosen wrong option per question", "improvement suggestion citing the same wrong option is verified", "Kabul Et refused while unverified statements remain"; E2E adım 20–21 | Canlı YZ çıktı kalitesi denenmedi | KISMEN TAMAMLANDI |
| AI Puan Önerisi: rubrik, onay, geçmiş; notu doğrudan değiştirmez | F4-8 | `scoreSuggestionService.ts`, `OpenScoringPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "no score suggestion without an approved rubric", "AI suggestions do not change grades before approval", "Reddet leaves the grade unchanged", "history of AI proposals and teacher decisions kept" | Canlı YZ denenmedi; cevaplar metin olarak girilir | KISMEN TAMAMLANDI |
| YZ resmî notları değiştirmez | F4-2 | tüm YZ servisleri | — | ✓ | — | ✓ | P4: "AI suggestions do not change grades before approval", "answer key unchanged before approval" | — | TAMAMLANDI |

## 5. Analizler ve raporlar

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Sınıf analizi (kayıtlı, giren, katılım, ortalama, medyan, std, min/max, dağılım, geçme oranı, harf dağılımı) | §5, F4-6A | `analysisService.ts`, `ExamAnalysisPage.tsx` | ✓ | ✓ | — | ✓ | P4: "mean / median / standard deviation match independent calculation", "participation rate uses the class list as denominator", "passing rate uses attending students and the course policy" | — | TAMAMLANDI |
| Soru analizi (doğru/yanlış/boş/geçersiz %, şık dağılımı, ortalama, güçlük, ayırt edicilik, Yetersiz Veri) | §5, F4-6B | `analysisService.ts` | ✓ | ✓ | — | ✓ | P4: "question percentages … = 100", "discrimination shows Yetersiz Veri below the configured sample size" | — | TAMAMLANDI |
| Açık uçlu soru analizi (ortalama, dağılım, maks., eksik puanlama, ÖÇ ilişkisi) | F4-6C | `analysisService.ts`, `ExamAnalysisPage#OpenTab` | ✓ | ✓ | — | ✓ | P4: "open-ended analysis: average, scored count, missing grading records, max points", "open-ended score distribution covers the scored students" | — | TAMAMLANDI |
| ÖÇ analizi (açıklama, soru sayısı, maks., kazanılan, başarı %, öğrenci, eşik, Ölçülmedi / Yetersiz Veri, izlenebilirlik) | §5, F4-6D | `analysisService.ts`, `outcomeService.ts` | ✓ | ✓ | ✓ | ✓ | P4: "ÖÇ1 achievement = Σ earned × share / (students × allocated max) — computed independently", "traceability: contributing questions and shares listed", "exam-specific threshold applied" | — | TAMAMLANDI |
| Öğrenci analizi (numara, ad, kitapçık, cevaplar, doğru cevaplar, soru puanları, sınav puanı, ÖÇ başarısı, temsili kâğıtlar) | §5, F4-6E | `analysisService.ts`, `ExamAnalysisPage#StudentTab` | ✓ | ✓ | — | ✓ | P4: "student-level analysis…", "representative high/medium/low papers selected" | — | TAMAMLANDI |
| Dönem analizi (sürümlü kurallar, ağırlıklı not, bütünleme, harf, geçme, dağılım, karşılaştırma) | §5, F4-6F | `termEvaluationService.ts`, `TermEvaluationPage.tsx`, `TermComparisonPage.tsx` | ✓ | ✓ | ✓ | ✓ | P3 dönem sonu testleri; P4: "live preview uses the new rule, snapshot keeps the old one" | — | TAMAMLANDI |
| 9 rapor türü × PDF/XLSX/DOCX; başlık bilgileri; Türkçe karakter | §5, F4-9 | `reports/reportModel.ts`, `reports/reportRender.ts`, `ReportsPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: her rapor için "… values identical in PDF, XLSX and DOCX" ve "Turkish header (Selçuk Üniversitesi) in all formats" | — | TAMAMLANDI |
| Rapor değerleri arayüzle aynı | F4-9 | aynı analiz servisi | ✓ | ✓ | — | ✓ | P4: "report values equal the web statistics…", "question report row equals web question statistics", "outcome report equals web outcome statistics"; tarayıcı önizlemesi analiz sayfasıyla aynı | — | TAMAMLANDI |
| Raporlarda yetki ve gizlilik; anonim/toplu bilgi | F4-9 | `reportModel.ts#courseAccess` | ✓ | ✓ | — | ✓ | P4: "department head: student identities refused…", "anonymous report contains no student numbers or names", "report of an unassigned course -> 403" | — | TAMAMLANDI |
| MÜDEK sürekli iyileştirme | §5, F4-11 | `academicHistoryService.ts`, `ImprovementPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "improvement action recorded…", "status change kept in history", "follow-up recorded with comparability check", "improvement records included in the MÜDEK report" | — | TAMAMLANDI |
| Soru bankası (saklama, ders, tür, içerik, ÖÇ, kullanım geçmişi, istatistik, yetkili yeniden kullanım) | §5, F4-12 | `questionBankService.ts`, `QuestionBankPage.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "questions added to the bank from an exam with usage statistics", "personal questions invisible to other instructors", "authorized reuse: usage recorded in another exam with its statistics", "non-owner cannot edit -> 403" | — | TAMAMLANDI |
| Arşiv (Bologna sürümleri, ÖÇ sürümleri, atamalar, şablon sürümleri, kural sürümleri, cevap anahtarları, sonuçlar, onaylı raporlar) | §7, F4-10 | `academicHistoryService.offeringArchive`, `ArchivePages.tsx`, `ReportArchive` | ✓ | ✓ | ✓ | ✓ | P4: "Arşiv: offering bundle with assignments, key versions and archived reports", "archived report keeps its values after later grade changes" | — | TAMAMLANDI |
| Dönem Karşılaştırması (ortalama, geçme, ÖÇ, iyileştirme; karşılaştırma sınırları) | §5, §7, F4-10 | `academicHistoryService.termComparison`, `TermComparisonPage.tsx` | ✓ | ✓ | — | ✓ | E2E: "26. comparison lists both terms", "different Bologna versions explained", "reworded ÖÇ3 marked karşılaştırılamaz; unchanged ÖÇ1 comparable", "comparison values equal each term’s own statistics", "improvement follow-up compares ÖÇ1 of term A and term B" | — | TAMAMLANDI |
| Dönem sonu: tek final veya proje ağırlıklı dersler | §5 | `policyService.ts`, `termEvaluationService.ts` | ✓ | ✓ | ✓ | ✓ | E2E: "term score = 60% Proje + 40% Final (course plan)", "single-final plan: term score = Final score (100%)" | — | TAMAMLANDI |
| Program çıktısı eşleştirmesine uygun mimari (asgari PÇ uygulaması) | §5 | `models/ProgramOutcome.ts`, `services/programOutcomeService.ts`, `routes/phase4Routes.ts#programOutcomeRoutes`, `pages/department/ProgramOutcomesPage.tsx`, `reportModel.ts` (MÜDEK isteğe bağlı bölüm) | ✓ | ✓ | ✓ | ✓ | Tamamlama testi: "department head defines PÇ set -> version 1", "Dekanlık cannot define PÇ -> 403", "head of another department cannot define PÇ -> 403", "shares of one ÖÇ above 1 (double counting) rejected -> 400", "unknown PÇ code rejected", "PÇ achievement equals the independent recomputation…", "no double counting: points allocated to PÇ = points measured for the ÖÇ", "unmapped PÇ4 reported as \"İlişkilendirilmedi\"", "existing contributions stay bound to PÇ version 1", "MÜDEK report now has the optional PÇ section…", "MÜDEK report without PÇ section, with an explanatory note", "PÇ changes are audit-logged"; tarayıcı (01.12): Program Çıktıları sayfası, sürüm listesi ve ÖÇ×PÇ pay tablosu | Resmî PÇ metinleri sisteme konmadı (uydurulmaz; bölüm başkanı girer); fakülte/bölüm düzeyinde çok dersli PÇ toplu raporu yok (yalnızca ders bazında katkı + MÜDEK bölümü) | TAMAMLANDI |

## 6. Güvenlik ve veri bütünlüğü

| Gereksinim | Yönerge | Dosyalar | Ö | A | V | Y | Test sonucu | Engel | Son durum |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ders ve bölüm bazında erişim | §6 | `courseAccessService.ts`, `scopeService.ts` | ✓ | ✓ | ✓ | ✓ | smoke, P3, P4 erişim testleri | — | TAMAMLANDI |
| Kurumsal kimlik doğrulama | §6 | — | — | — | — | — | — | Kurumsal servis yok; yerel JWT + bcrypt | YAPILMADI |
| Şifre güvenliği | §6 | `utils/password.ts` | ✓ | ✓ | ✓ | ✓ | smoke; P4: "JWT secret / password hashes never returned" | — | TAMAMLANDI |
| Kritik işlemlerin denetim kaydı | §6 | `auditService.ts` | ✓ | ✓ | ✓ | ✓ | P3 ve P4 denetim kontrolleri | — | TAMAMLANDI |
| Bologna, şablon, not kuralı sürümleri | §6 | `CourseDefinitionVersion`, `OpticalTemplate`, `AssessmentPolicy` | ✓ | ✓ | ✓ | ✓ | P3 sürüm testleri | — | TAMAMLANDI |
| Cevap anahtarı tam sürüm geçmişi (**E3**) | §6 | `AnswerKeyVersion`, `AnswerKeyHistory.tsx`, migration 002 | ✓ | ✓ | ✓ | ✓ | P4: "E3: key version 1 stored with source AI_ONAYLI, actor and time", "E3: changing an approved key without a reason -> 400" | — | TAMAMLANDI |
| İşlem geri alma (**E2**) | §6 | `undoService.ts`, `UndoButton.tsx`, `CourseHistoryCard.tsx` | ✓ | ✓ | ✓ | ✓ | P4: "E2: unassigned user cannot undo -> 403", "E2: correction undone with a reason", "E2: the same action cannot be undone twice", "E2: statistics back to the previous mean" | Bologna onayı ve kural sürümü geri alınamaz (yeni sürümle düzeltilir) | TAMAMLANDI |
| Arşiv dönemleri yeni ayarlardan etkilenmez | §6 | `snapshotTermEvaluations`, yazma kilidi | ✓ | ✓ | ✓ | ✓ | P4: "archived term: AI/evaluation writes refused -> 403 COURSE_READ_ONLY", "finalized term report unchanged after the rule change" | — | TAMAMLANDI |
| Dosya yükleme güvenliği | F4-13 | `middleware/upload.ts`, `omrService.pagesOf`, `questionDocParser.ts` | ✓ | ✓ | — | ✓ | P4: "OMR rejects a file whose content does not match its extension -> 400", "form image served only through the authorized API" | — | TAMAMLANDI |
| Mongo enjeksiyonu, girdi doğrulama | F4-13 | `validators/*` (Zod) | — | ✓ | — | ✓ | P4: "NoSQL operator injection in query rejected -> 400", "invalid threshold rejected -> 400" | — | TAMAMLANDI |
| Yedekleme ve geri yükleme (izole veritabanında test) | §6, F4-13 | `scripts/dbBackup.ts`, `migrations/run.ts` | — | ✓ | ✓ | ✓ | P3: migration on backup copy (geri yükleme + uygulama + idempotentlik); `sds_dev` yedekten oluşturuldu ve 15/15 doğrulandı | — | TAMAMLANDI |
| Kişisel verilerin silinmesi (sınav silinince) | §6 | `examService.deleteExam` | — | ✓ | ✓ | ✓ | P4: "deleting the exam removes its scan images and scan records", "assistant cannot delete the exam -> 403" | — | TAMAMLANDI |
| Çok fakülteli kullanım | §6 | `Faculty`, `Department` | ✓ | ✓ | ✓ | ✓ | P3: "Dekanlık creates a second faculty" | — | TAMAMLANDI |
| Bağımlılık güvenliği | F4-13 | `package.json`, `package-lock.json` | — | — | — | — | 01.12: `follow-redirects` 1.16.3, `react-router-dom` 7.18.5 (uyumlu yamalar); `npm audit` iki projede 0 açık | — | TAMAMLANDI |
| Seed ile gerçek verinin silinmesine karşı koruma | §6 | `scripts/seedGuard.ts`, `scripts/seed.ts`, `config/defaults.ts` | — | ✓ | ✓ | ✓ | `npm run test:seed-guard` 23/23: saf fonksiyon (sds, sds_dev, büyük/küçük harf, sorgu parametreli, kimlik bilgili, mongodb+srv, veritabanı adı yok, `MONGODB_URI` tanımsız/boş → varsayılan `sds` reddedilir, `--force` kararı değiştirmez); gerçek seed betiği erişilemeyen port (127.0.0.1:1) ile `sds`/`sds_dev`/`SDS` adlarında bağlantıdan önce reddedildi; sentetik `sds_seedguard_demo` hâlâ seed edilebiliyor (sonra silindi) | `MONGODB_URI` tanımsız durumu süreç olarak çalıştırılmadı (geliştiricinin `.env` dosyasına düşerdi); saf fonksiyon + ortak varsayılan sabitle doğrulandı. Gerçek veri içeren veritabanına hiçbir yıkıcı test yapılmadı | TAMAMLANDI |

## 7. Resmî kabul kriterleri (9/9 otomatik test edildi)

| No | Kriter | Durum | Test kanıtı (aksi belirtilmedikçe P4) |
| --- | --- | --- | --- |
| 1 | Yetki: öğretim elemanı başka derse, bölüm başkanı başka bölüme erişemez (ön yüz + doğrudan API) | TAMAMLANDI | smoke: "teacher opening another teacher's course by ID -> 403"; P3: "EEM head cannot read BM catalogue"; P4: "statistics of another instructor’s course -> 403", "other department head -> 403", "comparison of an unrelated course -> 403". Ön yüz yönlendirmeleri yalnızca arayüzü şekillendirir; asıl denetim API’de. |
| 2 | Yardımcı atanır, yetkisi kaldırılır, erişim hemen kalkar | TAMAMLANDI | P3: "responsible instructor revokes the assistant", "revoked assistant loses access immediately" |
| 3 | Bologna güncellemeleri geçmiş ders verilerini, ÖÇ eşleştirmelerini ve kesinleşmiş sonuçları korur | TAMAMLANDI | P3: "finalized exam keeps the exact outcome version it used (v1 text)", "a comparison made against an older version is refused -> 409" |
| 4 | Farklı kitapçıklar doğru puanlanır; boş, çoklu işaret, geçersiz/belirsiz numara güvenle yönetilir | TAMAMLANDI | P4: "booklet A and booklet B graded with their own keys", "blank answers graded as BLANK", "multiple marks reported as COKLU…", "invalid/uncertain student number is not matched to anyone", "unreadable student number left unresolved for review" |
| 5 | YZ’nin yanlış çıkardığı cevap anahtarı onaydan önce düzeltilebilir | TAMAMLANDI | Test sunucusuyla: P4: "AI-claimed answer for Q4 is shown as AI_ONERI", "instructor corrects the wrong AI answer (C -> D) and approves", "approved key equals the true key (correction applied)" |
| 6 | Bir soru birden fazla ÖÇ’yü ölçer; puan paylaşımı şeffaf, çift sayım yok | TAMAMLANDI | P4: "shares of one question above 1 rejected (double counting) -> 400", "allocated points equal mapped question points", "ÖÇ1 achievement … computed independently", "traceability…" |
| 7 | Onaylı not düzeltmeleri istatistiklere yansır; kesinleşmiş dönemler yeni kurallarla sessizce değişmez | TAMAMLANDI | P4: "correction reflected in current statistics (mean −20/n)", "finalized term report unchanged after the rule change", "archived report keeps its values after later grade changes" |
| 8 | YZ önerileri gerçek istatistikle tutarlı; desteksiz sayısal iddialar reddedilir/işaretlenir | TAMAMLANDI | Test sunucusuyla: P4: "claim matching the real mean is verified", "fabricated percentage flagged as unverified with the real value", "Kabul Et refused while unverified statements remain -> 400" |
| 9 | İndirilen raporlar arayüzdeki değerlerle aynı (PDF, Excel, Word) | TAMAMLANDI | P4: 9 rapor türünün her biri için "… values identical in PDF, XLSX and DOCX"; "report values equal the web statistics…" |

Kriter 5 ve 8, YZ yanıtını taklit eden test sunucusuyla doğrulanmıştır: doğrulama ve düzeltme mekanizması gerçektir, ancak canlı bir modelin çıktısıyla denenmemiştir.

## 8. Faz 3’ten kalan eksikler

| No | Gereksinim | Durum | Kanıt |
| --- | --- | --- | --- |
| E1 | Hata kayıtları yönetim arayüzü | TAMAMLANDI | P4 E1 kontrolleri; `ErrorLogsPage.tsx` |
| E2 | Desteklenen akademik işlemler için geri alma | TAMAMLANDI | P4 E2 kontrolleri; desteklenen türler: elle puan, bonus, cevap anahtarı, yardımcı atama/kaldırma, ders açma/kapatma |
| E3 | Cevap anahtarının tam sürüm geçmişi | TAMAMLANDI | P4 E3 kontrolleri; migration 002 `sds_dev`’de uygulandı (4 sınav) |

## 9. Uçtan uca iş akışı (Faz 4 talimatı §16)

| Adım | Kanıt |
| --- | --- |
| 1–10 Dekanlık girişi, fakülte/bölüm, dönem açma, başkan atama, Bologna aktarma ve onay, aktif/pasif dersler, öğretim elemanı atama, derse erişim, yardımcı atama | P3 (aynı sentetik veri modeli) |
| 11–14 Sınav oluşturma, soru belgesi (PDF/DOCX), optik (TXT ve görüntü), sınıf listesi | P4 |
| 15–17 YZ sonrası cevap anahtarı incelemesi, eşleştirme, ÇS ve açık uçlu puanlama | P4 |
| 18–19 ÖÇ bağlama, soru ve ÖÇ analizleri | P4 |
| 20–21 YZ değerlendirmesi ve öğretim elemanı düzenlemesi | P4 (test sunucusu) |
| 22 Dönem notu ve harf | P3, P4 (BIL203 kesinleştirme) |
| 23 PDF/Excel/Word raporları | P4 |
| 24 İyileştirme eylemi | P4 |
| 25 Dönemin arşivlenmesi | P3, P4 |
| 26 Başka dönemle karşılaştırma | E2E (iki dönem, Bologna v2 ile) |

26 adımın tamamı `npm run test:e2e` ile tek, kesintisiz bir senaryoda (iki dönem) çalıştırıldı: 75/75. Yeni bölüm, başkan, öğretim elemanı ve yardımcı hesapları geçici şifre + zorunlu şifre değişikliğiyle oluşturulur; Final görüntülerden okunur (belirsiz işaret ve hatalı numara incelemesiyle), YZ adımları **test sunucusuyla** çalışır.

## 10. Veritabanı durumu

- Asıl `sds`: **değiştirilmedi** (2026-11-29 salt okuma kontrolü: Faz 2 koleksiyonları, eski rol değerleri `ADMIN`, `ADMIN_OGRETIM_UYESI`, `OGRETIM_UYESI`; `migrations` koleksiyonu ve Faz 4 koleksiyonları yok). Migration uygulanmadı; ayrı onayınız gerekir.
- `sds_dev`: doğrulanmış yedekten geri yüklendi, migration 001 ve 002 uygulandı, 15/15 doğrulama; yeni kod salt okuma uyumluluk kontrolünden geçti. YZ yapılandırılmadığı için bu veritabanından harici hizmete veri gönderilmedi.
- `sds_p3_test`, `sds_p4_test`: sentetik test veritabanları.
- Migration ile `sds_dev` üzerinde alınan otomatik yedekler `SDS-TS-backups` klasöründedir ve **gerçek veri kopyası içerir**; teslim paketine konmamıştır.

## 11. Önceki analizdeki 12 açık madde — 01.12.2026 tamamlama çalışması sonrası

“Zorunlu” = resmî yönergede açıkça istenen; “İsteğe bağlı” = Faz 4 talimatında isteğe bağlı; “Dış” = proje dışı bir kaynak (canlı YZ anahtarı, resmî üniversite servisi, gerçek kâğıt/fotoğraf) olmadan tamamlanamaz.

| No | Madde | Tür | Bu çalışmada uygulanan | Test edilen | Kalan | Durum |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Görsel, denklem, kod, tablo korunması | Zorunlu (§3) | DOCX/PDF gerçek görselleri (PNG önizleme, yetkili uç nokta), OMML → doğrusal biçim + LaTeX + özgün kaynak, kod girintisi, tablo hücre yapısı (birleşik hücre, `¦`), PDF görsel/tablo/kod, özgün belge indirme | Tamamlama testi 71/71 (ilgili 24 kontrol), P4, tarayıcı | Denklemler 2B dizgi değil; EMF/WMF önizlenemez; gerçek ders belgeleriyle denenmedi | TAMAMLANDI |
| 2 | Program çıktısı (PÇ) mimarisi | Zorunlu (§5: “mimari uygun olmalı”) | Sürümlü PÇ kümeleri, ÖÇ→PÇ payları (bölüm başkanı), Bologna/PÇ sürüm bağı, çift sayımsız katkı, MÜDEK isteğe bağlı bölümü, arayüz | Tamamlama testi (39 PÇ kontrolü, bağımsız hesapla), tarayıcı | Resmî PÇ metinleri bölümce girilmeli; fakülte düzeyi toplu PÇ raporu yok | TAMAMLANDI |
| 3 | Seed koruması | Zorunlu (§6 veri bütünlüğü) | Test edilebilir saf koruma (`seedGuard.ts`), ortak varsayılan URI | `test:seed-guard` 23/23 | — | TAMAMLANDI |
| 4 | AI ile Optik Tara biçimleri | İsteğe bağlı/F4 + Dış | PDF içinde PNG/Flate (ve diğer filtreler) sayfa okuma; HEIC için açık uyarı; vektörel PDF için açık hata | OMR ölçümü (PDF satırı 12/12), tamamlama testi | Gerçek telefon fotoğrafı ve resmî optik form (dış) | KISMEN TAMAMLANDI |
| 5 | Taranmış belge / yerel OCR | İsteğe bağlı | Değerlendirildi, uygulanmadı (`docs/OCR-DEGERLENDIRME.md`) | — | Gerçek taranmış örnekler ve onaylı yerel dil verisi gerekir | KISMEN TAMAMLANDI |
| 6 | Bologna’dan ders ve ÖÇ aktarımı | Zorunlu + Dış | **08.12:** Selçuk Bologna resmî sitesinden canlı okuma (ders, AKTS, T/U, dönem, tür, amaç, ÖÇ, haftalık konular); dosya içe aktarma korundu | final QA (sağlayıcı, yabancı adres reddi), uygulama üzerinden canlı deneme (116 ders) | Ulusal kredi sitede yok; site yapısı değişirse okuma bozulur; resmî API yok | TAMAMLANDI (resmî site üzerinden) |
| 7 | Bölüm Başkanlığı: Bologna’dan getir | Zorunlu + Dış | **08.12:** “Bologna’dan Dersleri Getir” → resmî site; önce karşılaştırma ekranı, onaysız değişiklik yok | uygulama üzerinden canlı deneme | Resmî API yok | TAMAMLANDI (resmî site üzerinden) |
| 8 | YZ destekli soru–çıktı eşleştirme ve öneriler | Zorunlu + Dış | Değişiklik yok | P4 (test sunucusu) | Canlı YZ (API anahtarı) | KISMEN TAMAMLANDI |
| 9 | YZ ile ÖÇ eşleştirme önerisi | F4 + Dış | Değişiklik yok | P4 (test sunucusu) | Canlı YZ | KISMEN TAMAMLANDI |
| 10 | AI ile Değerlendir | F4 + Dış | Değişiklik yok | P4, E2E (test sunucusu) | Canlı YZ çıktı kalitesi | KISMEN TAMAMLANDI |
| 11 | AI Puan Önerisi | F4 + Dış | Değişiklik yok | P4 (test sunucusu) | Canlı YZ | KISMEN TAMAMLANDI |
| 12 | Kurumsal kimlik doğrulama (SSO) | Dış (yönerge: “servis yoksa” yerel yönetim) | Değişiklik yok; yerel JWT + bcrypt ve bölüm başkanı şifre sıfırlama çalışıyor | smoke, P3 | Üniversite kimlik servisi sağlanmadı; uydurulmadı | YAPILMADI |

**Güncel sayım (08.12.2026): 91 TAMAMLANDI, 6 KISMEN TAMAMLANDI, 1 YAPILMADI (toplam 98).** Kalan 7 madde dış kaynağa bağlıdır (canlı YZ, SSO servisi, gerçek fotoğraf/form) ya da isteğe bağlı OCR’dır.

## 12. Teslim öncesi son düzeltmeler (07–08.12.2026)

Ayrıntılı dosya listesi `docs/DUZELTMELER-LISTESI.md` dosyasındadır. Durumlar: **D+T** = düzeltildi ve test edildi · **D** = uygulandı, tam test edilmedi · **M** = mevcut davranış doğrulandı · **Dış** = dış nedenle engelli.

| Konu | Yapılan | Kanıt | Durum |
| --- | --- | --- | --- |
| Sayısal doğrulama (“jjjjjj” sorunu) | Katı ondalık ayrıştırıcı (arayüz + arka uç), `NumberField`, Türkçe zod mesajları, içe aktarmalarda katı ayrıştırma | final QA §1–2 (16 kontrol) | D+T |
| A/B kitapçık eşlemesi | Kısmi Analiz, kapsam (x/y), %0 yerine “Hesaplanamadı”, B öğrencisi kendi kitapçık ayrıntısı, eşleme değişikliğinde gerekçe ve kayıt, notlar değişmez | final QA §4 (21 kontrol) | D+T |
| Optik şablon sürümleri | Gereksiz sürüm yok, “Değişiklik yok” reddi, geçerli sürüm/kodlama gösterimi, tamamlanmış sınav sürümü korunur, katılım etiketleri | final QA §3–4 (7 kontrol) | D+T |
| Bologna canlı entegrasyon | Resmî site sağlayıcısı; TLS: Node CA listesi + işletim sistemi deposu (doğrulama açık) | final QA §8, uygulama üzerinden canlı deneme | D+T |
| Gezinme | Dekanlık: yalnızca “Yönetim Paneli”; bölüm başkanı: tek “Bölüm Yönetimi” | tarayıcı kontrolü | D |
| Arayüz metinleri | 28 uzun açıklama kısaltıldı; “Kontrol Gerekli” etiketi | derleme | D |
| Öğretim elemanı atama | Bölümü olmayan Dekanlık hesabı listede yok; atanması reddedilir | final QA §6 | D+T |
| Yardımcı “Geri Al” | Düğme yalnızca yetkili kullanıcıya gösterilir; arka uç 403 | final QA §6 | D+T (arka uç M) |
| Soru bankası | Zorunlu sayısal puan, düzenleme, rubrik isteğe bağlı, tamamlanmış sınav korunur | final QA §2, §5 | D+T |
| Dönem istatistiği | Eksik bileşende “Ön değerlendirme — kesinleşmedi” | final QA §7 | D+T |
| Sürekli iyileştirme | Tamamlandı/İptal için gerekçe; kısmi veri notu | final QA §7 | D+T |
| Raporlar | Ortak tasarım, tekrar eden tablo başlığı, yatay sayfa, sayfa numarası, sayısal XLSX hücreleri | final QA §4 + görsel PDF kontrolü | D+T |
| YZ | Değişiklik yok; canlı model testi yapılmadı (anahtar yok) | P4/E2E test sunucusu | Dış |
| Güvenlik | Yetki atlatma denemeleri 401/403/400; mongoose yüksek önemli açığı yamalandı | final QA §8, `npm audit` | D+T |
