/**
 * Safe live connection test for the Gemini provider (npm run ai:gemini-check).
 *
 * - Reads AI_PROVIDER, GEMINI_API_KEY, AI_MODEL, AI_TIMEOUT_MS and
 *   GEMINI_RETRY_ATTEMPTS from backend/.env.
 * - Does NOT connect to MongoDB and sends NO student or database data: only the
 *   fixed synthetic sentences below are sent.
 * - Never prints the API key (only whether it is set). Provider errors are shown
 *   as sanitised details (HTTP status, Google status, message).
 * - Transient errors (e.g. 503 "high demand") are retried with the same bounded
 *   policy as the application. Another model is NEVER tried automatically.
 *
 *   npx tsx scripts/gemini-connection-test.ts               model check + plain text + structured JSON
 *   npx tsx scripts/gemini-connection-test.ts --model-only  model check only (no generation)
 *   npx tsx scripts/gemini-connection-test.ts --list-models text models visible to the key (no generation)
 *   npx tsx scripts/gemini-connection-test.ts --schemas     also sends the 4 SDS output schemas (synthetic prompt)
 */
import { z } from 'zod';
import { env } from '../src/config/env';
import { AppError } from '../src/utils/AppError';
import {
  geminiErrorDetails,
  geminiPlainText,
  geminiStructured,
  listGeminiTextModels,
  safeGeminiError,
  verifyGeminiModel,
  type RetryNotice,
} from '../src/services/ai/geminiProvider';

const SYNTHETIC_TEXT = 'Bu, SDS için sentetik bir bağlantı testidir; öğrenci veya kurum verisi içermez. 2 ile 3 sayılarının toplamını hesapla.';
const schema = z.object({
  durum: z.enum(['TAMAM']),
  toplam: z.number(),
});

const line = (label: string, value: string) => console.log(`  ${label.padEnd(22)} ${value}`);
const onRetry = (n: RetryNotice) =>
  console.log(
    `  … geçici hata (HTTP ${n.details.httpStatus ?? 'ağ'}${n.details.googleStatus ? ` ${n.details.googleStatus}` : ''}); ${(n.waitMs / 1000).toFixed(1)} sn sonra deneme ${n.attempt + 1}/${n.maxAttempts}`,
  );

async function main() {
  const args = process.argv.slice(2);
  console.log('SDS — Gemini bağlantı testi (yalnızca sentetik veri)\n');
  line('AI_PROVIDER', env.ai.provider || '(boş)');
  line('AI_MODEL', env.ai.model || '(boş)');
  line('GEMINI_API_KEY', env.ai.geminiApiKey ? 'tanımlı (değer gösterilmez)' : 'TANIMLI DEĞİL');
  line('AI_ENABLED', env.ai.enabled ? 'true' : 'false');
  line('AI_TIMEOUT_MS', String(env.ai.timeoutMs));
  line('Yeniden deneme', `en çok ${env.ai.geminiRetryAttempts} deneme (GEMINI_RETRY_ATTEMPTS), ilk bekleme ${env.ai.geminiRetryBaseMs} ms`);
  if (env.ai.baseUrl) line('AI_BASE_URL', 'DOLU — istekler yerel test sunucusuna gider, gerçek Google’a değil');
  console.log('');

  if (env.ai.provider !== 'gemini') return fail('AI_PROVIDER=gemini olarak ayarlanmalı (backend/.env).');
  if (!env.ai.geminiApiKey) return fail('GEMINI_API_KEY tanımlı değil (backend/.env).');

  if (args.includes('--list-models')) {
    console.log('Anahtarın görebildiği metin üretim modelleri (models.list; üretim isteği yok):');
    const names = await listGeminiTextModels();
    for (const n of names) console.log(`  ${n === env.ai.model ? '→' : ' '} ${n}`);
    console.log(`\n  ${names.length} model. Not: listede görünmek üretimin çalışacağını garanti etmez; modeli bu testle doğrulayın.`);
    return done('Model listesi alındı.');
  }

  if (!env.ai.model) return fail('AI_MODEL tanımlı değil. Anahtarınızın erişebildiği bir Gemini modelinin adını girin (--list-models).');
  if (/^claude/i.test(env.ai.model)) return fail(`AI_MODEL ("${env.ai.model}") bir Anthropic modeli; bir Gemini modeli girin.`);
  if (!env.ai.enabled) console.log('  Not: AI_ENABLED=false; uygulamada yapay zekâ kapalı kalır. Test yine de yapılıyor.\n');

  console.log('1) Model erişimi kontrol ediliyor (models.get) ...');
  const info = await verifyGeminiModel({ force: true, onRetry });
  line('Model', `${info.name}${info.displayName ? ` (${info.displayName})` : ''}`);
  if (info.outputTokenLimit) line('Çıktı sınırı', `${info.outputTokenLimit} token`);
  console.log('  ✓ Model listede ve metin üretimini (generateContent) destekliyor.\n');
  if (args.includes('--model-only')) return done('Model erişimi doğrulandı (üretim denenmedi).');

  console.log('2) Düz metin üretimi (şemasız, sentetik) ...');
  const plain = await geminiPlainText('Bu sentetik bir bağlantı testidir. 2 ile 3 sayılarının toplamını yaz; yalnızca sayıyı yaz.', onRetry);
  line('Yanıt veren model', plain.model);
  line('Yanıt', JSON.stringify(plain.text.slice(0, 60)));
  console.log('  ✓ Metin üretimi çalışıyor.\n');

  console.log('3) Yapılandırılmış JSON çıktısı (SDS ile aynı yol, sentetik metin) ...');
  const result = await geminiStructured({
    system: 'Bu bir bağlantı testidir. Yalnızca istenen JSON nesnesini üret: durum alanına "TAMAM", toplam alanına sonucu yaz.',
    content: [{ type: 'text', text: SYNTHETIC_TEXT }],
    schema,
    maxTokens: 2048,
    onRetry,
  });
  line('Yanıt veren model', result.model);
  line('Token (girdi/çıktı)', `${result.inputTokens ?? '?'} / ${result.outputTokens ?? '?'}`);
  if (result.outcome === 'REFUSED') return fail('Model isteği güvenlik nedeniyle yanıtlamadı.');
  if (result.outcome === 'INCOMPLETE') return fail('Yanıt eksik veya JSON değil (ör. çıktı sınırı). Başka bir model deneyin.');
  const checked = schema.safeParse(result.parsed);
  if (!checked.success) return fail('Yanıt beklenen şemaya uymadı.');
  line('Doğrulanan yanıt', JSON.stringify(checked.data));
  if (checked.data.toplam !== 5) console.log('  Uyarı: model toplamı yanlış hesapladı; yanıtlar her zaman öğretmen onayından geçmelidir.');
  console.log('  ✓ Yapılandırılmış çıktı alındı ve doğrulandı.\n');

  if (args.includes('--schemas')) await schemaCheck();
  return done('Gemini bağlantısı çalışıyor. Uygulamada kullanmak için Bilgi İşlem Yöneticisi “Sistem Ayarları” ekranından yapay zekâ veri iznini de vermelidir.');
}

/** Sends each SDS output schema once with a synthetic prompt: does Google accept the schema, does the answer validate? */
async function schemaCheck() {
  const { evaluationSchema } = await import('../src/services/ai/evaluationService');
  const { aiQuestionSchema } = await import('../src/services/ai/questionExtractionService');
  const { suggestionSchema } = await import('../src/services/ai/scoreSuggestionService');
  const { mappingSchema } = await import('../src/services/analysis/outcomeService');
  const schemas: [string, z.ZodType][] = [
    ['Cevap anahtarı çıkarma', aiQuestionSchema],
    ['ÖÇ eşleştirme', mappingSchema],
    ['Akademik değerlendirme', evaluationSchema],
    ['Açık uçlu puan önerisi', suggestionSchema],
  ];
  console.log('4) SDS çıktı şemaları (her biri için tek sentetik istek) ...');
  for (const [label, s] of schemas) {
    try {
      const r = await geminiStructured({
        system: 'Bu bir şema uyumluluk testidir. Verilen JSON şemasına uyan, çok kısa, tamamen uydurma ve kişisel veri içermeyen bir örnek üret. Diziler en fazla bir öğe içersin.',
        content: [{ type: 'text', text: 'Sentetik örnek: "Ders: Örnek Ders. Soru 1: 2+3 kaçtır? Cevap: B."' }],
        schema: s,
        maxTokens: 4096,
        onRetry,
      });
      const valid = r.outcome === 'OK' && s.safeParse(r.parsed).success;
      line(label, r.outcome !== 'OK' ? `Google şemayı kabul etti; yanıt ${r.outcome}` : valid ? 'Google şemayı kabul etti; yanıt doğrulandı ✓' : 'Google şemayı kabul etti; örnek yanıt doğrulamadan geçmedi (SDS böyle yanıtları reddeder)');
    } catch (error) {
      const d = geminiErrorDetails(error);
      line(label, `HATA — ${error instanceof AppError ? error.message : `HTTP ${d.httpStatus ?? '?'} ${d.googleStatus ?? ''} ${d.message ?? ''}`}`);
    }
  }
  console.log('');
}

function done(message: string) {
  console.log(`SONUÇ: ${message}`);
  process.exit(0);
}
function fail(message: string) {
  console.log(`SONUÇ: BAŞARISIZ — ${message}`);
  process.exit(1);
}

main().catch((error) => {
  // Only sanitised details are printed (never the key or request headers).
  if (error instanceof AppError) return fail(error.message);
  const d = geminiErrorDetails(error);
  console.log(`  Ayrıntı: HTTP ${d.httpStatus ?? '-'} · ${d.googleStatus ?? '-'}${d.reason ? ` · ${d.reason}` : ''} · ${d.message ?? '-'}`);
  fail(safeGeminiError(error));
});
