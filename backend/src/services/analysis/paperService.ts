import path from 'path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument, IStudentResult } from '../../models/Exam';
import { OmrScan } from '../../models/Phase4';
import { AppError } from '../../utils/AppError';
import { ANSWER_OPTIONS, bookletCodes } from '../../utils/constants';
import { round2 } from '../../utils/text';
import { examLabel } from '../exams/examService';
import { optionOrderFor, positionsFor } from '../exams/grading';
import type { IOmrLayout } from '../../models/Governance';
import { formGeometry, locatedPage } from '../omr/omrService';
import { readStoredFile } from '../storage';
import { selectRepresentatives, type RepresentativeCounts } from './analysisService';

/**
 * "En iyi / orta / en zayıf sınav kâğıtları": a student's optical answer sheet with the result
 * drawn on it — green for correct, red for wrong, neutral for blank, the score in the upper right
 * corner. Every colour comes from the stored grading result of the student's OWN booklet, i.e. the
 * same data that produced the score.
 *
 * If the exam was read from scanned forms, the marks are drawn on the real scan. Otherwise the
 * sheet is redrawn from the optical reader record and says so; a scan is never imitated.
 */

export type PaperGroup = 'EN_IYI' | 'ORTA' | 'EN_ZAYIF' | 'SECILEN';
export const PAPER_GROUP_LABELS: Record<PaperGroup, string> = { EN_IYI: 'En yüksek puanlı', ORTA: 'Orta (medyana en yakın)', EN_ZAYIF: 'En düşük puanlı', SECILEN: 'Seçilen öğrenci' };

export interface PaperAnswer {
  /** Question number printed in the student's booklet. */
  question: number;
  answer: string;
  accepted: string[];
  status: 'CORRECT' | 'WRONG' | 'BLANK' | 'INVALID' | 'CANCELLED';
  earned: number;
  points: number;
}
export interface PaperModel {
  studentId: string;
  group: PaperGroup;
  studentNumber: string;
  fullName: string;
  booklet: string | null;
  bookletCount: number;
  optionCount: number;
  exam: string;
  course: string;
  score: number | null;
  maxScore: number | null;
  rawScore: number | null;
  bonus: number;
  manual: boolean;
  correct: number;
  wrong: number;
  blank: number;
  invalid: number;
  cancelled: number;
  answers: PaperAnswer[];
  open: { question: number; earned: number; points: number }[];
  source: 'TARAMA' | 'YENIDEN_OLUSTURULDU';
}

const STATUSES = new Set(['CORRECT', 'WRONG', 'BLANK', 'INVALID', 'CANCELLED']);

export function paperModel(exam: ExamDocument, course: CourseDocument, s: IStudentResult, group: PaperGroup, alias?: string): PaperModel {
  const key = exam.booklets.find((b) => b.code === s.bookletType)?.answerKey ?? [];
  const answers: PaperAnswer[] = s.questionResults
    .filter((r) => STATUSES.has(r.status))
    .map((r) => {
      const item = key.find((k) => k.question === r.question);
      return { question: r.question, answer: r.answer, accepted: [...(item?.accepted ?? [])], status: r.status as PaperAnswer['status'], earned: r.earned, points: item?.points ?? 0 };
    })
    .sort((a, b) => a.question - b.question);
  const count = (st: PaperAnswer['status']) => answers.filter((a) => a.status === st).length;
  const usedOptions = (exam.questions ?? []).filter((q) => q.format === 'COKTAN_SECMELI').reduce((m, q) => Math.max(m, q.options.length), 0);
  const highest = Math.max(0, ...exam.booklets.flatMap((b) => b.answerKey.flatMap((k) => k.accepted)).map((l) => ANSWER_OPTIONS.indexOf(l as never) + 1), ...answers.map((a) => ANSWER_OPTIONS.indexOf(a.answer as never) + 1));
  return {
    studentId: s._id.toString(),
    group,
    studentNumber: alias ? '' : s.studentNumber,
    fullName: alias ?? s.fullName,
    booklet: s.bookletType,
    bookletCount: exam.bookletCount,
    // Without the question texts the number of printed options is unknown: five, as on the reader form.
    optionCount: Math.max(usedOptions || ANSWER_OPTIONS.length, highest),
    exam: examLabel(exam),
    course: `${course.courseCode} ${course.courseName}`,
    score: s.finalScore,
    maxScore: exam.maxScore,
    rawScore: s.rawScore,
    bonus: s.bonus ?? 0,
    manual: s.manualScore !== null && s.manualScore !== undefined,
    correct: count('CORRECT'),
    wrong: count('WRONG'),
    blank: count('BLANK'),
    invalid: count('INVALID'),
    cancelled: count('CANCELLED'),
    answers,
    open: s.questionResults.filter((r) => r.status === 'SCORED').map((r) => ({ question: r.question, earned: r.earned, points: exam.openQuestions.find((q) => q.question === r.question)?.maxScore ?? 0 })),
    source: 'YENIDEN_OLUSTURULDU',
  };
}

export function representativePapers(exam: ExamDocument, course: CourseDocument, counts: RepresentativeCounts, anonymize = false) {
  const pick = selectRepresentatives(exam.studentResults, counts);
  const byId = new Map(exam.studentResults.map((s) => [s._id.toString(), s]));
  let n = 0;
  const build = (ids: string[], group: PaperGroup) => ids.map((id) => paperModel(exam, course, byId.get(id)!, group, anonymize ? `Öğrenci ${++n}` : undefined));
  return { papers: [...build(pick.yuksek, 'EN_IYI'), ...build(pick.orta, 'ORTA'), ...build(pick.dusuk, 'EN_ZAYIF')], median: pick.median };
}

export function papersFor(exam: ExamDocument, course: CourseDocument, q: { high?: number; middle?: number; low?: number; students?: string; anonymize?: string }) {
  const anonymize = q.anonymize === 'true';
  if (q.students) {
    const ids = q.students.split(',');
    const papers = ids.map((id, i) => {
      const s = exam.studentResults.find((x) => x._id.toString() === id);
      if (!s) throw AppError.notFound('Öğrenci bulunamadı.');
      if (!s.attended) throw AppError.badRequest(`${s.studentNumber}: sınava girmeyen öğrencinin kâğıdı oluşturulamaz.`);
      return paperModel(exam, course, s, 'SECILEN', anonymize ? `Öğrenci ${i + 1}` : undefined);
    });
    return { papers, median: null };
  }
  return representativePapers(exam, course, { high: q.high ?? 1, middle: q.middle ?? 1, low: q.low ?? 1 }, anonymize);
}

// ------------------------------------------------------------------ drawing primitives (one geometry for SVG and PDF)

export type Shape =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; stroke?: string; sw?: number; r?: number; f?: string }
  | { t: 'circle'; x: number; y: number; r: number; fill?: string; stroke?: string; sw?: number; data?: Record<string, string | number>; f?: string }
  | { t: 'line'; pts: number[]; stroke: string; sw: number }
  | { t: 'text'; x: number; y: number; s: string; size: number; fill?: string; bold?: boolean; anchor?: 'start' | 'middle' | 'end'; /** Template field the element belongs to (highlighted in the editor). */ f?: string };

export const SHEET = { width: 1240, height: 1754 };
const C = { ink: '#17191F', grey: '#6B7280', light: '#D1D5DB', soft: '#F3F4F6', gold: '#F5C400', green: '#15803D', greenSoft: '#DCFCE7', red: '#B91C1C', redSoft: '#FEE2E2' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const num = (v: number | null) => (v === null ? '—' : Number.isInteger(v) ? String(v) : v.toLocaleString('tr-TR', { maximumFractionDigits: 2 }));

/** ✓ / ✕ / – drawn as strokes, so no font has to contain the symbol. */
function symbol(x: number, y: number, status: PaperAnswer['status']): Shape[] {
  if (status === 'CORRECT') return [{ t: 'line', pts: [x - 8, y, x - 2, y + 7, x + 9, y - 8], stroke: C.green, sw: 4 }];
  if (status === 'WRONG' || status === 'INVALID') {
    return [
      { t: 'line', pts: [x - 7, y - 7, x + 7, y + 7], stroke: C.red, sw: 4 },
      { t: 'line', pts: [x + 7, y - 7, x - 7, y + 7], stroke: C.red, sw: 4 },
    ];
  }
  return [{ t: 'line', pts: [x - 8, y, x + 8, y], stroke: C.grey, sw: 3 }];
}

function scoreBox(m: PaperModel, x: number, y: number): Shape[] {
  const score = num(m.score);
  return [
    { t: 'rect', x, y, w: 250, h: 110, fill: '#FFFFFF', stroke: C.red, sw: 5, r: 14 },
    { t: 'text', x: x + 125, y: y + 66, s: score, size: 60, bold: true, fill: C.red, anchor: 'middle' },
    { t: 'text', x: x + 125, y: y + 97, s: `/ ${num(m.maxScore)} puan`, size: 20, fill: C.ink, anchor: 'middle' },
  ];
}

/** Position of an answer bubble on the redrawn sheet. Short exams use one wide column with larger bubbles. */
function sheetGeometry(m: PaperModel) {
  const n = Math.max(1, ...m.answers.map((a) => a.question));
  const cols = n <= 20 ? 1 : n <= 50 ? 2 : n <= 75 ? 3 : 4;
  const perColumn = cols === 1 ? Math.max(10, n) : Math.max(25, Math.ceil(n / cols));
  const top = 470;
  const dy = Math.min(cols === 1 ? 58 : 44, (SHEET.height - top - 190) / perColumn);
  const r = Math.min(cols === 1 ? 19 : 14, dy * 0.36);
  const colW = (SHEET.width - 120) / cols;
  const step = Math.min(cols === 1 ? 50 : 34, (colW - 118) / 5);
  const first = 48 + r;
  /** Row up to the mark and the points; kept next to the bubbles on wide columns. */
  const rowW = Math.min(colW - 14, first + 4 * step + r + 90);
  const at = (q: number) => ({ col: Math.floor((q - 1) / perColumn), row: (q - 1) % perColumn });
  return { n, r, dy, top, colW, rowW, scale: r / 14, xOf: (q: number, i: number) => 60 + at(q).col * colW + first + i * step, yOf: (q: number) => top + at(q).row * dy, startOf: (q: number) => 60 + at(q).col * colW, perColumn };
}

/** Sheet redrawn from the optical reader record. */
export function paperShapes(m: PaperModel): Shape[] {
  const out: Shape[] = [];
  const text = (x: number, y: number, s: string, size = 18, o: Partial<Extract<Shape, { t: 'text' }>> = {}) => out.push({ t: 'text', x, y, s, size, ...o });
  out.push({ t: 'rect', x: 0, y: 0, w: SHEET.width, h: SHEET.height, fill: '#FFFFFF' });
  out.push({ t: 'rect', x: 24, y: 24, w: SHEET.width - 48, h: SHEET.height - 48, stroke: C.ink, sw: 2, r: 10 });
  out.push({ t: 'rect', x: 24, y: 24, w: SHEET.width - 48, h: 12, fill: C.gold });
  text(60, 82, 'SELÇUK ÜNİVERSİTESİ — OPTİK CEVAP KÂĞIDI', 22, { bold: true });
  text(60, 114, m.course.slice(0, 70), 20);
  text(60, 142, `${m.exam} · ${PAPER_GROUP_LABELS[m.group]}`, 18, { fill: C.grey });
  // Identity
  out.push({ t: 'rect', x: 60, y: 168, w: 800, h: 106, stroke: C.light, sw: 2, r: 8 });
  text(80, 202, 'Ad Soyad', 16, { fill: C.grey });
  text(230, 204, m.fullName.slice(0, 48), 24, { bold: true });
  text(80, 250, 'Öğrenci No', 16, { fill: C.grey });
  text(230, 252, m.studentNumber || '—', 24, { bold: true });
  text(560, 250, 'Kitapçık', 16, { fill: C.grey });
  const codes = m.bookletCount > 1 ? bookletCodes(Math.min(m.bookletCount, 8)) : [];
  if (codes.length && m.booklet && codes.includes(m.booklet)) {
    codes.forEach((c, i) => {
      const on = c === m.booklet;
      out.push({ t: 'circle', x: 664 + i * 34, y: 244, r: 14, fill: on ? C.ink : '#FFFFFF', stroke: C.ink, sw: 2 });
      text(664 + i * 34, 250, c, 16, { anchor: 'middle', fill: on ? '#FFFFFF' : C.ink });
    });
  } else text(650, 252, m.booklet ?? '—', 24, { bold: true });
  out.push(...scoreBox(m, SHEET.width - 310, 60));
  // Result summary
  const open = m.open.reduce((s, o) => s + o.earned, 0);
  const summary: [string, string][] = [
    ['Doğru', String(m.correct)],
    ['Yanlış', String(m.wrong + m.invalid)],
    ['Boş', String(m.blank)],
    ...(m.cancelled ? ([['İptal', String(m.cancelled)]] as [string, string][]) : []),
    ...(m.open.length ? ([['Açık uçlu', num(round2(open))]] as [string, string][]) : []),
    ...(m.bonus ? ([['Bonus', num(m.bonus)]] as [string, string][]) : []),
  ];
  let sx = 60;
  for (const [k, v] of summary) {
    const color = k === 'Doğru' ? C.green : k === 'Yanlış' ? C.red : C.ink;
    out.push({ t: 'rect', x: sx, y: 292, w: 150, h: 46, fill: C.soft, r: 8 });
    text(sx + 14, 321, k, 17, { fill: C.grey });
    text(sx + 136, 323, v, 22, { bold: true, fill: color, anchor: 'end' });
    sx += 162;
  }
  if (m.manual) text(60, 366, 'Puan, öğretim elemanı tarafından elle düzenlenmiştir.', 16, { fill: C.grey });

  // Answers
  const g = sheetGeometry(m);
  if (m.answers.length) {
    const letters = ANSWER_OPTIONS.slice(0, m.optionCount) as unknown as string[];
    for (let c = 0; c * g.perColumn < g.n; c++) {
      const q = c * g.perColumn + 1;
      letters.forEach((l, i) => text(g.xOf(q, i), g.top - 32, l, 16 * Math.min(g.scale, 1.25), { anchor: 'middle', bold: true }));
    }
    for (const a of m.answers) {
      const y = g.yOf(a.question);
      const x0 = g.startOf(a.question);
      const tint = a.status === 'CORRECT' ? C.greenSoft : a.status === 'WRONG' || a.status === 'INVALID' ? C.redSoft : null;
      if (tint) out.push({ t: 'rect', x: x0, y: y - g.dy / 2 + 2, w: g.rowW, h: g.dy - 4, fill: tint, r: 6 });
      text(x0 + 38, y + 6, String(a.question), 17 * Math.min(g.scale, 1.2), { anchor: 'end', bold: true });
      letters.forEach((l, i) => {
        const marked = a.answer === l;
        const isKey = a.accepted.includes(l);
        const good = marked && a.status === 'CORRECT';
        const bad = marked && a.status === 'WRONG';
        const ring = isKey && !marked && a.status !== 'CANCELLED';
        out.push({
          t: 'circle',
          x: g.xOf(a.question, i),
          y,
          r: g.r,
          fill: good ? C.green : bad ? C.red : marked ? C.ink : '#FFFFFF',
          stroke: good || ring ? C.green : bad ? C.red : C.grey,
          sw: ring ? 4 : 2,
          data: { q: a.question, l, s: good ? 'dogru' : bad ? 'yanlis' : ring ? 'anahtar' : marked ? 'isaretli' : 'bos' },
        });
      });
      const sym = x0 + g.rowW - 54;
      if (a.status === 'CANCELLED') text(sym + 26, y + 5, 'İPTAL', 13, { anchor: 'end', fill: C.grey, bold: true });
      else {
        out.push(...symbol(sym, y, a.status));
        text(sym + 36, y + 5, a.status === 'INVALID' ? 'çoklu' : num(a.earned), 13, { anchor: 'end', fill: C.grey });
      }
    }
  } else text(60, g.top, 'Bu sınavda çoktan seçmeli cevap kaydı yoktur.', 18, { fill: C.grey });
  if (m.open.length) {
    const y = SHEET.height - 176;
    text(60, y, `Açık uçlu sorular: ${m.open.map((o) => `${o.question}. soru ${num(o.earned)}/${num(o.points)}`).join('  ·  ')}`.slice(0, 125), 16);
  }
  // Legend and source
  const ly = SHEET.height - 120;
  out.push({ t: 'line', pts: [60, ly - 30, SHEET.width - 60, ly - 30], stroke: C.light, sw: 2 });
  const legend: [string, string, string, number][] = [
    [C.green, C.green, 'Doğru işaretleme', 190],
    [C.red, C.red, 'Yanlış işaretleme', 195],
    ['#FFFFFF', C.green, 'İşaretlenmeyen doğru şık', 260],
    ['#FFFFFF', C.grey, 'Boş', 90],
  ];
  let lx = 72;
  for (const [fill, stroke, label, w] of legend) {
    out.push({ t: 'circle', x: lx, y: ly, r: 11, fill, stroke, sw: stroke === C.green && fill !== C.green ? 4 : 2 });
    text(lx + 20, ly + 6, label, 16);
    lx += w;
  }
  text(60, SHEET.height - 68, 'Yeniden oluşturulmuş optik görünüm: öğrencinin optik okuyucu kaydından çizilmiştir, taranmış özgün kâğıt değildir.', 15, { fill: C.grey });
  text(60, SHEET.height - 44, `Renkler, ${m.booklet ?? 'öğrencinin'} kitapçığının onaylı cevap anahtarına göredir.`, 15, { fill: C.grey });
  return out;
}

/** Marks drawn on the student's real scanned form. */
export function scanShapes(m: PaperModel, page: NonNullable<Awaited<ReturnType<typeof locatedPage>>>): Shape[] {
  const out: Shape[] = [];
  const l = page.layout;
  for (const a of m.answers) {
    if (a.question > l.answers.questions) continue;
    l.answers.options.forEach((letter, i) => {
      const p = page.map(formGeometry.answerCentre(l, a.question, i));
      const marked = a.answer === letter;
      const isKey = a.accepted.includes(letter);
      if (a.status === 'CANCELLED' || (!marked && !isKey)) return;
      const good = marked && a.status === 'CORRECT';
      const color = good || (isKey && !marked) ? C.green : C.red;
      out.push({ t: 'circle', x: p.x, y: p.y, r: l.bubbleRadius + 5, stroke: color, sw: marked ? 5 : 3, data: { q: a.question, l: letter, s: good ? 'dogru' : marked ? 'yanlis' : 'anahtar' } });
    });
    const s = page.map(formGeometry.answerCentre(l, a.question, l.answers.options.length));
    if (a.status !== 'CANCELLED') out.push(...symbol(s.x, s.y, a.status));
  }
  out.push(...scoreBox(m, l.width - 360, 92));
  out.push({ t: 'rect', x: 60, y: l.height - 150, w: l.width - 120, h: 62, fill: '#FFFFFF', stroke: C.light, sw: 2, r: 8 });
  out.push({ t: 'text', x: 80, y: l.height - 122, s: `${m.fullName}${m.studentNumber ? ` · ${m.studentNumber}` : ''} · Kitapçık ${m.booklet ?? '—'} · Doğru ${m.correct}, yanlış ${m.wrong + m.invalid}, boş ${m.blank}`.slice(0, 110), size: 19, bold: true });
  out.push({ t: 'text', x: 80, y: l.height - 98, s: 'Öğrencinin taranmış formu üzerine işaretlenmiştir (yeşil: doğru, kırmızı: yanlış).', size: 15, fill: C.grey });
  return out;
}

const FONT = 'DejaVu Sans, Arial, sans-serif';
export function shapesToSvg(shapes: Shape[], background?: Buffer): string {
  const body = shapes.map((s) => {
    const field = s.t !== 'line' && s.f ? ` data-f="${s.f}"` : '';
    if (s.t === 'rect') return `<rect${field} x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.r ?? 0}" fill="${s.fill ?? 'none'}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw ?? 1}"` : ''}/>`;
    if (s.t === 'circle') {
      const data = s.data ? Object.entries(s.data).map(([k, v]) => ` data-${k}="${v}"`).join('') : '';
      return `<circle${field} cx="${round2(s.x)}" cy="${round2(s.y)}" r="${round2(s.r)}" fill="${s.fill ?? 'none'}"${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.sw ?? 1}"` : ''}${data}/>`;
    }
    if (s.t === 'line') {
      const p = s.pts;
      let d = `M${round2(p[0])} ${round2(p[1])}`;
      for (let i = 2; i < p.length; i += 2) d += `L${round2(p[i])} ${round2(p[i + 1])}`;
      return `<path d="${d}" fill="none" stroke="${s.stroke}" stroke-width="${s.sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
    return `<text${field} x="${round2(s.x)}" y="${round2(s.y)}" font-family="${FONT}" font-size="${s.size}" fill="${s.fill ?? C.ink}"${s.bold ? ' font-weight="700"' : ''}${s.anchor && s.anchor !== 'start' ? ` text-anchor="${s.anchor}"` : ''}>${esc(s.s)}</text>`;
  });
  const bg = background ? `<image width="${SHEET.width}" height="${SHEET.height}" href="data:image/jpeg;base64,${background.toString('base64')}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET.width} ${SHEET.height}" width="${SHEET.width}" height="${SHEET.height}">${bg}${body.join('')}</svg>`;
}

type Pdf = InstanceType<typeof PDFDocument>;
const fontDir = path.join(path.dirname(require.resolve('dejavu-fonts-ttf/package.json')), 'ttf');
export const PDF_FONTS = { regular: path.join(fontDir, 'DejaVuSans.ttf'), bold: path.join(fontDir, 'DejaVuSans-Bold.ttf') };

/** Draws one sheet into the given box of the current PDF page (vector graphics, selectable text). */
export function shapesToPdf(doc: Pdf, shapes: Shape[], box: { x: number; y: number; w: number }, background?: Buffer) {
  const k = box.w / SHEET.width;
  doc.save();
  doc.translate(box.x, box.y).scale(k);
  if (background) doc.image(background, 0, 0, { width: SHEET.width, height: SHEET.height });
  const paint = (fill?: string, stroke?: string, sw = 1) => {
    if (stroke) doc.lineWidth(sw).strokeColor(stroke);
    if (fill && stroke) doc.fillColor(fill).fillAndStroke(fill, stroke);
    else if (fill) doc.fill(fill);
    else if (stroke) doc.stroke(stroke);
  };
  for (const s of shapes) {
    if (s.t === 'rect') {
      if (s.r) doc.roundedRect(s.x, s.y, s.w, s.h, s.r);
      else doc.rect(s.x, s.y, s.w, s.h);
      paint(s.fill, s.stroke, s.sw);
    } else if (s.t === 'circle') {
      doc.circle(s.x, s.y, s.r);
      paint(s.fill, s.stroke, s.sw);
    } else if (s.t === 'line') {
      doc.moveTo(s.pts[0], s.pts[1]);
      for (let i = 2; i < s.pts.length; i += 2) doc.lineTo(s.pts[i], s.pts[i + 1]);
      doc.lineWidth(s.sw).lineCap('round').lineJoin('round').stroke(s.stroke);
    } else {
      doc.font(s.bold ? PDF_FONTS.bold : PDF_FONTS.regular).fontSize(s.size);
      const w = doc.widthOfString(s.s);
      const x = s.anchor === 'middle' ? s.x - w / 2 : s.anchor === 'end' ? s.x - w : s.x;
      // pdfkit positions the top of the line, SVG the baseline; DejaVu's ascent is 0.928 em.
      doc.fillColor(s.fill ?? C.ink).text(s.s, x, s.y - s.size * 0.928, { lineBreak: false });
    }
  }
  doc.restore();
}

// ------------------------------------------------------------------ real scans

/** The student's scanned form when the exam was read from images and the scan matches the graded record. */
async function scanFor(exam: ExamDocument, studentId: string) {
  if (exam.opticalSource !== 'AI_SCAN') return null;
  const s = exam.studentResults.find((x) => x._id.toString() === studentId);
  const record = s?.opticalRecordId ? exam.opticalRecords.find((r) => r._id.equals(s.opticalRecordId!)) : undefined;
  if (!record) return null;
  const scans = await OmrScan.find({ exam: exam._id, imported: true, studentNumber: record.studentNumber }).sort({ createdAt: -1 }).lean();
  const same = (a: string[], b: string[]) => {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) if ((a[i] ?? '') !== (b[i] ?? '')) return false;
    return true;
  };
  const scan = scans.find((x) => same(x.answers, record.answers));
  if (!scan) return null;
  const data = await readStoredFile('omr', scan.storedName);
  // The layout the scan was read with (template form); older scans used the built-in SDS form.
  return data ? locatedPage(data, (scan.layout as IOmrLayout | null) ?? undefined) : null;
}

export async function drawPaper(exam: ExamDocument, m: PaperModel): Promise<{ shapes: Shape[]; background?: Buffer; source: PaperModel['source'] }> {
  // An anonymous paper never shows the handwriting or the number on the scan.
  const page = m.studentNumber ? await scanFor(exam, m.studentId) : null;
  if (page) return { shapes: scanShapes({ ...m, source: 'TARAMA' }, page), background: page.page, source: 'TARAMA' };
  return { shapes: paperShapes(m), source: 'YENIDEN_OLUSTURULDU' };
}

export async function paperSvg(exam: ExamDocument, m: PaperModel) {
  const d = await drawPaper(exam, m);
  return shapesToSvg(d.shapes, d.background);
}
/** PNG for Word documents (reconstructed view; report models hold data, not scans). */
export const paperPng = (m: PaperModel, width = 1000) => sharp(Buffer.from(shapesToSvg(paperShapes(m)))).resize({ width }).png().toBuffer();

/** A4 PDF, one sheet per page. */
export async function papersPdf(exam: ExamDocument, papers: PaperModel[], info: { title: string }): Promise<Buffer> {
  if (!papers.length) throw AppError.badRequest('Yazdırılacak sınav kâğıdı yok: puanlanmış öğrenci bulunmuyor veya seçilen sayı 0.');
  const doc = new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false, info: { Title: info.title, Author: 'Selçuk Üniversitesi SDS' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  for (const m of papers) {
    const d = await drawPaper(exam, m);
    doc.addPage();
    shapesToPdf(doc, d.shapes, { x: 0, y: 0, w: doc.page.width }, d.background);
  }
  doc.end();
  return done;
}

/** Canonical (booklet A) question and option behind a booklet question — used by reports and tests. */
export function canonicalOf(exam: ExamDocument, booklet: string, question: number) {
  const positions = positionsFor(exam, booklet);
  const k = positions ? positions.indexOf(question) + 1 : 0;
  return k ? { question: k, optionOrder: optionOrderFor(exam, booklet, k) } : null;
}
