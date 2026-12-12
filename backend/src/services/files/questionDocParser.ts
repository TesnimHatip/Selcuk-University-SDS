import JSZip from 'jszip';
import mammoth from 'mammoth';
import sharp from 'sharp';
import type { IExtractedQuestion } from '../../models/Phase4';
import { AppError } from '../../utils/AppError';
import { applyMarkedAnswers, marksToText, optionMarks, readMarks, stripMarks, takeTick, wrapMarks, type MarkKind, type OptionMarks } from './answerMarks';
import { numberedDocx } from './docxNumbering';
import { convertOmml } from './omml';
import { pageImages } from './pdfImages';
import { pdfMarkReader } from './pdfMarks';

/**
 * Deterministic reading of a question document (PDF with a text layer, DOCX).
 * Only what is literally in the document is returned: question numbers,
 * text, options, explicitly written answers ("Cevap: B", an answer-key
 * section), answers marked by formatting (see answerMarks.ts) and points ("(5 puan)"). Nothing is guessed; gaps are reported as
 * warnings. Scanned PDFs (no text layer) return no items and are left to the
 * optional AI step or to manual entry.
 *
 * Academic content is preserved in the question text with placeholders that
 * the review screen renders:
 *   ⟦Görsel g1⟧                 an extracted image (stored as an asset)
 *   ⟦Denklem e1: (a)/(b)⟧       a Word equation in linear form (LaTeX + OMML kept)
 *   ``` … ```                   code lines with their indentation
 *   | hücre | hücre |           table rows
 */

export interface DocAsset {
  id: string;
  mime: string;
  data: Buffer;
  width: number | null;
  height: number | null;
  /** False for formats the browser cannot show (EMF/WMF…); kept for download only. */
  previewable: boolean;
  source: 'DOCX' | 'PDF';
  page: number | null;
  originalType: string;
}
export interface DocEquation {
  id: string;
  linear: string;
  latex: string;
  omml: string;
}
export interface ParsedDocument {
  textLayer: boolean;
  pageCount: number | null;
  text: string;
  /** Text with visible formatting marks (==vurgu==, **kalın**) for the optional AI step. */
  markedText: string;
  items: IExtractedQuestion[];
  warnings: string[];
  hasTables: boolean;
  hasImages: boolean;
  assets: DocAsset[];
  equations: DocEquation[];
}

const MAX_ASSETS = 60;
const CODE_MARK = '⁣'; // invisible separator: marks code paragraphs between the XML pass and the text pass

// pdfjs-dist ships ES modules only; load it at runtime from this CommonJS build.
const importEsm = new Function('specifier', 'return import(specifier)') as (s: string) => Promise<unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const loadPdfjs = () => importEsm('pdfjs-dist/legacy/build/pdf.mjs') as Promise<Any>;

/** Plain text of a PDF's text layer (used by the report consistency tests). */
export async function pdfText(buffer: Buffer): Promise<{ text: string; pages: number }> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, disableFontFace: true }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const lines = new Map<number, { x: number; s: string }[]>();
    for (const item of content.items as Any[]) {
      if (!item.str || !item.transform) continue;
      const y = Math.round(item.transform[5]);
      const key = [...lines.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      lines.set(key, [...(lines.get(key) ?? []), { x: item.transform[4], s: item.str }]);
    }
    pages.push(
      [...lines.entries()]
        .sort((a, b) => b[0] - a[0])
        .map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((x) => x.s).join(' ').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n'),
    );
  }
  return { text: pages.join('\n'), pages: doc.numPages };
}

/** Converts an image to PNG for safe preview (SVG is rasterised, scripts never reach the browser). */
async function toPreview(data: Buffer, type: string): Promise<{ data: Buffer; mime: string; width: number | null; height: number | null; previewable: boolean }> {
  try {
    const img = sharp(data, { limitInputPixels: 40_000_000 });
    const meta = await img.metadata();
    const png = await img.png().toBuffer();
    return { data: png, mime: 'image/png', width: meta.width ?? null, height: meta.height ?? null, previewable: true };
  } catch {
    return { data, mime: 'application/octet-stream', width: null, height: null, previewable: false };
  }
}

// ------------------------------------------------------------------ PDF (structure-aware)

const OPTION_START = /^\s*[A-Ea-e]\s*[).\-:]\s*\S/;

/** Text with indentation, monospace code blocks, table rows and image positions. */
async function pdfStructured(buffer: Buffer) {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, disableFontFace: true, isOffscreenCanvasSupported: false, fontExtraProperties: true }).promise;
  const pagesText: string[] = [];
  const assets: DocAsset[] = [];
  let tableRows = 0;
  let codeLines = 0;
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    type Item = { x: number; w: number; s: string; mono: boolean };
    const marksOf = await pdfMarkReader(pdfjs, page);
    const lines = new Map<number, Item[]>();
    for (const item of content.items as Any[]) {
      if (item.str === undefined || !item.transform) continue;
      if (!item.str.length) continue;
      const y = Math.round(item.transform[5]);
      const key = [...lines.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      const mono = content.styles?.[item.fontName]?.fontFamily === 'monospace';
      lines.set(key, [...(lines.get(key) ?? []), { x: item.transform[4], w: item.width ?? 0, s: mono ? item.str : wrapMarks(item.str, marksOf(item)), mono }]);
    }
    const all = [...lines.values()].flat().filter((i) => i.s.trim());
    const minX = all.length ? Math.min(...all.map((i) => i.x)) : 0;
    const cws = all.filter((i) => i.w > 0 && i.s.length > 0).map((i) => i.w / stripMarks(i.s).length).sort((a, b) => a - b);
    const cw = cws.length ? cws[Math.floor(cws.length / 2)] : 5;
    type Row = { y: number; text: string; code: boolean };
    const rows: Row[] = [];
    for (const [y, parts] of lines) {
      parts.sort((a, b) => a.x - b.x);
      const visible = parts.filter((i) => i.s.trim());
      if (!visible.length) continue;
      const code = visible.every((i) => i.mono);
      if (code) {
        let out = ' '.repeat(Math.max(0, Math.round((parts[0].x - minX) / cw)));
        let end = parts[0].x;
        for (const it of parts) {
          const gap = it.x - end;
          if (gap > cw * 0.6 && out.length) out += ' '.repeat(Math.max(1, Math.round(gap / cw)));
          out += it.s;
          end = it.x + it.w;
        }
        rows.push({ y, text: out.replace(/\s+$/, ''), code: true });
        codeLines++;
        continue;
      }
      // Wide gaps separate table cells; option lines ("A) … B) …") are never treated as tables.
      // pdfjs may emit whitespace items spanning column gaps; cells are built from visible items only.
      const cells: string[] = [visible[0].s];
      let end = visible[0].x + visible[0].w;
      let wide = 0;
      for (const it of visible.slice(1)) {
        const gap = it.x - end;
        if (gap > cw * 2.5) {
          cells.push(it.s);
          wide++;
        } else cells[cells.length - 1] += (gap > cw * 0.15 && !/\s$/.test(stripMarks(cells[cells.length - 1])) && !/^\s/.test(stripMarks(it.s)) ? ' ' : '') + it.s;
        end = it.x + it.w;
      }
      const clean = cells.map((c) => c.replace(/\s+/g, ' ').trim());
      const plain = clean.map(stripMarks);
      if (wide >= 1 && !OPTION_START.test(plain[0]) && !plain.slice(1).some((c) => OPTION_START.test(c))) {
        rows.push({ y, text: `| ${plain.map((c) => c.replace(/\|/g, '¦')).join(' | ')} |`, code: false });
        tableRows++;
      } else rows.push({ y, text: clean.join(' '), code: false });
    }
    // Embedded images (shared pdfjs path with the OMR reader), placed in reading order by their top edge.
    try {
      for (const img of await pageImages(pdfjs, page, p, { minSize: 24, max: MAX_ASSETS - assets.length })) {
        const id = `g${assets.length + 1}`;
        assets.push({ id, mime: 'image/png', data: img.png, width: img.width, height: img.height, previewable: true, source: 'PDF', page: p, originalType: 'pdf-image' });
        rows.push({ y: img.top, text: `⟦Görsel ${id}⟧`, code: false });
      }
    } catch {
      /* image extraction is best effort; text is still returned */
    }
    rows.sort((a, b) => b.y - a.y);
    const out: string[] = [];
    let inCode = false;
    for (const r of rows) {
      if (r.code && !inCode) out.push('```');
      if (!r.code && inCode) out.push('```');
      inCode = r.code;
      out.push(r.text);
    }
    if (inCode) out.push('```');
    pagesText.push(out.join('\n'));
  }
  return { text: pagesText.join('\n'), pages: doc.numPages, assets, tableRows, codeLines };
}

// ------------------------------------------------------------------ DOCX

const MONO_FONT = /w:(?:ascii|hAnsi|cs)="(?:Courier New|Courier|Consolas|Lucida Console|Source Code Pro|Menlo|Monaco|Fira Code|Fira Mono|Cascadia Code|Cascadia Mono|DejaVu Sans Mono|Liberation Mono|Roboto Mono|JetBrains Mono)"/i;
const CODE_STYLE = /<w:pStyle\s+w:val="[^"]*(?:Code|Kod|HTMLPreformatted|Preformatted)[^"]*"/i;

/**
 * XML pass before mammoth: Word equations become "⟦Denklem eN: …⟧" (the OMML
 * source and a LaTeX form are kept), paragraphs in a monospace font or a code
 * style are marked as code.
 */
async function prepareDocx(buffer: Buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const file = zip.file('word/document.xml');
  if (!file) return { buffer, equations: [] as DocEquation[], codeParagraphs: 0 };
  // Automatic list numbers ("1.", "A)") live in numbering.xml and are invisible to the text reader.
  let xml = numberedDocx(await file.async('string'), (await zip.file('word/numbering.xml')?.async('string')) ?? null);
  const equations: DocEquation[] = [];
  xml = xml.replace(/<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>/g, (block) => {
    const id = `e${equations.length + 1}`;
    let conv: { linear: string; latex: string };
    try {
      conv = convertOmml(block);
    } catch {
      conv = { linear: [...block.matchAll(/<m:t(?:\s[^>]*)?>([^<]*)<\/m:t>/g)].map((m) => m[1]).join(''), latex: '' };
    }
    equations.push({ id, linear: conv.linear, latex: conv.latex, omml: block });
    const safe = conv.linear.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<w:r><w:t xml:space="preserve">⟦Denklem ${id}: ${safe}⟧</w:t></w:r>`;
  });
  let codeParagraphs = 0;
  xml = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (p) => {
    const runs = [...p.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)].filter((r) => /<w:t\b/.test(r[1]));
    const mono = runs.length > 0 && runs.every((r) => MONO_FONT.test(r[1]));
    if (!mono && !CODE_STYLE.test(p)) return p;
    codeParagraphs++;
    return p.replace(/(<w:p\b[^>]*>(?:\s*<w:pPr>[\s\S]*?<\/w:pPr>)?)/, `$1<w:r><w:t xml:space="preserve">${CODE_MARK}</w:t></w:r>`);
  });
  // Formatting that can mark an answer is kept as invisible marks around the run's text.
  xml = xml.replace(/<w:r\b[^>]*>[\s\S]*?<\/w:r>/g, (run) => {
    if (run.includes(CODE_MARK) || run.includes('⟦Denklem')) return run;
    const props = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(run)?.[1] ?? '';
    const kinds = runMarks(props);
    if (!kinds.length) return run;
    return run.replace(/(<w:t\b[^>]*>)([^<]*)(<\/w:t>)/g, (_m, open: string, text: string, close: string) => `${open.includes('xml:space') ? open : open.replace('<w:t', '<w:t xml:space="preserve"')}${wrapMarks(text, kinds)}${close}`);
  });
  zip.file('word/document.xml', xml);
  return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), equations, codeParagraphs };
}

/** Colours that plainly stand out from body text (automatic, black and greys do not). */
const standsOut = (hex: string) => {
  if (!/^[0-9a-f]{6}$/i.test(hex)) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(r, g, b) - Math.min(r, g, b) > 60;
};
const isOn = (props: string, tag: string) => {
  const m = new RegExp(`<w:${tag}(?:\\s+w:val="([^"]*)")?\\s*/>`).exec(props);
  return !!m && !['0', 'false', 'off', 'none'].includes(m[1] ?? 'true');
};
function runMarks(props: string): Exclude<MarkKind, 'ISARET'>[] {
  const kinds: Exclude<MarkKind, 'ISARET'>[] = [];
  const shade = /<w:shd\b[^>]*w:fill="([^"]+)"/.exec(props)?.[1] ?? '';
  if (isOn(props, 'highlight') || standsOut(shade)) kinds.push('VURGU');
  if (standsOut(/<w:color\b[^>]*w:val="([^"]+)"/.exec(props)?.[1] ?? '')) kinds.push('RENK');
  if (isOn(props, 'b')) kinds.push('KALIN');
  if (isOn(props, 'u')) kinds.push('ALTI_CIZILI');
  return kinds;
}

const decodeEntities = (t: string) =>
  t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

const imgToken = (tag: string) => {
  const m = /src="sds-asset:(g\d+)"/.exec(tag);
  return m ? `⟦Görsel ${m[1]}⟧` : '⟦Görsel ?⟧';
};

/** mammoth HTML -> text with table rows, image placeholders and fenced code. */
export function docxHtmlToText(html: string) {
  const withTables = html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_t, inner: string) => {
    const rows = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => {
      const cells: string[] = [];
      for (const c of r[1].matchAll(/<t([dh])([^>]*)>([\s\S]*?)<\/t\1>/gi)) {
        const text = decodeEntities(c[3].replace(/<img[^>]*>/gi, (tag) => ` ${imgToken(tag)} `).replace(/<\/p>/gi, ' ').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
          .replace(new RegExp(CODE_MARK, 'g'), '')
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/\|/g, '¦');
        cells.push(text);
        const span = Number(/colspan="(\d+)"/i.exec(c[2])?.[1] ?? 1);
        for (let k = 1; k < span; k++) cells.push('');
      }
      return `| ${cells.join(' | ')} |`;
    });
    return `\n${rows.join('\n')}\n`;
  });
  const lines = decodeEntities(
    withTables
      .replace(/<img[^>]*>/gi, (tag) => ` ${imgToken(tag)} `)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|h\d|li)>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  ).split('\n');
  const out: string[] = [];
  let inCode = false;
  for (const raw of lines) {
    const code = raw.startsWith(CODE_MARK);
    if (code && !inCode) out.push('```');
    if (!code && inCode && raw.trim() !== '') out.push('```');
    if (code) {
      inCode = true;
      out.push(raw.slice(CODE_MARK.length).replace(/\s+$/, ''));
    } else {
      if (raw.trim() !== '') inCode = false;
      if (!inCode) out.push(raw.replace(/[ \t]+/g, ' ').trim());
    }
  }
  if (inCode) out.push('```');
  return out.join('\n');
}

// ------------------------------------------------------------------ question structure

const QUESTION_START = /^\s*(?:soru\s*)?(\d{1,3})\s*[.)\-:]\s*(.*)$/i;
const OPTION = /^\s*([A-Ea-e])\s*[).\-:]\s*(.+)$/;
const ANSWER_LINE = /(?:doğru\s*cevap|cevap|yanıt)\s*[:=]\s*([A-E](?:\s*[,/ve]+\s*[A-E])*)\s*$/i;
const POINTS = /\(\s*(\d+(?:[.,]\d+)?)\s*(?:puan|p\.?)\s*\)/i;
const KEY_SECTION = /^\s*cevap\s*anahtar/i;

function flagsOf(text: string): string[] {
  const flags: string[] = [];
  if (/[=∑√≤≥∫π]|\\frac|\^\d|\b\d+\s*[x×*]\s*\d+|⟦Denklem/.test(text)) flags.push('MATEMATIK');
  if (/```|;\s*$|\bdef\s+\w+\(|\bfunction\s+\w+\(|#include|console\.|printf\(|\{\s*$/m.test(text)) flags.push('KOD');
  if (/\|.+\|.+\|/.test(text)) flags.push('TABLO');
  if (/\b(şekil|görsel|resim|grafik)\b/i.test(text) && !text.includes('⟦Görsel')) flags.push('GORSEL_REFERANSI');
  if (text.includes('⟦Görsel')) flags.push('GORSEL');
  if (text.includes('⟦Denklem')) flags.push('DENKLEM');
  return flags;
}

export function parseQuestionText(text: string): { items: IExtractedQuestion[]; warnings: string[] } {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/, ''));
  const warnings: string[] = [];
  const items: IExtractedQuestion[] = [];
  const keyAnswers = new Map<number, string[]>();
  const marks = new Map<IExtractedQuestion, OptionMarks[]>();
  let carry: MarkKind[] = [];
  let current: IExtractedQuestion | null = null;
  let inKey = false;
  let inFence = false;

  const splitInlineOptions = (line: string) => line.split(/\s+(?=(?:[✓✔☑→➔*]\s*)?[A-E]\s*\)\s)/).map((p) => p.trim()).filter(Boolean);
  const appendRaw = (raw: string) => {
    if (!current) return;
    if (current.options.length > 0) current.options[current.options.length - 1].text += `\n${raw}`;
    else current.text += (current.text ? '\n' : '') + raw;
  };

  for (const rawLine of lines) {
    const marked = readMarks(rawLine, carry);
    carry = marked.carry;
    const raw = marked.text;
    const line = raw.trim();
    // Code blocks are copied verbatim (indentation kept) and never parsed as questions/options.
    if (line === '```') {
      inFence = !inFence;
      appendRaw('```');
      continue;
    }
    if (inFence) {
      appendRaw(raw);
      continue;
    }
    if (!line) continue;
    if (KEY_SECTION.test(line)) {
      inKey = true;
      current = null;
    }
    if (inKey) {
      for (const m of line.matchAll(/(\d{1,3})\s*[-.:)]\s*([A-E](?:\s*\/\s*[A-E])*)/g)) {
        keyAnswers.set(Number(m[1]), m[2].split('/').map((x) => x.trim()));
      }
      continue;
    }
    const answer = ANSWER_LINE.exec(line);
    if (answer && current) {
      current.answer = answer[1].toUpperCase().split(/[,/]|\s+ve\s+|\s+/).map((x) => x.trim()).filter((x) => /^[A-E]$/.test(x));
      current.answerSource = 'BELGE';
      continue;
    }
    const q = QUESTION_START.exec(line);
    const looksLikeOption = OPTION.test(takeTick(line).text);
    if (q && !looksLikeOption && !line.startsWith('|')) {
      current = {
        question: Number(q[1]),
        text: q[2] ?? '',
        format: 'ACIK_UCLU',
        options: [],
        answer: [],
        answerSource: 'YOK',
        points: null,
        pointsSource: 'YOK',
        status: 'OKUNDU',
        notes: [],
        contentFlags: [],
      };
      items.push(current);
      continue;
    }
    if (!current) continue;
    if (line.startsWith('|')) {
      // table rows always belong to the question text
      current.text += (current.text ? '\n' : '') + line;
      continue;
    }
    const parts = splitInlineOptions(line);
    const ticks = parts.map(takeTick);
    const optionParts = ticks.map((t) => OPTION.exec(t.text));
    if (optionParts.every(Boolean)) {
      let cursor = 0;
      optionParts.forEach((m, i) => {
        const label = m![1].toUpperCase();
        const start = raw.indexOf(parts[i], cursor);
        const end = start + parts[i].length;
        cursor = end;
        const contentStart = start + Math.max(0, parts[i].indexOf(m![2]));
        const found = optionMarks(marked, label, start, contentStart, end);
        if (ticks[i].ticked) found.content.push('ISARET');
        marks.set(current!, [...(marks.get(current!) ?? []), found]);
        current!.options.push({ label, text: m![2].trim() });
      });
    } else if (current.options.length > 0) {
      // continuation of the last option
      current.options[current.options.length - 1].text += ` ${line}`;
    } else {
      current.text += (current.text ? '\n' : '') + line;
    }
  }

  const numbers = items.map((i) => i.question);
  for (const item of items) {
    const pm = POINTS.exec(item.text);
    if (pm) {
      item.points = Number(pm[1].replace(',', '.'));
      item.pointsSource = 'BELGE';
    }
    if (item.options.length >= 2) item.format = 'COKTAN_SECMELI';
    if (item.format === 'COKTAN_SECMELI' && item.answer.length === 0 && keyAnswers.has(item.question)) {
      item.answer = keyAnswers.get(item.question)!;
      item.answerSource = 'BELGE';
    }
    item.contentFlags = flagsOf(`${item.text}\n${item.options.map((o) => o.text).join('\n')}`);
    const labels = item.options.map((o) => o.label);
    if (item.format === 'COKTAN_SECMELI' && labels.some((l, i) => l !== String.fromCharCode(65 + i))) {
      item.status = 'BELIRSIZ';
      item.notes.push('Seçenek harfleri sıralı değil; seçenekler eksik veya hatalı okunmuş olabilir.');
    }
    if (!item.text.trim()) {
      item.status = 'OKUNAMADI';
      item.notes.push('Soru metni okunamadı.');
    }
    if (item.contentFlags.length) item.notes.push(`Özel içerik var (${item.contentFlags.join(', ')}); görsel, denklem, kod ve tabloları özgün belgeyle karşılaştırın.`);
    if (numbers.filter((n) => n === item.question).length > 1) {
      item.status = 'BELIRSIZ';
      item.notes.push('Aynı soru numarası birden fazla kez okundu.');
    }
  }
  warnings.push(...applyMarkedAnswers(items, marks));
  const sortedNumbers = [...new Set(numbers)].sort((a, b) => a - b);
  for (let i = 1; i < sortedNumbers.length; i++) {
    for (let gap = sortedNumbers[i - 1] + 1; gap < sortedNumbers[i]; gap++) warnings.push(`Soru ${gap} belgede bulunamadı; eksik soru uydurulmadı.`);
  }
  for (const [n] of keyAnswers) if (!numbers.includes(n)) warnings.push(`Cevap anahtarında ${n}. soru var ama soru metni bulunamadı.`);
  return { items, warnings };
}

export async function parseQuestionDocument(buffer: Buffer, fileName: string): Promise<ParsedDocument> {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'pdf') {
    if (buffer.subarray(0, 4).toString('latin1') !== '%PDF') throw AppError.badRequest('Dosya geçerli bir PDF değil.');
    let res: Awaited<ReturnType<typeof pdfStructured>>;
    try {
      res = await pdfStructured(buffer);
    } catch {
      throw AppError.badRequest('PDF dosyası okunamadı (bozuk veya şifreli olabilir).');
    }
    const textLayer = stripMarks(res.text).replace(/⟦Görsel g\d+⟧|```/g, '').replace(/\s/g, '').length > 20;
    const parsed = textLayer ? parseQuestionText(res.text) : { items: [], warnings: [] };
    const assets = textLayer ? res.assets : [];
    if (!textLayer) parsed.warnings.push('Belgede okunabilir metin katmanı yok (taranmış belge olabilir). Sorular elle girilmeli veya yapay zekâ belge analizi kullanılmalıdır.');
    if (assets.length) parsed.warnings.push(`PDF’ten ${assets.length} görsel çıkarıldı ve soru metnindeki yerinde gösteriliyor; vektörel çizimler (şekil olarak çizilmiş grafikler) görsel olarak çıkarılamaz, özgün belgeyle kontrol edin.`);
    if (res.tableRows) parsed.warnings.push('PDF’te tablo benzeri satırlar sütun aralıklarına göre hücrelere ayrıldı; birleşik hücreler ve çok satırlı hücreler algılanamaz, kontrol edin.');
    if (res.codeLines) parsed.warnings.push('Eş aralıklı yazı tipindeki satırlar kod olarak girintisiyle korundu.');
    return { textLayer, pageCount: res.pages, text: stripMarks(res.text), markedText: marksToText(res.text), items: parsed.items, warnings: parsed.warnings, hasTables: res.tableRows > 0, hasImages: assets.length > 0, assets, equations: [] };
  }
  if (ext === 'docx') {
    if (buffer.subarray(0, 2).toString('latin1') !== 'PK') throw AppError.badRequest('Dosya geçerli bir DOCX değil.');
    let html: string;
    let prepared: Awaited<ReturnType<typeof prepareDocx>>;
    const assets: DocAsset[] = [];
    try {
      prepared = await prepareDocx(buffer);
      html = (
        await mammoth.convertToHtml(
          { buffer: prepared.buffer },
          {
            convertImage: mammoth.images.imgElement(async (image: Any) => {
              if (assets.length >= MAX_ASSETS) return { src: 'sds-asset:none' };
              const original = (await image.read()) as Buffer;
              const id = `g${assets.length + 1}`;
              const preview = await toPreview(original, image.contentType);
              assets.push({ id, ...preview, source: 'DOCX', page: null, originalType: image.contentType ?? 'bilinmiyor' });
              return { src: `sds-asset:${id}` };
            }),
          },
        )
      ).value;
    } catch {
      throw AppError.badRequest('Word dosyası okunamadı.');
    }
    const text = docxHtmlToText(html);
    const parsed = parseQuestionText(text);
    const hasTables = /<table/i.test(html);
    const hasImages = assets.length > 0;
    if (hasTables) parsed.warnings.push('Tablolar hücre yapısıyla (| hücre | hücre |) korundu; birleşik hücreler boş hücreyle tamamlandı, kontrol edin.');
    if (hasImages) {
      const noPreview = assets.filter((a) => !a.previewable).length;
      parsed.warnings.push(`Belgeden ${assets.length} görsel çıkarıldı ve soru metnindeki yerinde gösteriliyor${noPreview ? `; ${noPreview} görsel (ör. EMF/WMF) önizlenemiyor, yalnızca özgün belgede görülebilir` : ''}.`);
    }
    if (prepared.equations.length) parsed.warnings.push(`${prepared.equations.length} Word denklemi okunabilir doğrusal biçime ve LaTeX’e çevrildi; özgün OMML kaynağı saklandı. Karmaşık yerleşimleri özgün belgeyle kontrol edin.`);
    if (prepared.codeParagraphs) parsed.warnings.push(`${prepared.codeParagraphs} kod satırı (eş aralıklı yazı tipi) girintisiyle korundu.`);
    return { textLayer: true, pageCount: null, text: stripMarks(text), markedText: marksToText(text), items: parsed.items, warnings: parsed.warnings, hasTables, hasImages, assets, equations: prepared.equations };
  }
  throw AppError.badRequest('Soru belgesi otomatik okuma için PDF veya DOCX olmalıdır (.doc desteklenmez).');
}
