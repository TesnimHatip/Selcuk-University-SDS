/**
 * Example scenario for the user guides, the demonstration video and browser checks.
 *
 *   npm run scenario:files                      writes the example files to ornek-dosyalar/video-senaryosu
 *   API_URL=http://localhost:5001/api npm run scenario
 *                                               additionally fills a freshly seeded "..._test" database
 *                                               through the normal API (no direct database writes)
 *
 * Everything is synthetic: the questions are written for this file, the students do not exist.
 * The script signs in with the fixed passwords of "..._test" databases, so it cannot work against
 * a real installation; it also refuses unless the server reports a database name ending in "_test".
 */
import fs from 'fs';
import path from 'path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { classListSpreadsheet, createRandom, encodeOpticalFile, formatOpticalLine, generateStudents, simulateAnswers } from '../src/scripts/sampleData';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const L = 'ABCDE';
const OUT = path.resolve(__dirname, '../../ornek-dosyalar/video-senaryosu');

interface Q {
  text: string;
  options: string[];
  answer: number;
}
const QUESTIONS: Q[] = [
  { text: 'Son giren elemanın ilk çıktığı (LIFO) veri yapısı hangisidir?', options: ['Kuyruk', 'Yığın', 'Bağlı liste', 'Hash tablosu', 'Öncelikli kuyruk'], answer: 1 },
  { text: 'Sıralı bir dizide ikili arama algoritmasının en kötü durum karmaşıklığı nedir?', options: ['O(1)', 'O(n)', 'O(log n)', 'O(n log n)', 'O(n²)'], answer: 2 },
  { text: 'Tek yönlü bağlı listede baştan eleman silme işleminin karmaşıklığı nedir?', options: ['O(1) sabit zaman', 'O(n) doğrusal zaman', 'O(log n) logaritmik zaman', 'O(n²) karesel zaman', 'O(2ⁿ) üstel zaman'], answer: 0 },
  { text: 'İkili arama ağacında düğümleri küçükten büyüğe veren dolaşma yöntemi hangisidir?', options: ['Önce kök (preorder)', 'Sonra kök (postorder)', 'Düzey sırası (level order)', 'Ortada kök (inorder)', 'Ters düzey sırası'], answer: 3 },
  { text: 'Hash tablosunda iki anahtarın aynı adrese düşmesine ne ad verilir?', options: ['Taşma', 'Parçalanma', 'Yeniden boyutlandırma', 'Dengeleme', 'Çakışma'], answer: 4 },
  { text: 'Aşağıdaki sıralama algoritmalarından hangisi en kötü durumda O(n log n) zamanda çalışır?', options: ['Kabarcık sıralama', 'Birleştirmeli sıralama', 'Seçmeli sıralama', 'Eklemeli sıralama', 'Rastgele sıralama'], answer: 1 },
  { text: 'Çizgede genişlik öncelikli arama (BFS) hangi yardımcı veri yapısını kullanır?', options: ['Yığın yapısı', 'İkili ağaç yapısı', 'Kuyruk yapısı', 'Matris yapısı', 'Küme yapısı'], answer: 2 },
  { text: 'AVL ağacında bir düğümün alt ağaç yükseklikleri arasındaki fark en fazla kaç olabilir?', options: ['Sıfır', 'Bir', 'İki', 'Üç', 'Sınır yoktur'], answer: 1 },
  { text: 'En küçük elemana sabit zamanda erişmek için en uygun veri yapısı hangisidir?', options: ['Sırasız dizi', 'Çift yönlü bağlı liste', 'Yığın (stack)', 'Küçük kök yığını (min-heap)', 'Dairesel kuyruk'], answer: 3 },
  { text: 'Özyinelemeli bir fonksiyonun sonsuz döngüye girmesini engelleyen nedir?', options: ['Durma koşulu', 'Genel değişken', 'Dizi boyutu', 'Dönüş türü', 'Bellek adresi'], answer: 0 },
];
/** Booklet B: position -> question of A, and per question of A the letters printed for A, B, C, D, E. */
const B_ORDER = [4, 7, 1, 10, 3, 9, 5, 2, 8, 6];
const B_OPTIONS = ['CABDE', 'BCDEA', 'EDCBA', 'DEABC', 'BADCE', 'CDEAB', 'EABCD', 'ACEBD', 'DCBAE', 'BDACE'];
const OUTCOMES = [
  { code: 'ÖÇ1', description: 'Temel veri yapılarını açıklar.', questions: [1, 3, 5, 9] },
  { code: 'ÖÇ2', description: 'Algoritma karmaşıklığını analiz eder.', questions: [2, 6, 8] },
  { code: 'ÖÇ3', description: 'Uygun veri yapısını seçerek problem çözer.', questions: [4, 7, 10] },
];

const bookletB = (): Q[] =>
  B_ORDER.map((k) => {
    const q = QUESTIONS[k - 1];
    const order = B_OPTIONS[k - 1];
    return { text: q.text, options: [...L].map((printed) => q.options[order.indexOf(printed)]), answer: L.indexOf(order[q.answer]) };
  });

async function bookletDocx(code: string, questions: Q[], marked: boolean) {
  const run = (text: string, extra: object = {}) => new TextRun({ text, font: 'Calibri', size: 22, ...extra });
  const children = [
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: 'BIL301 Veri Yapıları ve Algoritmalar', font: 'Calibri', bold: true, size: 30, color: '000000' })] }),
    new Paragraph({ spacing: { after: 200 }, children: [run(`Ara Sınav, Kitapçık ${code}. Süre 40 dakika, 10 soru. (Örnek belge, sentetik sorular)`)] }),
    ...questions.flatMap((q, i) => [
      new Paragraph({ spacing: { before: 160 }, keepNext: true, children: [run(`${i + 1}. ${q.text} (10 puan)`, { bold: false })] }),
      ...q.options.map((o, k) => new Paragraph({ indent: { left: 360 }, keepNext: k < 4, children: [run(`${L[k]}) ${o}`, marked && k === q.answer ? { highlight: 'yellow', bold: true } : {})] })),
    ]),
  ];
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

const STUDENTS = generateStudents(30, 57, '2333110').map((s, i) => ({ ...s, i }));

/** Simulated sheets; students answer on their own booklet. */
function sheets(seed: number, questions: Q[] = QUESTIONS, twoBooklets = true) {
  const rand = createRandom(seed);
  return STUDENTS.slice(0, 28).map((s) => {
    const booklet = twoBooklets && s.i % 2 ? 'B' : 'A';
    const key = (booklet === 'A' ? questions : bookletB()).map((q) => L[q.answer]);
    const ability = [0.97, 0.9, 0.25, 0.62, 0.78, 0.45, 0.85][s.i % 7] + (rand() - 0.5) * 0.12;
    return { studentNumber: s.studentNumber, studentName: s.fullName, bookletType: booklet, answers: simulateAnswers(key, rand, Math.min(ability, 1)) };
  });
}
const optical = (list: ReturnType<typeof sheets>) => encodeOpticalFile(list.map((s) => formatOpticalLine(s)));

async function writeFiles() {
  fs.mkdirSync(OUT, { recursive: true });
  const first = sheets(11);
  // Two typical reader problems, so the matching step has something to show.
  first[4] = { ...first[4], studentNumber: `${first[4].studentNumber.slice(0, 8)}*` };
  first[9] = { ...first[9], bookletType: ' ' };
  const files: [string, Buffer][] = [
    ['1-kitapcik-A-cevaplar-isaretli.docx', await bookletDocx('A', QUESTIONS, true)],
    ['2-kitapcik-B.docx', await bookletDocx('B', bookletB(), false)],
    ['3-sinif-listesi.xlsx', await classListSpreadsheet(STUDENTS)],
    ['4-optik-okuyucu-ciktisi.txt', optical(first)],
  ];
  for (const [name, data] of files) fs.writeFileSync(path.join(OUT, name), data);
  fs.writeFileSync(
    path.join(OUT, 'OKUBENI.txt'),
    '﻿Video ve deneme için örnek dosyalar. Sorular ve öğrenciler tamamen uydurmadır.\r\n\r\n' +
      '1  A kitapçığı: doğru şıklar sarı ile işaretli (cevap anahtarı belgeden okunur).\r\n2  B kitapçığı: aynı sorular, farklı soru ve şık sırası; işaret yok.\r\n' +
      '3  Sınıf listesi: 30 öğrenci.\r\n4  Optik okuyucu çıktısı: 28 kayıt. Bir numara eksik okunmuş, bir kayıtta kitapçık kodu yok.\r\n   Şablon: Varsayılan şablon.\r\n',
  );
  console.log(`Örnek dosyalar: ${OUT}`);
  return { first: optical(first), list: files[2][1], a: files[0][1], b: files[1][1] };
}

// ------------------------------------------------------------------ filling a test installation

const BASE = process.env.API_URL ?? '';
async function call(method: string, url: string, token?: string, body?: unknown) {
  const res = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as Json;
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${JSON.stringify(json)?.slice(0, 500)}`);
  return json.data as Json;
}
async function upload(url: string, token: string, name: string, data: Buffer) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(data)]), name);
  const res = await fetch(BASE + url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
  const json = (await res.json().catch(() => null)) as Json;
  if (!res.ok) throw new Error(`upload ${url} -> ${res.status} ${JSON.stringify(json)?.slice(0, 500)}`);
  return json.data as Json;
}
const login = async (email: string, password: string) => (await call('POST', '/auth/login', undefined, { email, password })).token as string;
const texts = {
  genel: 'Sınava 28 öğrenci katıldı. Sınıf ortalaması beklenen düzeydedir; temel kavram sorularında başarı yüksektir.',
  oneriler: 'Çizge dolaşma ve dengeli ağaç konuları için bir uygulama saati ayrılacaktır.',
};

async function fill(files: Awaited<ReturnType<typeof writeFiles>>) {
  const ayse = await login('ayse.yilmaz@selcuk.edu.tr', 'Ogretim2026!');
  const dean = await login('admin@selcuk.edu.tr', 'Admin2026!');
  const head = await login('mehmet.kaya@selcuk.edu.tr', 'Ogretim2026!');
  const terms = (await call('GET', '/org/terms', dean)).terms as Json[];
  const guz = terms.find((t) => t.academicYear === '2026-2027' && t.season === 'GUZ');
  const course = ((await call('GET', `/courses?termId=${guz._id}`, ayse)).courses as Json[]).find((c) => c.courseCode === 'BIL301');

  // Plan: Dönem içi 40 (70/20/10) + Dönem sonu 60, bonus up to 5 points.
  await call('PUT', `/courses/${course._id}/assessment-policy`, ayse, {
    groups: [
      { label: 'Dönem içi', weight: 40, components: [{ examType: 'MIDTERM', weight: 70 }, { examType: 'PROJECT', weight: 20 }, { examType: 'QUIZ', weight: 10 }] },
      { label: 'Dönem sonu', weight: 60, components: [{ examType: 'FINAL', weight: 100 }] },
    ],
    makeupReplacesFinal: true,
    bonusRule: { enabled: true, maxPoints: 5 },
    note: 'Dönem başı değerlendirme planı',
  });

  const optic = async (examType: string, title: string | undefined, data: Buffer, existing?: string) => {
    const id = existing ?? ((await call('POST', `/courses/${course._id}/exams`, ayse, { examType, evaluationType: 'MULTIPLE_CHOICE', ...(title && { title }) })).exam._id as string);
    await upload(`/exams/${id}/files/optical${existing ? '?replace=true' : ''}`, ayse, 'optik-okuyucu-ciktisi.txt', data);
    await upload(`/exams/${id}/files/class-list${existing ? '?replace=true' : ''}`, ayse, 'sinif-listesi.xlsx', files.list);
    await upload(`/exams/${id}/files/question`, ayse, 'kitapcik-A.docx', files.a);
    await call('POST', `/exams/${id}/steps/upload/complete`, ayse);
    const ex = (await call('POST', `/exams/${id}/question-extractions`, ayse, { useAi: false })).extraction;
    return { id, ex };
  };
  const approve = (id: string, ex: Json) => call('POST', `/exams/${id}/question-extractions/${ex._id}/approve`, ayse, { items: ex.items.map((i: Json) => ({ question: i.question, text: i.text, format: i.format, options: i.options, answer: i.answer, points: i.points, confirmed: true })) });
  const withB = async (id: string) => {
    const s = (await upload(`/exams/${id}/booklets/B/suggest-mapping`, ayse, 'kitapcik-B.docx', files.b)).suggestion;
    await call('PUT', `/exams/${id}/canonical-map`, ayse, { mappings: [{ booklet: 'B', positions: s.rows.map((r: Json) => r.position), options: s.rows.map((r: Json) => r.options) }], deriveKeys: true, bookletCount: 2, reason: 'B kitapçığı belgeden eşlendi' });
  };
  const finish = async (id: string) => {
    await call('POST', `/exams/${id}/steps/matching/complete`, ayse);
    await call('POST', `/exams/${id}/steps/grades/complete`, ayse);
    await call('PUT', `/exams/${id}/learning-outcomes`, ayse, { outcomes: OUTCOMES, complete: true });
  };

  // 1. Ara Sınav of the seed is at step 1: filled completely with two booklets.
  const exams = (await call('GET', `/courses/${course._id}/exams`, ayse)).exams as Json[];
  const mid = exams.find((e) => e.examType === 'MIDTERM');
  const m = await optic('MIDTERM', undefined, optical(sheets(11)), mid?._id);
  await approve(m.id, m.ex);
  await withB(m.id);
  await finish(m.id);
  await call('POST', `/exams/${m.id}/evaluations/own`, ayse, { texts: Object.fromEntries(Object.entries(await sections()).map(([k, v]) => [k, v])) }).catch((e) => console.log('  değerlendirme metni atlandı:', e.message));

  // 2. Project out of 100 (open scoring), complete.
  const p = (await call('POST', `/courses/${course._id}/exams`, ayse, { examType: 'PROJECT', evaluationType: 'OPEN_ENDED' })).exam._id;
  const up = await upload(`/exams/${p}/files/class-list`, ayse, 'sinif-listesi.xlsx', files.list);
  await call('POST', `/exams/${p}/steps/class-list/complete`, ayse);
  await call('PUT', `/exams/${p}/open-questions`, ayse, { questions: [{ maxScore: 60 }, { maxScore: 40 }], complete: true });
  await call('PUT', `/exams/${p}/open-scores`, ayse, { entries: up.exam.studentResults.map((s: Json, i: number) => ({ studentId: s._id, attended: i !== 12, scores: i === 12 ? [null, null] : [35 + ((i * 7) % 26), 20 + ((i * 5) % 21)] })), complete: true });
  await call('PUT', `/exams/${p}/learning-outcomes`, ayse, { outcomes: [{ code: 'ÖÇ3', description: 'Uygun veri yapısını seçerek problem çözer.', questions: [1, 2] }], complete: true });

  // 3. Kısa Sınav with two reader problems, stopped at the matching step (guide and video).
  const q = await optic('QUIZ', 'Yığın ve kuyruk', files.first);
  await approve(q.id, q.ex);
  await withB(q.id);

  // 4. A second quiz stopped while the answers of the document wait for approval.
  const q2 = await optic('QUIZ', 'Ağaçlar', optical(sheets(23, QUESTIONS, false)));

  // 5. Reports: one sent and returned for revision, one sent.
  const body = { type: 'SINAV_DEGERLENDIRME', examId: m.id, papers: { high: 2, middle: 1, low: 2 }, includeIdentities: true };
  const sent = (await call('POST', '/reports/submissions', ayse, { ...body, note: 'Ara sınav değerlendirmesi' })).submission;
  await call('GET', `/reports/submissions/${sent._id}/report`, head);
  await call('POST', `/reports/submissions/${sent._id}/revision`, head, { reason: 'Başarısı düşük sorular için kısa bir açıklama ekleyin.' });
  await call('POST', '/reports/submissions', ayse, { ...body, note: 'Açıklama eklendi' });
  const bil203 = ((await call('GET', `/courses?termId=${guz._id}`, ayse)).courses as Json[]).find((c) => c.courseCode === 'BIL203');
  const e203 = ((await call('GET', `/courses/${bil203._id}/exams`, ayse)).exams as Json[]).filter((e) => e.status === 'COMPLETED');
  await call('POST', '/reports/submissions', ayse, { type: 'SINAV_DEGERLENDIRME', examId: e203[0]._id, papers: { high: 1, middle: 1, low: 1 }, includeIdentities: false });
  await call('POST', '/improvements', ayse, { courseId: course._id, outcomeCode: 'ÖÇ3', issue: 'Çizge ve ağaç dolaşma sorularında başarı düşük.', evidence: { text: 'Ara sınavda ÖÇ3 başarısı diğer çıktıların altında kaldı.' }, plannedAction: 'Bir uygulama saati ve örnek soru seti eklenecek.', responsible: 'Ayşe Yılmaz', targetTermId: terms.find((t) => t.season === 'BAHAR' && t.academicYear === '2026-2027')?._id }).catch((e) => console.log('  iyileştirme kaydı atlandı:', e.message));
  console.log(JSON.stringify({ course: course._id, midterm: m.id, project: p, quiz: q.id, quiz2: q2.id, submission: sent._id }));
}
async function sections() {
  const { EVALUATION_SECTIONS } = await import('../src/models');
  const values = [texts.genel, texts.oneriler];
  return Object.fromEntries((EVALUATION_SECTIONS as readonly string[]).map((s, i) => [s, i === 0 ? values[0] : i === EVALUATION_SECTIONS.length - 1 ? values[1] : 'Sonuçlar soru ve öğrenme çıktısı düzeyinde incelendi; düşük başarılı konular derste yeniden ele alınacaktır.']));
}

async function main() {
  const files = await writeFiles();
  if (process.argv.includes('--files-only')) return;
  if (!BASE) throw new Error('API_URL gerekli, örneğin API_URL=http://localhost:5001/api');
  if (!/_test$/.test(process.env.SCENARIO_DB ?? '')) throw new Error('SCENARIO_DB, sunucunun kullandığı ve adı "_test" ile biten veritabanı olmalıdır.');
  await fill(files);
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
