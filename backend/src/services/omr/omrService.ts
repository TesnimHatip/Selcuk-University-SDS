import crypto from 'crypto';
import path from 'path';
import sharp from 'sharp';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument } from '../../models/Exam';
import type { IOmrLayout } from '../../models/Governance';
import { OmrScan, type MarkFlag, type OmrScanDocument } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import type { ProcessedUpload } from '../../middleware/upload';
import { AppError } from '../../utils/AppError';
import { ANSWER_OPTIONS } from '../../utils/constants';
import { audit, displayName } from '../auditService';
import { examLabel, importScannedRecords } from '../exams/examService';
import { pdfPageScans } from '../files/pdfImages';
import { DEFAULT_OMR_LAYOUT } from './omrLayout';
import { scanFormFor } from '../opticalTemplateService';
import { readStoredFile, removeFile, saveFile } from '../storage';

/**
 * "AI ile Optik Tara": reads photographed/scanned optical forms (JPG, JPEG,
 * PNG; PDF when it contains scanned JPEG pages). This is deterministic image
 * processing (optical mark recognition), NOT a language model: the page is
 * aligned with the four corner marks of the SDS optical form, then every
 * bubble's darkness is measured. Values close to the threshold are reported
 * as "Belirsiz" for the instructor ("Optik Okuma Kontrolü"). Reviewed results
 * enter the same matching/grading pipeline as the optical TXT file.
 */

export { DEFAULT_OMR_LAYOUT } from './omrLayout';
const MARK = 40; // registration mark size (px)
const MARK_CENTRES = (l: IOmrLayout) => ({
  tl: { x: 60, y: 60 },
  tr: { x: l.width - 60, y: 60 },
  bl: { x: 60, y: l.height - 60 },
  br: { x: l.width - 60, y: l.height - 60 },
});
/** Asymmetric orientation bar (top centre) used to detect upside-down or sideways images. */
const ORIENTATION_BAR = (l: IOmrLayout) => ({ x: l.width / 2, y: 60 });

// ------------------------------------------------------------------ geometry

const answerCentre = (l: IOmrLayout, q: number, opt: number) => {
  const col = Math.floor((q - 1) / l.answers.perColumn);
  const row = (q - 1) % l.answers.perColumn;
  return { x: l.answers.x + col * l.answers.columnDx + opt * l.answers.dx, y: l.answers.y + row * l.answers.dy };
};
const digitCentre = (l: IOmrLayout, col: number, digit: number) => ({ x: l.studentNumber.x + col * l.studentNumber.dx, y: l.studentNumber.y + digit * l.studentNumber.dy });
const bookletCentre = (l: IOmrLayout, i: number) => ({ x: l.booklet!.x + i * l.booklet!.dx, y: l.booklet!.y });
const examCodeCentre = (l: IOmrLayout, col: number, digit: number) => ({ x: l.examCode!.x + col * l.examCode!.dx, y: l.examCode!.y + digit * l.examCode!.dy });

// ------------------------------------------------------------------ rendering (printable form, test fixtures)

export function formSvg(l: IOmrLayout, fill?: { studentNumber?: string; booklet?: string; examCode?: string; answers?: string[]; questions?: number; title?: string }) {
  const r = l.bubbleRadius;
  const parts: string[] = [`<rect width="${l.width}" height="${l.height}" fill="#fff"/>`];
  for (const m of Object.values(MARK_CENTRES(l))) parts.push(`<rect x="${m.x - MARK / 2}" y="${m.y - MARK / 2}" width="${MARK}" height="${MARK}" fill="#000"/>`);
  const bar = ORIENTATION_BAR(l);
  parts.push(`<rect x="${bar.x - 60}" y="${bar.y - 14}" width="120" height="28" fill="#000"/>`);
  const text = (x: number, y: number, s: string, size = 18) => `<text x="${x}" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="${size}" fill="#000">${s}</text>`;
  const bubble = (c: { x: number; y: number }, filled: boolean) =>
    `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${filled ? '#111' : 'none'}" stroke="#000" stroke-width="2"/>`;
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (l.title) {
    // Template form: institution and department on top, then the exam (when printed for one).
    parts.push(text(130, 140, esc(l.title.toLocaleUpperCase('tr-TR')), 26));
    if (l.subtitle) parts.push(text(130, 172, esc(l.subtitle), 19));
    if (fill?.title) parts.push(text(130, 200, esc(fill.title), 17));
    parts.push(text(130, 228, 'Yalnızca koyu kurşun kalem kullanın; daireyi tamamen doldurun. Köşe işaretlerinin üzerine yazmayın.', 15));
  } else {
    parts.push(text(240, 170, esc(fill?.title ?? 'SDS Optik Cevap Formu – Selçuk Üniversitesi'), 26));
    parts.push(text(240, 205, 'Yalnızca koyu kurşun kalem kullanın; daireyi tamamen doldurun. Köşe işaretlerinin üzerine yazmayın.', 15));
  }
  if (l.nameBox) {
    const b = l.nameBox;
    parts.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="none" stroke="#000" stroke-width="2"/>`);
    parts.push(text(b.x + 14, b.y + 30, 'ADI SOYADI', 16));
    for (const yy of [b.y + 75, b.y + 115]) parts.push(`<line x1="${b.x + 14}" y1="${yy}" x2="${b.x + b.w - 14}" y2="${yy}" stroke="#000" stroke-width="1"/>`);
    parts.push(text(b.x + 14, b.y + 160, 'İMZA', 16));
    parts.push(`<line x1="${b.x + 14}" y1="${b.y + b.h - 30}" x2="${b.x + b.w - 14}" y2="${b.y + b.h - 30}" stroke="#000" stroke-width="1"/>`);
  }
  if (l.examCode) {
    parts.push(text(l.examCode.x - 20, l.examCode.y - 28, 'SINAV KODU', 16));
    for (let c = 0; c < l.examCode.digits; c++) {
      for (let d = 0; d < 10; d++) {
        if (c === 0) parts.push(text(l.examCode.x - 42, examCodeCentre(l, 0, d).y + 6, String(d), 14));
        parts.push(bubble(examCodeCentre(l, c, d), fill?.examCode?.[c] === String(d)));
      }
    }
  }
  parts.push(text(l.studentNumber.x - 20, l.studentNumber.y - 50, 'ÖĞRENCİ NUMARASI'));
  for (let c = 0; c < l.studentNumber.digits; c++) {
    for (let d = 0; d < 10; d++) {
      if (c === 0) parts.push(text(l.studentNumber.x - 45, digitCentre(l, 0, d).y + 6, String(d), 16));
      parts.push(bubble(digitCentre(l, c, d), fill?.studentNumber?.[c] === String(d)));
    }
  }
  if (l.booklet) {
    parts.push(text(l.booklet.x - 20, l.booklet.y - 50, 'KİTAPÇIK'));
    l.booklet.codes.forEach((code, i) => {
      parts.push(text(bookletCentre(l, i).x - 6, l.booklet!.y - 22, code, 16));
      parts.push(bubble(bookletCentre(l, i), fill?.booklet === code));
    });
  }
  const count = Math.min(fill?.questions ?? l.answers.questions, l.answers.questions);
  parts.push(text(l.answers.x - 20, l.answers.y - 60, 'CEVAPLAR'));
  for (let q = 1; q <= count; q++) {
    const first = answerCentre(l, q, 0);
    parts.push(text(first.x - 60, first.y + 6, String(q).padStart(3, ' '), 16));
    l.answers.options.forEach((opt, i) => {
      if ((q - 1) % l.answers.perColumn === 0) parts.push(text(answerCentre(l, q, i).x - 6, first.y - 22, opt, 14));
      parts.push(bubble(answerCentre(l, q, i), !!fill?.answers?.[q - 1]?.includes(opt)));
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}">${parts.join('')}</svg>`;
}

/** Print-ready A4 PDF of a form (the 150 dpi page fills the A4 sheet exactly). */
export async function formPdf(l: IOmrLayout, fill?: Parameters<typeof formSvg>[1]): Promise<Buffer> {
  const png = await renderForm(l, fill);
  const PDFDocument = (await import('pdfkit')).default;
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: l.title ? `${l.title} – optik cevap formu` : 'SDS optik cevap formu', Author: 'Selçuk Üniversitesi SDS' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.image(png, 0, 0, { width: doc.page.width, height: doc.page.height });
    doc.end();
  });
}

export async function renderForm(l: IOmrLayout, fill?: Parameters<typeof formSvg>[1], format: 'png' | 'jpeg' = 'png') {
  const img = sharp(Buffer.from(formSvg(l, fill)));
  return format === 'png' ? img.png().toBuffer() : img.jpeg({ quality: 85 }).toBuffer();
}

// ------------------------------------------------------------------ input decoding

const isPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const isJpeg = (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPdf = (b: Buffer) => b.subarray(0, 4).toString('latin1') === '%PDF';

/** Scanned PDFs usually embed every page as a JPEG (DCTDecode) image; those are extracted as pages. */
export function jpegPagesOfPdf(buffer: Buffer): Buffer[] {
  const out: Buffer[] = [];
  const latin = buffer.toString('latin1');
  const re = /<<((?:(?!>>\s*stream)[\s\S]){0,2000}?)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latin))) {
    const dict = m[1];
    if (!/\/Subtype\s*\/Image/.test(dict) || !/\/DCTDecode/.test(dict)) continue;
    const start = m.index + m[0].length;
    const lenMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
    let end = lenMatch ? start + Number(lenMatch[1]) : latin.indexOf('endstream', start);
    if (end <= start || end > buffer.length) end = latin.indexOf('endstream', start);
    const jpg = buffer.subarray(start, end);
    if (isJpeg(jpg) && jpg.length > 10_000) out.push(Buffer.from(jpg));
  }
  return out;
}

/**
 * Pages of an upload. PDF pages are taken from their embedded raster image,
 * decoded by pdfjs whatever the compression (JPEG/DCT, PNG/Flate…); the
 * raw-JPEG reader is kept as a fallback. Vector-only PDFs have no page image
 * and are refused with a clear message.
 */
async function pagesOf(upload: ProcessedUpload): Promise<{ buffer: Buffer; ext: string }[]> {
  const b = upload.buffer;
  const ext = path.extname(upload.originalName).toLowerCase();
  if ((ext === '.jpg' || ext === '.jpeg') && isJpeg(b)) return [{ buffer: b, ext: '.jpg' }];
  if (ext === '.png' && isPng(b)) return [{ buffer: b, ext: '.png' }];
  if (ext === '.pdf' && isPdf(b)) {
    let scans: { buffer: Buffer; ext: string }[] = [];
    try {
      scans = (await pdfPageScans(b)).map((p) => ({ buffer: p.png, ext: '.png' }));
    } catch {
      scans = [];
    }
    if (!scans.length) scans = jpegPagesOfPdf(b).map((p) => ({ buffer: p, ext: '.jpg' }));
    if (!scans.length) {
      throw AppError.badRequest('PDF içinde taranmış sayfa görüntüsü bulunamadı (yalnızca vektörel çizim veya metin içeriyor). Formları tarayıp JPG/PNG ya da görüntü içeren PDF olarak yükleyin.');
    }
    return scans;
  }
  throw AppError.badRequest('Optik form görüntüsü JPG, JPEG, PNG veya taranmış PDF olmalıdır (dosya içeriği uzantısıyla uyuşmuyor).');
}

// ------------------------------------------------------------------ reading

interface Gray {
  data: Buffer;
  width: number;
  height: number;
  /** Ink (registration mark) brightness, measured after alignment. */
  black?: number;
}

async function normalise(buffer: Buffer, l: IOmrLayout, turn: 0 | 90 | 180 | 270): Promise<Gray> {
  try {
    let img = sharp(buffer, { limitInputPixels: 60_000_000 }).rotate(); // honour EXIF orientation of phone photos
    if (turn) img = sharp(await img.toBuffer()).rotate(turn);
    const { data, info } = await img
      .flatten({ background: '#ffffff' })
      .grayscale()
      .resize(l.width, l.height, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    throw AppError.badRequest('Görüntü okunamadı (bozuk veya desteklenmeyen dosya).');
  }
}

const px = (g: Gray, x: number, y: number) => {
  const xi = Math.max(0, Math.min(g.width - 1, Math.round(x)));
  const yi = Math.max(0, Math.min(g.height - 1, Math.round(y)));
  return g.data[yi * g.width + xi];
};

interface Blob {
  x: number;
  y: number;
  area: number;
  w: number;
  h: number;
}

/** Dark connected components inside a rectangle, with a threshold computed from that rectangle (uneven light). */
function blobsIn(g: Gray, x0: number, y0: number, x1: number, y1: number): Blob[] {
  const W = x1 - x0;
  const H = y1 - y0;
  const sample: number[] = [];
  for (let y = y0; y < y1; y += 3) for (let x = x0; x < x1; x += 3) sample.push(g.data[y * g.width + x]);
  sample.sort((a, b) => a - b);
  // The mark covers only ~1–2 % of the window, so the ink level is taken from a very low percentile.
  const ink = sample[Math.floor(sample.length * 0.003)];
  const p90 = sample[Math.floor(sample.length * 0.9)];
  if (p90 - ink < 50) return [];
  const thr = (ink + p90) / 2;
  const seen = new Uint8Array(W * H);
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (seen[i] || g.data[(y + y0) * g.width + x + x0] >= thr) continue;
      let area = 0;
      let sx = 0;
      let sy = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      seen[i] = 1;
      stack.push(i);
      while (stack.length) {
        const j = stack.pop()!;
        const cx = j % W;
        const cy = (j - cx) / W;
        area++;
        sx += cx;
        sy += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const k = ny * W + nx;
          if (!seen[k] && g.data[(ny + y0) * g.width + nx + x0] < thr) {
            seen[k] = 1;
            stack.push(k);
          }
        }
      }
      blobs.push({ x: sx / area + x0, y: sy / area + y0, area, w: maxX - minX + 1, h: maxY - minY + 1 });
    }
  }
  return blobs;
}

/**
 * Registration mark of one corner: a solid square. Searched in a wide corner
 * region (photos with margins); filled bubbles (smaller, round), text and
 * merged blobs are rejected by size, fill ratio and aspect ratio.
 */
function findMark(g: Gray, corner: 'tl' | 'tr' | 'bl' | 'br') {
  const ww = Math.round(g.width * 0.26);
  const wh = Math.round(g.height * 0.2);
  const x0 = corner.endsWith('l') ? 0 : g.width - ww;
  const y0 = corner.startsWith('t') ? 0 : g.height - wh;
  const cornerX = corner.endsWith('l') ? 0 : g.width;
  const cornerY = corner.startsWith('t') ? 0 : g.height;
  const candidates = blobsIn(g, x0, y0, x0 + ww, y0 + wh).filter(
    (b) => b.area >= MARK * MARK * 0.42 && b.area <= MARK * MARK * 2.2 && b.area / (b.w * b.h) >= 0.6 && b.w / b.h >= 0.6 && b.w / b.h <= 1.65,
  );
  candidates.sort((a, b) => Math.hypot(a.x - cornerX, a.y - cornerY) - Math.hypot(b.x - cornerX, b.y - cornerY));
  return candidates[0] ?? null;
}

/** Perspective transform from four point pairs (DLT with h33 = 1). */
function homography(src: { x: number; y: number }[], dst: { x: number; y: number }[]) {
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  // Gaussian elimination with partial pivoting.
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = b.map((v, i) => v / A[i][i]);
  return (p: { x: number; y: number }) => {
    const w = h[6] * p.x + h[7] * p.y + 1;
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  };
}

type Mapper = (p: { x: number; y: number }) => { x: number; y: number };

/** Aligns the page with the four corner marks; null when the form cannot be located reliably. */
function aligner(g: Gray, l: IOmrLayout): { map: Mapper; skew: number } | null {
  const ref = MARK_CENTRES(l);
  const found = { tl: findMark(g, 'tl'), tr: findMark(g, 'tr'), bl: findMark(g, 'bl'), br: findMark(g, 'br') };
  if (!found.tl || !found.tr || !found.bl || !found.br) return null;
  const keys = ['tl', 'tr', 'bl', 'br'] as const;
  const map = homography(keys.map((k) => ref[k]), keys.map((k) => found[k]!));
  if (!map) return null;
  // Sanity: the four marks must form a plausible page (no wild perspective, consistent mark sizes).
  const top = Math.hypot(found.tr.x - found.tl.x, found.tr.y - found.tl.y);
  const bottom = Math.hypot(found.br.x - found.bl.x, found.br.y - found.bl.y);
  const left = Math.hypot(found.bl.x - found.tl.x, found.bl.y - found.tl.y);
  const right = Math.hypot(found.br.x - found.tr.x, found.br.y - found.tr.y);
  if (Math.min(top, bottom) / Math.max(top, bottom) < 0.85 || Math.min(left, right) / Math.max(left, right) < 0.85) return null;
  const areas = keys.map((k) => found[k]!.area);
  if (Math.min(...areas) / Math.max(...areas) < 0.5) return null;
  const skew = Math.abs(Math.atan2(found.tr.y - found.tl.y, found.tr.x - found.tl.x)) * (180 / Math.PI);
  return { map, skew };
}

/** Mean brightness of a disc. */
function discMean(g: Gray, c: { x: number; y: number }, r: number) {
  let sum = 0;
  let n = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      sum += px(g, c.x + dx, c.y + dy);
      n++;
    }
  }
  return n ? sum / n : 255;
}

/** Paper brightness just outside a bubble (local reference, robust to uneven light). */
function ringMean(g: Gray, c: { x: number; y: number }, r: number, scale: number) {
  const r0 = r * 1.4 * scale;
  const r1 = r * 1.6 * scale;
  const values: number[] = [];
  for (let dy = -r1; dy <= r1; dy++) {
    for (let dx = -r1; dx <= r1; dx++) {
      const d2 = dx * dx + dy * dy;
      if (d2 < r0 * r0 || d2 > r1 * r1) continue;
      values.push(px(g, c.x + dx, c.y + dy));
    }
  }
  values.sort((a, b) => a - b);
  return values.length ? values[Math.floor(values.length * 0.75)] : 255;
}

export interface OmrReadResult {
  studentNumber: string | null;
  studentNumberStatus: 'OKUNDU' | 'BELIRSIZ';
  bookletType: string | null;
  bookletStatus: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  /** Exam code digits when the form has them ('?' for an unreadable digit). */
  examCode: string | null;
  examCodeStatus: 'OKUNDU' | 'BELIRSIZ' | 'YOK';
  answers: string[];
  flags: MarkFlag[];
  confidence: number;
  warnings: string[];
}

/**
 * The scanned page in the form's own orientation with a function that maps form coordinates to
 * image pixels. Used to draw the result on the real scan; null when the form cannot be located.
 */
export async function locatedPage(buffer: Buffer, l: IOmrLayout = DEFAULT_OMR_LAYOUT) {
  const meta = await sharp(buffer, { limitInputPixels: 60_000_000 }).rotate().metadata().catch(() => null);
  if (!meta?.width || !meta.height) return null;
  for (const t of (meta.width > meta.height ? [90, 270] : [0, 180]) as (0 | 90 | 180 | 270)[]) {
    const gray = await normalise(buffer, l, t);
    const a = aligner(gray, l);
    if (!a || !orientationOk(gray, a.map, l)) continue;
    let img = sharp(await sharp(buffer, { limitInputPixels: 60_000_000 }).rotate().toBuffer());
    if (t) img = sharp(await img.rotate(t).toBuffer());
    const page = await img.flatten({ background: '#ffffff' }).resize(l.width, l.height, { fit: 'fill' }).jpeg({ quality: 82 }).toBuffer();
    return { page, map: a.map, layout: l };
  }
  return null;
}
export const formGeometry = { answerCentre, digitCentre, bookletCentre };

/** The orientation bar (top centre) must be dark and its mirrored position light. */
function orientationOk(g: Gray, map: Mapper, l: IOmrLayout) {
  const bar = discMean(g, map(ORIENTATION_BAR(l)), 9);
  const mirror = discMean(g, map({ x: l.width / 2, y: l.height - ORIENTATION_BAR(l).y }), 9);
  return mirror - bar > 60;
}

export async function readForm(buffer: Buffer, l: IOmrLayout, questionCount: number): Promise<OmrReadResult> {
  const meta = await sharp(buffer, { limitInputPixels: 60_000_000 }).rotate().metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw AppError.badRequest('Görüntü okunamadı (bozuk veya desteklenmeyen dosya).');
  // A portrait form photographed sideways is tried in both directions; otherwise upright, then upside down.
  const turns: (0 | 90 | 180 | 270)[] = meta.width > meta.height ? [90, 270] : [0, 180];
  const warnings: string[] = [];
  let g: Gray | null = null;
  let map: Mapper | null = null;
  let turned: number = 0;
  for (const t of turns) {
    const candidate = await normalise(buffer, l, t);
    const a = aligner(candidate, l);
    if (a && orientationOk(candidate, a.map, l)) {
      g = candidate;
      map = a.map;
      turned = t;
      if (a.skew > 3) warnings.push(`Form ${a.skew.toFixed(1)}° eğik; düzgün taranması önerilir.`);
      break;
    }
  }
  const n = Math.min(questionCount, l.answers.questions);
  if (!g || !map) {
    // Safety: never report values from an unlocated page as read. Everything goes to "Optik Okuma Kontrolü".
    warnings.push('Formun köşe işaretleri veya yönü güvenilir biçimde bulunamadı (kadraj dışı, kırpılmış, çok uzaktan çekilmiş veya farklı bir form). Değerler okunmadı; formu elle girin ya da yeniden tarayın.');
    return {
      studentNumber: null,
      studentNumberStatus: 'BELIRSIZ',
      bookletType: null,
      bookletStatus: l.booklet ? 'BELIRSIZ' : 'YOK',
      examCode: null,
      examCodeStatus: l.examCode ? 'BELIRSIZ' : 'YOK',
      answers: Array.from({ length: n }, () => ''),
      flags: Array.from({ length: n }, () => 'BELIRSIZ' as MarkFlag),
      confidence: 0,
      warnings,
    };
  }
  if (turned === 180) warnings.push('Form ters çevrilmiş olarak tarandı; otomatik döndürüldü.');
  if (turned === 90 || turned === 270) warnings.push('Form yan çevrilmiş olarak tarandı; otomatik döndürüldü.');

  // Ink reference: the registration marks.
  const ref = MARK_CENTRES(l);
  g.black = (['tl', 'tr', 'bl', 'br'] as const).reduce((s, k) => s + discMean(g!, map!(ref[k]), 6), 0) / 4;
  // Local scale (bubble radius in image pixels) from the mapped distance between two answer columns.
  const p0 = map(answerCentre(l, 1, 0));
  const p1 = map(answerCentre(l, 1, 1));
  const scale = Math.hypot(p1.x - p0.x, p1.y - p0.y) / l.answers.dx;
  const th = l.fillThreshold;
  const margin = l.uncertainMargin;
  let decided = 0;
  let total = 0;
  let lowContrast = false;
  const level = (c: { x: number; y: number }) => {
    const at = map!(c);
    const paper = ringMean(g!, at, l.bubbleRadius, scale);
    const inner = discMean(g!, at, l.bubbleRadius * 0.55 * scale);
    total++;
    if (paper - g!.black! < 60) {
      lowContrast = true;
      return th; // exactly on the threshold -> uncertain
    }
    const d = Math.max(0, Math.min(1, (paper - inner) / (paper - g!.black!)));
    if (Math.abs(d - th) >= margin) decided++;
    return d;
  };

  // student number
  let sn = '';
  let snUncertain = false;
  for (let c = 0; c < l.studentNumber.digits; c++) {
    const ds = Array.from({ length: 10 }, (_, d) => level(digitCentre(l, c, d)));
    const marked = ds.map((d, i) => ({ d, i })).filter((x) => x.d >= th);
    if (ds.some((d) => Math.abs(d - th) < margin)) snUncertain = true;
    if (marked.length === 1) sn += String(marked[0].i);
    else if (marked.length > 1) {
      sn += '?';
      snUncertain = true;
    } else sn += ' ';
  }
  const snTrim = sn.trim();
  if (/\s/.test(snTrim)) snUncertain = true; // a gap inside the number
  const studentNumber = snTrim.replace(/\s/g, '?') || null;
  if (!studentNumber) snUncertain = true;

  // booklet
  let bookletType: string | null = null;
  let bookletStatus: OmrReadResult['bookletStatus'] = 'YOK';
  if (l.booklet) {
    const ds = l.booklet.codes.map((_, i) => level(bookletCentre(l, i)));
    const marked = ds.map((d, i) => ({ d, i })).filter((x) => x.d >= th);
    const unsure = ds.some((d) => Math.abs(d - th) < margin);
    if (marked.length === 1 && !unsure) {
      bookletType = l.booklet.codes[marked[0].i];
      bookletStatus = 'OKUNDU';
    } else if (marked.length === 0 && !unsure) {
      bookletStatus = 'YOK';
    } else {
      bookletType = marked.length === 1 ? l.booklet.codes[marked[0].i] : null;
      bookletStatus = 'BELIRSIZ';
    }
  }

  // exam code (digits, read like the student number; empty when the student left it blank)
  let examCode: string | null = null;
  let examCodeStatus: OmrReadResult['examCodeStatus'] = 'YOK';
  if (l.examCode) {
    let code = '';
    let unsure = false;
    for (let c = 0; c < l.examCode.digits; c++) {
      const ds = Array.from({ length: 10 }, (_, d) => level(examCodeCentre(l, c, d)));
      const marked = ds.map((d, i) => ({ d, i })).filter((x) => x.d >= th);
      if (ds.some((d) => Math.abs(d - th) < margin)) unsure = true;
      if (marked.length === 1) code += String(marked[0].i);
      else if (marked.length > 1) {
        code += '?';
        unsure = true;
      } else code += ' ';
    }
    const trimmed = code.trim();
    if (/\s/.test(trimmed)) unsure = true;
    examCode = trimmed.replace(/\s/g, '?') || null;
    examCodeStatus = unsure ? 'BELIRSIZ' : examCode ? 'OKUNDU' : 'YOK';
  }

  // answers
  const answers: string[] = [];
  const flags: MarkFlag[] = [];
  for (let q = 1; q <= n; q++) {
    const ds = l.answers.options.map((_, i) => level(answerCentre(l, q, i)));
    const marked = ds.map((d, i) => ({ d, i })).filter((x) => x.d >= th);
    const unsure = ds.some((d) => Math.abs(d - th) < margin);
    if (unsure) {
      flags.push('BELIRSIZ');
      answers.push(marked.length === 1 ? l.answers.options[marked[0].i] : marked.length > 1 ? '*' : '');
    } else if (marked.length === 0) {
      flags.push('BOS');
      answers.push('');
    } else if (marked.length === 1) {
      flags.push('OK');
      answers.push(l.answers.options[marked[0].i]);
    } else {
      flags.push('COKLU');
      answers.push('*');
    }
  }
  if (lowContrast) warnings.push('Görüntü kontrastı çok düşük; ilgili işaretler belirsiz olarak işaretlendi.');
  return {
    studentNumber,
    studentNumberStatus: snUncertain ? 'BELIRSIZ' : 'OKUNDU',
    bookletType,
    bookletStatus,
    examCode,
    examCodeStatus,
    answers,
    flags,
    confidence: total ? Math.round((decided / total) * 1000) / 1000 : 0,
    warnings,
  };
}

// ------------------------------------------------------------------ exam workflow


export async function uploadScans(exam: ExamDocument, user: UserDocument, uploads: ProcessedUpload[]) {
  if (exam.evaluationType === 'OPEN_ENDED') throw AppError.badRequest('Açık uçlu sınavda optik form okunmaz.');
  const existing = await OmrScan.countDocuments({ exam: exam._id });
  const pages = (await Promise.all(uploads.map(async (u) => (await pagesOf(u)).map((p, i, all) => ({ ...p, name: all.length > 1 ? `${u.originalName} (sayfa ${i + 1})` : u.originalName }))))).flat();
  if (existing + pages.length > 2000) throw AppError.badRequest('Bir sınav için en fazla 2000 form görüntüsü okunabilir.');
  // The form of the exam's optical template (or the faculty default); built-in SDS form otherwise.
  const form = await scanFormFor(exam);
  const l = form.layout;
  const created: OmrScanDocument[] = [];
  const warnings: string[] = [];
  for (const p of pages) {
    // Without an answer key yet, the whole form is read; trailing blanks are trimmed on import (as for the TXT file).
    const read = await readForm(p.buffer, l, exam.questionCount || l.answers.questions);
    const storedName = `${exam._id.toString()}-${crypto.randomBytes(8).toString('hex')}${p.ext}`;
    await saveFile('omr', storedName, p.buffer);
    warnings.push(...read.warnings.map((w) => `${p.name}: ${w}`));
    created.push(
      await OmrScan.create({
        exam: exam._id,
        fileName: p.name.slice(0, 200),
        storedName,
        sha256: crypto.createHash('sha256').update(p.buffer).digest('hex'),
        studentNumber: read.studentNumber,
        studentNumberStatus: read.studentNumberStatus,
        bookletType: read.bookletType,
        bookletStatus: read.bookletStatus,
        examCode: read.examCode,
        examCodeStatus: read.examCodeStatus,
        answers: read.answers,
        flags: read.flags,
        confidence: read.confidence,
        form: { template: form.template, name: form.name, version: form.version },
        layout: form.layout,
        corrections: [],
        createdBy: user._id,
      }),
    );
  }
  return { scans: created, warnings };
}

export const needsReview = (s: Pick<OmrScanDocument, 'studentNumberStatus' | 'bookletStatus' | 'flags' | 'reviewed'>) =>
  !s.reviewed && (s.studentNumberStatus === 'BELIRSIZ' || s.bookletStatus === 'BELIRSIZ' || s.flags.includes('BELIRSIZ'));

export async function listScans(exam: ExamDocument) {
  const scans = await OmrScan.find({ exam: exam._id }).sort({ createdAt: 1 }).lean();
  const counts = new Map<string, number>();
  for (const s of scans) if (s.studentNumber) counts.set(s.studentNumber, (counts.get(s.studentNumber) ?? 0) + 1);
  return scans.map((s) => ({ ...s, storedName: undefined, needsReview: needsReview(s), duplicateNumber: !!s.studentNumber && (counts.get(s.studentNumber) ?? 0) > 1 }));
}

async function scanOf(exam: ExamDocument, id: string) {
  const scan = await OmrScan.findOne({ _id: id, exam: exam._id });
  if (!scan) throw AppError.notFound('Form görüntüsü bulunamadı.');
  return scan;
}

export async function scanImage(exam: ExamDocument, id: string) {
  const scan = await scanOf(exam, id);
  const data = await readStoredFile('omr', scan.storedName);
  if (!data) throw AppError.notFound('Görüntü dosyası sunucuda bulunamadı.');
  return { data, mime: scan.storedName.endsWith('.png') ? 'image/png' : 'image/jpeg' };
}

/** Instructor corrections on "Optik Okuma Kontrolü"; marks the scan as reviewed. */
export async function reviewScan(
  exam: ExamDocument,
  user: UserDocument,
  id: string,
  body: { studentNumber?: string | null; bookletType?: string | null; answers?: { question: number; value: string }[] },
) {
  const scan = await scanOf(exam, id);
  if (scan.imported) throw AppError.conflict('Bu form sınava aktarılmış; düzeltme için formu yeniden okutun.');
  const now = new Date();
  const fix = (field: string, from: string, to: string) => scan.corrections.push({ field, from, to, by: user._id, at: now });
  if (body.studentNumber !== undefined && body.studentNumber !== scan.studentNumber) {
    if (body.studentNumber !== null && !/^\d{1,20}$/.test(body.studentNumber)) throw AppError.badRequest('Öğrenci numarası yalnızca rakamlardan oluşmalıdır.');
    fix('studentNumber', scan.studentNumber ?? '', body.studentNumber ?? '');
    scan.studentNumber = body.studentNumber;
  }
  scan.studentNumberStatus = 'OKUNDU';
  if (body.bookletType !== undefined && body.bookletType !== scan.bookletType) {
    if (body.bookletType !== null && !/^[A-Z]$/.test(body.bookletType)) throw AppError.badRequest('Geçersiz kitapçık.');
    fix('bookletType', scan.bookletType ?? '', body.bookletType ?? '');
    scan.bookletType = body.bookletType;
  }
  if (scan.bookletStatus === 'BELIRSIZ') scan.bookletStatus = scan.bookletType ? 'OKUNDU' : 'YOK';
  for (const a of body.answers ?? []) {
    if (a.question < 1 || a.question > scan.answers.length) throw AppError.badRequest(`Formda ${a.question}. soru yok.`);
    const v = a.value.toUpperCase();
    if (!['', '*', ...ANSWER_OPTIONS].includes(v)) throw AppError.badRequest('Cevap boş, A–E veya * (geçersiz) olmalıdır.');
    if (scan.answers[a.question - 1] !== v) fix(`soru ${a.question}`, scan.answers[a.question - 1], v);
    scan.answers[a.question - 1] = v;
    scan.flags[a.question - 1] = v === '' ? 'BOS' : v === '*' ? 'COKLU' : 'OK';
  }
  // Remaining uncertain marks were looked at and accepted as read.
  scan.flags = scan.flags.map((f, i) => (f === 'BELIRSIZ' ? (scan.answers[i] === '' ? 'BOS' : scan.answers[i] === '*' ? 'COKLU' : 'OK') : f));
  scan.reviewed = true;
  scan.reviewedBy = user._id;
  scan.reviewedAt = now;
  scan.markModified('answers');
  scan.markModified('flags');
  scan.markModified('corrections');
  await scan.save();
  return scan;
}

export async function deleteScan(exam: ExamDocument, id: string) {
  const scan = await scanOf(exam, id);
  if (scan.imported) throw AppError.conflict('Sınava aktarılmış form silinemez; yeniden okutma yapın.');
  await removeFile('omr', scan.storedName);
  await scan.deleteOne();
}

/** Sends the reviewed forms into the regular pipeline (matching → grading). */
export async function importScans(exam: ExamDocument, course: CourseDocument, user: UserDocument, replace: boolean) {
  const scans = await OmrScan.find({ exam: exam._id, imported: false }).sort({ createdAt: 1 });
  if (!scans.length) throw AppError.badRequest('Aktarılacak form görüntüsü yok.');
  const open = scans.filter((s) => needsReview(s));
  if (open.length) throw AppError.badRequest(`${open.length} formda belirsiz okuma var. "Optik Okuma Kontrolü" ekranında kontrol edip onaylayın.`);
  const noNumber = scans.filter((s) => !s.studentNumber || s.studentNumber.includes('?'));
  if (noNumber.length) throw AppError.badRequest(`${noNumber.length} formda öğrenci numarası eksik veya hatalı. Düzeltin ya da formu silin.`);
  const numbers = scans.map((s) => s.studentNumber!);
  const dup = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  const warnings = dup.length ? [`Aynı öğrenci numarası birden fazla formda var: ${[...new Set(dup)].join(', ')}. Eşleştirme adımında kontrol edin.`] : [];
  const records = scans.map((s, i) => {
    const answers = [...s.answers];
    while (answers.length && answers[answers.length - 1] === '') answers.pop();
    return { lineNumber: i + 1, studentNumber: s.studentNumber!, studentName: '', bookletType: s.bookletType ?? '', examTypeCode: '', answers };
  });
  const hash = crypto.createHash('sha256').update(scans.map((s) => s.sha256).join('|')).digest('hex');
  await importScannedRecords(exam, records, { originalName: `Optik form görüntüleri (${scans.length} form)`, size: 0, sha256: hash, warnings }, user, replace);
  await OmrScan.updateMany({ _id: { $in: scans.map((s) => s._id) } }, { $set: { imported: true } });
  const corrected = scans.filter((s) => s.corrections.length).length;
  await audit(user, {
    action: 'OMR_IMPORTED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examLabel(exam)}: ${scans.length} optik form görüntüsü sınava aktarıldı (${corrected} formda öğretim elemanı düzeltmesi, ${displayName(user)}).`,
  });
  return { imported: scans.length, warnings };
}
