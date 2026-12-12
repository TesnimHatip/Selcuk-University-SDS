import http from 'http';

/**
 * TEST FIXTURE — NOT A REAL AI MODEL.
 *
 * A tiny local HTTP server that answers the Anthropic Messages API request
 * shape (POST /v1/messages) and the Google Gemini API shape
 * (GET /v1beta/models/{model}, POST /v1beta/models/{model}:generateContent)
 * with canned, deterministic structured output, so
 * the automated Phase 4 tests can exercise the whole AI pipeline (schema
 * validation, evidence checking, human review, privacy filtering) without a
 * real API key. The backend marks every response obtained through
 * AI_BASE_URL as "testFixture"; the UI shows it as a test response.
 *
 * Some answers are deliberately wrong (an answer claimed to be in the
 * document, an unknown outcome code, a fabricated percentage, an out-of-range
 * score) so the tests can verify that the backend flags or rejects them.
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * normal/invalid/refusal/error work for both providers. The remaining modes
 * simulate Gemini failures: badkey (400 API_KEY_INVALID), ratelimit (429),
 * slow (answers after 6 s), malformed (text that is not JSON), maxtokens
 * (finishReason MAX_TOKENS) and promptblock (promptFeedback.blockReason).
 */
export type FixtureMode = 'normal' | 'invalid' | 'refusal' | 'error' | 'badkey' | 'ratelimit' | 'slow' | 'malformed' | 'maxtokens' | 'promptblock';

export interface FixtureServer {
  url: string;
  requests: Json[];
  /** Gemini model lookups (GET /v1beta/models/...): model names requested. */
  modelLookups: string[];
  setMode: (m: FixtureMode) => void;
  /**
   * Gemini only: the next `count` generateContent calls fail with `status`
   * (default 503 UNAVAILABLE "high demand"), optionally with a Retry-After header
   * or a google.rpc.RetryInfo delay; later calls follow the current mode.
   */
  failNext: (count: number, opts?: { status?: number; retryAfter?: string; retryInfo?: string }) => void;
  close: () => Promise<void>;
}

/** Gemini request body -> the Anthropic-like shape answerFor() understands. */
const fromGemini = (body: Json): Json => ({
  system: (body.systemInstruction?.parts ?? []).map((p: Json) => p.text ?? '').join('\n'),
  messages: [
    {
      content: (body.contents?.[0]?.parts ?? []).map((p: Json) =>
        p.inlineData ? { type: 'document' } : { type: 'text', text: p.text ?? '' },
      ),
    },
  ],
});

const geminiError = (code: number, status: string, message: string, reason?: string) =>
  JSON.stringify({ error: { code, message, status, ...(reason && { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] }) } });

function geminiModel(name: string) {
  if (/missing|yok/i.test(name)) return null;
  return {
    name: `models/${name}`,
    displayName: `Test fixture (${name})`,
    inputTokenLimit: 1000000,
    outputTokenLimit: 65536,
    // REST field name; the SDK exposes it as Model.supportedActions.
    supportedGenerationMethods: /embedding/i.test(name) ? ['embedContent'] : ['generateContent', 'countTokens'],
  };
}

const textOf = (body: Json) =>
  (typeof body.messages?.[0]?.content === 'string' ? [{ type: 'text', text: body.messages[0].content }] : body.messages?.[0]?.content ?? [])
    .map((c: Json) => (c.type === 'text' ? c.text : c.type === 'document' ? '[PDF]' : ''))
    .join('\n');
const between = (s: string, tag: string) => new RegExp(`<${tag}>\\n?([\\s\\S]*?)\\n?</${tag}>`).exec(s)?.[1] ?? '';
const trNum = (n: number) => n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });

function answerFor(body: Json): Json {
  const system = String(body.system ?? '');
  const text = textOf(body);
  if (system.includes('sınav belgesinden')) {
    const doc = between(text, 'soru_belgesi');
    const numbers = [...new Set([...doc.matchAll(/^\s*(\d{1,3})[.)]\s/gm)].map((m) => Number(m[1])))].filter((n) => n < 100);
    return {
      questions: numbers.map((n) => ({
        question: n,
        text: `(fixture) Soru ${n}`,
        format: 'COKTAN_SECMELI',
        options: ['A', 'B', 'C', 'D'].map((l) => ({ label: l, text: `${l} seçeneği` })),
        // Deliberately wrong: claims question 4's answer is written in the document.
        answerInDocument: n === 4 ? ['C'] : [],
        suggestedAnswer: n === 6 ? ['B'] : [],
        points: null,
        uncertain: n === 6,
        note: n === 6 ? 'Belgede cevap yok; öneridir.' : '',
      })),
      warnings: ['Fixture: test yanıtı'],
    };
  }
  if (system.includes('öğrenme çıktılarıyla eşleştiren')) {
    const codes = between(text, 'ogrenme_ciktilari').split('\n').map((l) => l.split(':')[0].trim()).filter(Boolean);
    const qs = [...between(text, 'sorular').matchAll(/Soru (\d+):/g)].map((m) => Number(m[1]));
    const mappings: Json[] = [];
    for (const q of qs) {
      if (q === 3 && codes.length > 1) {
        mappings.push({ question: q, outcome: codes[0], relation: 'BIRINCIL', weight: 0.7, justification: 'Fixture: birincil', uncertain: false });
        mappings.push({ question: q, outcome: codes[1], relation: 'IKINCIL', weight: 0.3, justification: 'Fixture: ikincil', uncertain: true });
      } else {
        mappings.push({ question: q, outcome: codes[(q - 1) % codes.length], relation: 'BIRINCIL', weight: 1, justification: 'Fixture', uncertain: false });
      }
    }
    // Deliberately invalid: an outcome that does not exist.
    mappings.push({ question: 1, outcome: 'ÖÇ99', relation: 'IKINCIL', weight: 0.2, justification: 'Fixture: geçersiz', uncertain: true });
    return { mappings };
  }
  if (system.includes('değerlendiren bir yardımcı')) {
    const ev = JSON.parse(between(text, 'sinav_istatistikleri') || '{}');
    const mean = ev.sinif?.mean ?? 0;
    const hardest = [...(ev.sorular ?? [])].filter((q: Json) => q.dogruYuzdesi !== null).sort((a: Json, b: Json) => a.dogruYuzdesi - b.dogruYuzdesi)[0];
    const firstOutcome = ev.ogrenmeCiktilari?.[0];
    return {
      items: [
        { section: 'genelDegerlendirme', text: `Verilere göre sınıf ortalaması ${trNum(mean)} puandır.`, claims: [{ metric: 'ortalama', question: null, outcome: null, value: mean }] },
        { section: 'basariDuzeyi', text: `Geçme oranı %${trNum(ev.sinif?.passingRate ?? 0)} olarak hesaplanmıştır.`, claims: [{ metric: 'gecmeOrani', question: null, outcome: null, value: ev.sinif?.passingRate ?? 0 }] },
        { section: 'gucluYonler', text: 'Öğrencilerin çoğu temel kavram sorularını yanıtlamıştır.', claims: [] },
        // Deliberately fabricated number (not in the statistics).
        { section: 'gelistirilmesiGerekenler', text: 'Soru 1 için doğru cevap oranı %12,5 olarak gerçekleşmiştir.', claims: [{ metric: 'soruDogruYuzdesi', question: 1, outcome: null, value: 12.5 }] },
        hardest
          ? { section: 'zorSorular', text: `En zor soru Soru ${hardest.soru}; doğru yüzdesi %${trNum(hardest.dogruYuzdesi)}.`, claims: [{ metric: 'soruDogruYuzdesi', question: hardest.soru, outcome: null, value: hardest.dogruYuzdesi }] }
          : { section: 'zorSorular', text: 'Belirgin zor soru yok.', claims: [] },
        firstOutcome
          ? { section: 'ogrenmeCiktisiBulgulari', text: `${firstOutcome.kod} başarı yüzdesi %${trNum(firstOutcome.basariYuzdesi ?? 0)}.`, claims: [{ metric: 'ciktiBasarisi', question: null, outcome: firstOutcome.kod, value: firstOutcome.basariYuzdesi ?? 0 }] }
          : { section: 'ogrenmeCiktisiBulgulari', text: 'Çıktı yok.', claims: [] },
        (() => {
          const w = [...(ev.sorular ?? [])].filter((q: Json) => q.enCokSecilenYanlisSik).sort((a: Json, b: Json) => b.enCokSecilenYanlisSik.yuzde - a.enCokSecilenYanlisSik.yuzde)[0];
          return w
            ? { section: 'iyilestirmeOnerileri', text: `Soru ${w.soru} için öğrencilerin %${trNum(w.enCokSecilenYanlisSik.yuzde)} kadarı aynı yanlış şıkkı (${w.enCokSecilenYanlisSik.sik}) seçti; sorunun ifadesi incelenmelidir.`, claims: [{ metric: 'soruEnCokSecilenYanlisSikYuzdesi', question: w.soru, outcome: null, value: w.enCokSecilenYanlisSik.yuzde }] }
            : { section: 'iyilestirmeOnerileri', text: 'Zorlanılan konular için ek uygulama yapılması önerilir.', claims: [] };
        })(),
      ],
    };
  }
  if (system.includes('bağlantı testidir')) return { durum: 'TAMAM', toplam: 5 }; // scripts/gemini-connection-test.ts
  if (system.includes('puan ÖNERİSİ')) {
    const refs = [...text.matchAll(/<cevap no="(\d+)">/g)].map((m) => Number(m[1]));
    const max = Number(/0 ile (\d+(?:\.\d+)?) arasında/.exec(system)?.[1] ?? 10);
    return {
      scores: refs.map((ref, i) => ({
        ref,
        // The last one is deliberately out of range.
        score: i === refs.length - 1 && refs.length > 1 ? max + 5 : Math.min(max, (ref % (max + 1)) || max / 2),
        explanation: `Fixture açıklaması ${ref}`,
        needsReview: ref === 1,
      })),
    };
  }
  return {};
}

export function startAiFixture(port = 5099): Promise<FixtureServer> {
  const requests: Json[] = [];
  const modelLookups: string[] = [];
  let mode: FixtureMode = 'normal';
  let pendingFailures: { count: number; status: number; retryAfter?: string; retryInfo?: string } = { count: 0, status: 503 };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const gemini = /^\/v1beta\/models\/([^:?/]+)(:generateContent)?/.exec(req.url ?? '');
      if (gemini) return handleGemini(req, res, gemini[1], !!gemini[2], raw);
      if (!req.url?.startsWith('/v1/messages') || req.method !== 'POST') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'not found' } }));
      }
      const body = JSON.parse(raw || '{}');
      requests.push({ headers: { authorization: req.headers.authorization ?? req.headers['x-api-key'], 'anthropic-beta': req.headers['anthropic-beta'] }, body });
      if (mode === 'error') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'fixture failure' } }));
      }
      const content = mode === 'refusal' ? [] : [{ type: 'text', text: mode === 'invalid' ? '{"beklenmeyen": true}' : JSON.stringify(answerFor(body)) }];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          id: `msg_fixture_${requests.length}`,
          type: 'message',
          role: 'assistant',
          model: 'test-fixture-model',
          content,
          stop_reason: mode === 'refusal' ? 'refusal' : 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 100, output_tokens: 50 },
        }),
      );
    });
  });
  function handleGemini(req: http.IncomingMessage, res: http.ServerResponse, model: string, generate: boolean, raw: string) {
    const key = String(req.headers['x-goog-api-key'] ?? '');
    const send = (code: number, body: string) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(body);
    };
    if (mode === 'badkey') return send(400, geminiError(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID'));
    if (!generate) {
      modelLookups.push(model);
      const info = geminiModel(model);
      return info ? send(200, JSON.stringify(info)) : send(404, geminiError(404, 'NOT_FOUND', `models/${model} is not found for API version v1beta.`));
    }
    const body = JSON.parse(raw || '{}');
    requests.push({ provider: 'gemini', url: req.url, headers: { authorization: key }, body, at: Date.now() });
    // Listed by models.get, but generation refused (as Google does for retired models).
    if (/gen404/i.test(model)) return send(404, geminiError(404, 'NOT_FOUND', `This model models/${model} is no longer available to new users.`));
    if (pendingFailures.count > 0) {
      pendingFailures.count--;
      const f = pendingFailures;
      const message = f.status === 429 ? 'Resource has been exhausted (e.g. check quota).' : 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.';
      const status = f.status === 429 ? 'RESOURCE_EXHAUSTED' : 'UNAVAILABLE';
      const errorBody = { error: { code: f.status, message, status, ...(f.retryInfo && { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: f.retryInfo }] }) } };
      res.writeHead(f.status, { 'Content-Type': 'application/json', ...(f.retryAfter && { 'Retry-After': f.retryAfter }) });
      return res.end(JSON.stringify(errorBody));
    }
    if (mode === 'ratelimit') return send(429, geminiError(429, 'RESOURCE_EXHAUSTED', 'Resource has been exhausted (e.g. check quota).'));
    if (mode === 'error') return send(500, geminiError(500, 'INTERNAL', 'fixture failure'));
    const usageMetadata = { promptTokenCount: 100, candidatesTokenCount: 50, totalTokenCount: 150 };
    const reply = (candidate: Json, extra: Json = {}) => send(200, JSON.stringify({ candidates: candidate ? [candidate] : [], usageMetadata, modelVersion: 'test-fixture-model', responseId: `gemini_fixture_${requests.length}`, ...extra }));
    const textCandidate = (text: string, finishReason = 'STOP') => ({ content: { role: 'model', parts: [{ text }] }, finishReason, index: 0 });
    if (mode === 'promptblock') return reply(null, { promptFeedback: { blockReason: 'SAFETY' } });
    if (mode === 'refusal') return reply({ finishReason: 'SAFETY', index: 0 });
    if (mode === 'maxtokens') return reply(textCandidate('{"items": [', 'MAX_TOKENS'));
    if (mode === 'malformed') return reply(textCandidate('Bu bir JSON yanıtı değil.'));
    if (mode === 'invalid') return reply(textCandidate('{"beklenmeyen": true}'));
    const answer = JSON.stringify(answerFor(fromGemini(body)));
    if (mode === 'slow') {
      const t = setTimeout(() => reply(textCandidate(answer)), 6000);
      res.on('close', () => clearTimeout(t));
      return;
    }
    return reply(textCandidate(answer));
  }

  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        modelLookups,
        setMode: (m) => (mode = m),
        failNext: (count, opts = {}) => (pendingFailures = { count, status: opts.status ?? 503, retryAfter: opts.retryAfter, retryInfo: opts.retryInfo }),
        close: () => new Promise((r) => {
          server.closeAllConnections();
          server.close(() => r());
        }),
      }),
    ),
  );
}
