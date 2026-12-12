import path from 'path';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  ImageRun,
  HeadingLevel,
  Packer,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { PAPER_GROUP_LABELS, paperPng, paperShapes, shapesToPdf, type PaperModel } from '../analysis/paperService';
import { fmt, type Cell, type ReportModel } from './reportModel';

/**
 * Renders the SAME report model to PDF, XLSX or DOCX. No calculation happens here:
 * layout only (colours, spacing, column widths, orientation, page numbers). Archived
 * reports store the model, so a layout change never changes an archived value.
 */

export type ReportFormat = 'pdf' | 'xlsx' | 'docx';
export const FORMAT_MIME: Record<ReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const fontDir = path.dirname(require.resolve('dejavu-fonts-ttf/package.json'));
const FONT = path.join(fontDir, 'ttf', 'DejaVuSans.ttf');
const FONT_BOLD = path.join(fontDir, 'ttf', 'DejaVuSans-Bold.ttf');

/** One palette for every format. */
const C = {
  navy: '23262E',
  gold: 'D6AA00',
  headFill: '23262E',
  headText: 'FFFFFF',
  zebra: 'F6F6F4',
  border: 'D1D5DB',
  noteFill: 'FFF7E0',
  noteText: '7A5200',
  muted: '5B6472',
};
const hex = (c: string) => `#${c}`;
const INSTITUTION = 'T.C. Selçuk Üniversitesi — Sınav Değerlendirme Sistemi';

/** Wide tables are printed in landscape. */
const WIDE_COLUMNS = 8;
const isWide = (m: ReportModel) => m.sections.some((s) => (s.table?.columns.length ?? 0) > WIDE_COLUMNS);
const isNumeric = (rows: Cell[][], i: number) => {
  const vals = rows.map((r) => r[i]).filter((v) => v !== null && v !== undefined && v !== '');
  return vals.length > 0 && vals.every((v) => typeof v === 'number');
};
const generatedText = (m: ReportModel) => new Date(m.generatedAt).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' });

/** Relative column weights from the content (header words count less than long text cells). */
function columnWeights(columns: string[], rows: Cell[][]) {
  return columns.map((c, i) => {
    const longestWord = Math.max(...c.split(/\s+/).map((w) => w.length));
    const body = rows.reduce((mx, r) => Math.max(mx, fmt(r[i]).length), 0);
    return Math.min(42, Math.max(5, longestWord, Math.min(body, 42)));
  });
}

// ------------------------------------------------------------------ PDF

export function renderPdf(m: ReportModel): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const layout = isWide(m) ? 'landscape' : 'portrait';
    const margins = { top: 48, bottom: 52, left: 42, right: 42 };
    const doc = new PDFDocument({ size: 'A4', layout, margins, bufferPages: true, info: { Title: m.title, Author: 'Selçuk Üniversitesi SDS', Producer: 'SDS' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('R', FONT);
    doc.registerFont('B', FONT_BOLD);
    const x0 = margins.left;
    const width = doc.page.width - margins.left - margins.right;
    const bottom = () => doc.page.height - margins.bottom;
    const ensure = (h: number) => {
      if (doc.y + h > bottom()) doc.addPage();
    };

    // Title block
    doc.font('B').fontSize(8).fillColor(hex(C.muted)).text(INSTITUTION.toLocaleUpperCase('tr-TR'), x0, doc.y, { width, align: 'center', characterSpacing: 0.4 });
    doc.moveDown(0.3);
    doc.font('B').fontSize(16).fillColor(hex(C.navy)).text(m.title, { width, align: 'center' });
    const ruleY = doc.y + 4;
    doc.moveTo(x0 + width / 2 - 40, ruleY).lineTo(x0 + width / 2 + 40, ruleY).lineWidth(2).strokeColor(hex(C.gold)).stroke();
    doc.y = ruleY + 12;

    // Header (key/value grid, two columns)
    const half = width / 2;
    const headerRows = [...m.header, ['Oluşturulma', generatedText(m)] as [string, string]];
    doc.fontSize(8.5);
    for (let i = 0; i < headerRows.length; i += 2) {
      const pair = headerRows.slice(i, i + 2);
      const heights = pair.map(([k, v]) => doc.font('R').heightOfString(`${k}: ${v}`, { width: half - 10 }));
      const h = Math.max(...heights) + 3;
      ensure(h);
      const y = doc.y;
      pair.forEach(([k, v], j) => {
        doc.font('B').fillColor(hex(C.muted)).text(`${k}: `, x0 + j * half, y, { width: half - 10, continued: true }).font('R').fillColor('#000').text(v);
      });
      doc.x = x0;
      doc.y = y + h;
    }

    // Notes box
    const notes = [...(m.anonymized ? ['Öğrenci kimlik bilgileri bu raporda yer almaz.'] : []), ...m.notes];
    if (notes.length) {
      doc.moveDown(0.6).fontSize(8.5).font('R');
      const text = notes.map((n) => `• ${n}`).join('\n');
      const h = doc.heightOfString(text, { width: width - 16 }) + 10;
      ensure(h);
      const y = doc.y;
      doc.rect(x0, y, width, h).fill(hex(C.noteFill));
      doc.rect(x0, y, 3, h).fill(hex(C.gold));
      doc.fillColor(hex(C.noteText)).text(text, x0 + 10, y + 5, { width: width - 16 });
      doc.x = x0;
      doc.y = y + h;
    }

    for (const s of m.sections) {
      doc.moveDown(1);
      // Keep the heading with the first lines of its content.
      ensure(s.table ? 70 : 44);
      doc.font('B').fontSize(11.5).fillColor(hex(C.navy)).text(s.heading, x0, doc.y, { width });
      const y = doc.y + 2;
      doc.moveTo(x0, y).lineTo(x0 + width, y).lineWidth(0.8).strokeColor(hex(C.gold)).stroke();
      doc.y = y + 6;
      doc.font('R').fontSize(9).fillColor('#000');
      if (s.kv?.length) drawKv(doc, s.kv, x0, width, ensure);
      if (s.table) drawTable(doc, s.table.columns, s.table.rows, x0, width, bottom);
      for (const p of s.paragraphs ?? []) {
        doc.moveDown(0.3).font('R').fontSize(9).fillColor('#000');
        ensure(doc.heightOfString(p, { width }));
        doc.text(p, x0, doc.y, { width, align: 'justify' });
      }
      // One optical sheet per portrait page; following sections start on a new page.
      for (const p of s.papers ?? []) {
        doc.addPage({ size: 'A4', layout: 'portrait', margins });
        const w = doc.page.width - 72;
        shapesToPdf(doc, paperShapes(p), { x: 36, y: 22, w });
      }
      if (s.papers?.length && s !== m.sections[m.sections.length - 1]) doc.addPage({ size: 'A4', layout, margins });
    }

    // Footer with page numbers on every page.
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const saved = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      const fy = doc.page.height - 34;
      const width = doc.page.width - margins.left - margins.right;
      doc.moveTo(x0, fy - 4).lineTo(x0 + width, fy - 4).lineWidth(0.5).strokeColor(hex(C.border)).stroke();
      doc.font('R').fontSize(7.5).fillColor(hex(C.muted));
      doc.text(`${INSTITUTION} · ${m.title}`, x0, fy, { width: width - 80, lineBreak: false });
      doc.text(`Sayfa ${i - range.start + 1} / ${range.count}`, x0 + width - 80, fy, { width: 80, align: 'right', lineBreak: false });
      doc.page.margins.bottom = saved;
    }
    doc.end();
  });
}

function drawKv(doc: PDFKit.PDFDocument, kv: [string, Cell][], x0: number, width: number, ensure: (h: number) => void) {
  const keyW = Math.min(260, width * 0.45);
  for (const [i, [k, v]] of kv.entries()) {
    doc.fontSize(9);
    const h = Math.max(doc.font('R').heightOfString(k, { width: keyW - 8 }), doc.font('B').heightOfString(fmt(v), { width: width - keyW - 8 })) + 5;
    ensure(h);
    const y = doc.y;
    if (i % 2 === 0) doc.rect(x0, y, width, h).fill(hex(C.zebra));
    doc.font('R').fillColor(hex(C.muted)).text(k, x0 + 4, y + 2.5, { width: keyW - 8 });
    doc.font('B').fillColor('#000').text(fmt(v), x0 + keyW, y + 2.5, { width: width - keyW - 8 });
    doc.x = x0;
    doc.y = y + h;
  }
  doc.moveDown(0.4);
}

function drawTable(doc: PDFKit.PDFDocument, columns: string[], rows: Cell[][], x0: number, width: number, bottom: () => number) {
  const fontSize = columns.length > 11 ? 6.5 : columns.length > 7 ? 7.5 : 8.5;
  const weights = columnWeights(columns, rows);
  const total = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / total) * width);
  const numeric = columns.map((_, i) => isNumeric(rows, i));
  const pad = 3;
  const heightOf = (cells: string[], font: string) => {
    doc.font(font).fontSize(fontSize);
    return Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: widths[i] - pad * 2 }))) + pad * 2;
  };
  const drawRow = (cells: string[], header: boolean, zebra: boolean) => {
    const h = heightOf(cells, header ? 'B' : 'R');
    const y = doc.y;
    let x = x0;
    cells.forEach((c, i) => {
      if (header) doc.rect(x, y, widths[i], h).fill(hex(C.headFill));
      else if (zebra) doc.rect(x, y, widths[i], h).fill(hex(C.zebra));
      doc.rect(x, y, widths[i], h).lineWidth(0.4).strokeColor(hex(C.border)).stroke();
      doc
        .font(header ? 'B' : 'R')
        .fontSize(fontSize)
        .fillColor(header ? hex(C.headText) : '#000')
        .text(c, x + pad, y + pad, { width: widths[i] - pad * 2, align: !header && numeric[i] ? 'right' : 'left' });
      x += widths[i];
    });
    doc.x = x0;
    doc.y = y + h;
  };
  const head = () => drawRow(columns, true, false);
  // The header row is repeated on every page the table continues on.
  if (doc.y + heightOf(columns, 'B') + 16 > bottom()) doc.addPage();
  head();
  rows.forEach((r, k) => {
    const cells = r.map(fmt);
    if (doc.y + heightOf(cells, 'R') > bottom()) {
      doc.addPage();
      head();
    }
    drawRow(cells, false, k % 2 === 1);
  });
  if (rows.length === 0) {
    doc.font('R').fontSize(8.5).fillColor(hex(C.muted)).text('Kayıt yok.', x0 + pad, doc.y + 3, { width });
  }
  doc.x = x0;
  doc.fillColor('#000').fontSize(9);
  doc.moveDown(0.4);
}

// ------------------------------------------------------------------ XLSX

export async function renderXlsx(m: ReportModel): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Selçuk Üniversitesi SDS';
  wb.created = new Date(m.generatedAt);
  const ws = wb.addWorksheet('Rapor', {
    pageSetup: { paperSize: 9, orientation: isWide(m) ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: `&L${INSTITUTION}&RSayfa &P / &N` },
    views: [{ showGridLines: false }],
  });
  const span = Math.max(2, ...m.sections.map((s) => s.table?.columns.length ?? 2));
  const thin = { style: 'thin' as const, color: { argb: `FF${C.border}` } };
  const box = { top: thin, bottom: thin, left: thin, right: thin };
  const full = (text: string) => {
    const r = ws.addRow([text]);
    ws.mergeCells(r.number, 1, r.number, span);
    r.getCell(1).alignment = { wrapText: true, vertical: 'top' };
    return r;
  };

  const inst = full(INSTITUTION);
  inst.font = { size: 9, color: { argb: `FF${C.muted}` } };
  const title = full(m.title);
  title.font = { bold: true, size: 15, color: { argb: `FF${C.navy}` } };
  title.height = 22;
  for (const [k, v] of [...m.header, ['Oluşturulma', generatedText(m)] as [string, string]]) {
    const r = ws.addRow([k, v]);
    r.getCell(1).font = { bold: true, color: { argb: `FF${C.muted}` } };
    if (span > 2) ws.mergeCells(r.number, 2, r.number, span);
  }
  const notes = [...(m.anonymized ? ['Öğrenci kimlik bilgileri bu raporda yer almaz.'] : []), ...m.notes];
  for (const n of notes) {
    const r = full(`Not: ${n}`);
    r.font = { italic: true, color: { argb: `FF${C.noteText}` } };
    r.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.noteFill}` } };
    r.height = Math.min(90, 15 * Math.ceil(n.length / 110));
  }

  const widths = new Array<number>(span).fill(10);
  const fit = (i: number, v: unknown) => (widths[i] = Math.min(60, Math.max(widths[i], String(v ?? '').length + 2)));
  for (const s of m.sections) {
    ws.addRow([]);
    const h = full(s.heading);
    h.font = { bold: true, size: 12, color: { argb: `FF${C.navy}` } };
    h.getCell(1).border = { bottom: { style: 'medium', color: { argb: `FF${C.gold}` } } };
    for (const [k, v] of s.kv ?? []) {
      // Numbers stay numeric cells; missing values are an explicit dash.
      const r = ws.addRow([k, v === null || v === undefined || v === '' ? '—' : v]);
      r.getCell(1).font = { color: { argb: `FF${C.muted}` } };
      r.getCell(2).font = { bold: true };
      r.getCell(2).alignment = { horizontal: typeof v === 'number' ? 'right' : 'left' };
      fit(0, k);
    }
    if (s.table) {
      const header = ws.addRow(s.table.columns);
      header.eachCell((c, col) => {
        c.font = { bold: true, color: { argb: `FF${C.headText}` } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.headFill}` } };
        c.alignment = { wrapText: true, vertical: 'middle' };
        c.border = box;
        fit(col - 1, Math.min(18, String(c.value).length));
      });
      s.table.rows.forEach((row, k) => {
        const r = ws.addRow(row.map((v) => (v === null || v === undefined || v === '' ? '—' : v)));
        r.eachCell({ includeEmpty: true }, (c, col) => {
          if (col > s.table!.columns.length) return;
          c.border = box;
          if (k % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.zebra}` } };
          if (typeof c.value === 'number') c.alignment = { horizontal: 'right' };
          else c.alignment = { wrapText: true, vertical: 'top' };
          fit(col - 1, c.value);
        });
      });
    }
    for (const p of s.paragraphs ?? []) {
      const r = full(p);
      r.height = Math.min(120, 15 * Math.ceil(p.length / 120));
    }
  }
  const papers = m.sections.flatMap((s) => s.papers ?? []);
  if (papers.length) paperSheet(wb, papers);
  ws.columns.forEach((c, i) => (c.width = i < span ? widths[i] : 10));
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      if (typeof cell.value === 'number') cell.numFmt = Number.isInteger(cell.value) ? '0' : '0.00';
    }),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Answers of the representative papers as a coloured grid (green correct, red wrong). */
function paperSheet(wb: ExcelJS.Workbook, papers: PaperModel[]) {
  const ws = wb.addWorksheet('Sınav Kâğıtları', { views: [{ state: 'frozen', xSplit: 5, ySplit: 2, showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.addRow(['Yeşil: doğru, kırmızı: yanlış, renksiz: boş. Harf öğrencinin işaretlediği şıktır; yanlışta parantez içinde doğru şık yazılıdır. Soru numaraları öğrencinin kendi kitapçığına aittir.']).font = { italic: true };
  const n = Math.max(0, ...papers.flatMap((p) => p.answers.map((a) => a.question)));
  const head = ws.addRow(['Grup', 'Numara', 'Ad Soyad', 'Kitapçık', 'Puan', ...Array.from({ length: n }, (_, i) => `S${i + 1}`)]);
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: `FF${C.headText}` } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${C.headFill}` } };
  });
  const solid = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });
  for (const p of papers) {
    const row = ws.addRow([PAPER_GROUP_LABELS[p.group], p.studentNumber || '—', p.fullName, p.booklet ?? '—', p.score ?? '—']);
    for (const a of p.answers) {
      const c = row.getCell(5 + a.question);
      c.alignment = { horizontal: 'center' };
      c.value = a.status === 'CANCELLED' ? 'İPTAL' : a.status === 'INVALID' ? `* (${a.accepted.join('/')})` : a.status === 'WRONG' ? `${a.answer} (${a.accepted.join('/')})` : a.answer || `– (${a.accepted.join('/')})`;
      if (a.status === 'CORRECT') c.fill = solid('FFBBF7D0');
      else if (a.status === 'WRONG' || a.status === 'INVALID') c.fill = solid('FFFECACA');
    }
  }
  [24, 14, 26, 9, 8, ...Array.from({ length: n }, () => 7)].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

// ------------------------------------------------------------------ DOCX

export async function renderDocx(m: ReportModel): Promise<Buffer> {
  const wide = isWide(m);
  const children: (Paragraph | Table)[] = [];
  children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: INSTITUTION.toLocaleUpperCase('tr-TR'), size: 16, color: C.muted, bold: true })] }));
  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: C.gold, space: 4 } },
      children: [new TextRun({ text: m.title, bold: true, size: 32, color: C.navy })],
    }),
  );
  for (const [k, v] of [...m.header, ['Oluşturulma', generatedText(m)] as [string, string]]) {
    children.push(new Paragraph({ spacing: { after: 20 }, children: [new TextRun({ text: `${k}: `, bold: true, color: C.muted }), new TextRun(v)] }));
  }
  const notes = [...(m.anonymized ? ['Öğrenci kimlik bilgileri bu raporda yer almaz.'] : []), ...m.notes];
  for (const n of notes) {
    children.push(
      new Paragraph({
        spacing: { before: 60, after: 60 },
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.noteFill },
        border: { left: { style: BorderStyle.SINGLE, size: 18, color: C.gold, space: 6 } },
        children: [new TextRun({ text: n, italics: true, color: C.noteText })],
      }),
    );
  }
  const border = { style: BorderStyle.SINGLE, size: 2, color: C.border };
  const borders = { top: border, bottom: border, left: border, right: border };
  const cell = (text: string, opts: { header?: boolean; zebra?: boolean; right?: boolean; size: number; width?: number }) =>
    new TableCell({
      borders,
      ...(opts.width && { width: { size: opts.width, type: WidthType.PERCENTAGE } }),
      shading: opts.header ? { type: ShadingType.CLEAR, color: 'auto', fill: C.headFill } : opts.zebra ? { type: ShadingType.CLEAR, color: 'auto', fill: C.zebra } : undefined,
      margins: { top: 40, bottom: 40, left: 70, right: 70 },
      children: [
        new Paragraph({
          alignment: opts.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
          keepNext: opts.header,
          children: [new TextRun({ text, bold: opts.header, size: opts.size, color: opts.header ? C.headText : undefined })],
        }),
      ],
    });
  for (const s of m.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        keepNext: true,
        keepLines: true,
        spacing: { before: 280, after: 100 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: C.gold, space: 2 } },
        children: [new TextRun({ text: s.heading, bold: true, size: 24, color: C.navy })],
      }),
    );
    for (const [k, v] of s.kv ?? []) {
      children.push(new Paragraph({ keepNext: !!s.table, spacing: { after: 20 }, children: [new TextRun({ text: `${k}: `, color: C.muted }), new TextRun({ text: fmt(v), bold: true })] }));
    }
    if (s.table) {
      const { columns, rows } = s.table;
      const size = columns.length > 11 ? 14 : columns.length > 7 ? 16 : 18;
      const weights = columnWeights(columns, rows);
      const total = weights.reduce((a, b) => a + b, 0);
      const pct = weights.map((w) => Math.max(4, Math.round((w / total) * 100)));
      const numeric = columns.map((_, i) => isNumeric(rows, i));
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({ tableHeader: true, cantSplit: true, children: columns.map((c, i) => cell(c, { header: true, size, width: pct[i] })) }),
            ...rows.map(
              (r, k) => new TableRow({ cantSplit: true, children: r.map((v, i) => cell(fmt(v), { zebra: k % 2 === 1, right: numeric[i], size, width: pct[i] })) }),
            ),
          ],
        }),
      );
      if (rows.length === 0) children.push(new Paragraph({ children: [new TextRun({ text: 'Kayıt yok.', italics: true, color: C.muted })] }));
    }
    for (const p of s.paragraphs ?? []) children.push(new Paragraph({ spacing: { before: 60 }, alignment: AlignmentType.JUSTIFIED, text: p }));
    for (const p of s.papers ?? []) {
      const height = wide ? 560 : 860;
      children.push(new Paragraph({ pageBreakBefore: true, alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'png', data: await paperPng(p), transformation: { width: Math.round((height * 1240) / 1754), height } })] }));
    }
  }
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        border: { top: { style: BorderStyle.SINGLE, size: 4, color: C.border, space: 4 } },
        children: [
          new TextRun({ text: `${INSTITUTION} · ${m.title}    `, size: 14, color: C.muted }),
          new TextRun({ children: ['Sayfa ', PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], size: 14, color: C.muted }),
        ],
      }),
    ],
  });
  const doc = new Document({
    creator: 'Selçuk Üniversitesi SDS',
    title: m.title,
    styles: { default: { document: { run: { font: 'Calibri', size: 20 } } } },
    sections: [
      {
        properties: {
          page: {
            size: { orientation: wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
            margin: { top: 1000, bottom: 1000, left: 900, right: 900 },
          },
        },
        footers: { default: footer },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export function renderReport(m: ReportModel, format: ReportFormat) {
  return format === 'pdf' ? renderPdf(m) : format === 'xlsx' ? renderXlsx(m) : renderDocx(m);
}

export const reportFileName = (m: ReportModel, format: ReportFormat) => {
  const course = m.header.find(([k]) => k === 'Ders')?.[1].split(' — ')[0] ?? '';
  const base = `${m.title}${course ? ` ${course}` : ''} ${m.generatedAt.slice(0, 10)}`.replace(/[\\/:*?"<>|]/g, '-');
  return `${base}.${format}`;
};
