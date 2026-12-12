import {
  Document,
  ImageRun,
  Math as DocxMath,
  MathFraction,
  MathRadical,
  MathRun,
  MathSum,
  MathSuperScript,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';
import path from 'path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

/**
 * SYNTHETIC test documents with academic content (images, equations, code,
 * tables). Used by the automated tests only; no real exam content.
 */

export const pngSquare = (color: string, size = 48) => sharp({ create: { width: size, height: size, channels: 3, background: color } }).png().toBuffer();

export async function academicDocx() {
  const red = await pngSquare('#c0392b');
  const cell = (t: string, span = 1) => new TableCell({ children: [new Paragraph(t)], columnSpan: span });
  const mono = (t: string) => new Paragraph({ children: [new TextRun({ text: t, font: 'Courier New' })] });
  const doc = new Document({
    sections: [
      {
        children: [
          new Paragraph('Veri Yapıları Ara Sınavı (sentetik test belgesi)'),
          // 1: image
          new Paragraph('1. Şekildeki ağaçta kök düğüm hangisidir? (10 puan)'),
          new Paragraph({ children: [new ImageRun({ type: 'png', data: red, transformation: { width: 48, height: 48 } })] }),
          new Paragraph('A) Kırmızı'),
          new Paragraph('B) Mavi'),
          new Paragraph('Cevap: A'),
          // 2: equations
          new Paragraph('2. Aşağıdaki ifadenin değeri nedir? (10 puan)'),
          new Paragraph({
            children: [
              new DocxMath({
                children: [
                  new MathFraction({ numerator: [new MathRun('a+b')], denominator: [new MathRun('2')] }),
                  new MathRun(' + '),
                  new MathSuperScript({ children: [new MathRun('x')], superScript: [new MathRun('2')] }),
                  new MathRun(' + '),
                  new MathRadical({ children: [new MathRun('y')] }),
                  new MathRun(' + '),
                  new MathSum({ children: [new MathRun('i')], subScript: [new MathRun('i=1')], superScript: [new MathRun('n')] }),
                ],
              }),
            ],
          }),
          new Paragraph('A) 1'),
          new Paragraph('B) 2'),
          new Paragraph('Cevap: B'),
          // 3: code
          new Paragraph('3. Aşağıdaki fonksiyon n=3 için ne döndürür? (10 puan)'),
          mono('def f(n):'),
          mono('    if n <= 1:'),
          mono('        return 1'),
          mono('    return n * f(n - 1)'),
          new Paragraph('A) 3'),
          new Paragraph('B) 6'),
          new Paragraph('Cevap: B'),
          // 4: table with a merged cell and a "|" inside a cell
          new Paragraph('4. Tabloya göre en yüksek değer hangisidir? (10 puan)'),
          new Table({
            rows: [
              new TableRow({ children: [cell('Yapı'), cell('Ekleme'), cell('Arama')] }),
              new TableRow({ children: [cell('Dizi'), cell('O(n)'), cell('O(log n) | sıralı')] }),
              new TableRow({ children: [cell('Hash tablosu (ortalama)', 2), cell('O(1)')] }),
            ],
          }),
          new Paragraph('A) Dizi'),
          new Paragraph('B) Hash'),
          new Paragraph('Cevap: A'),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export async function academicPdf() {
  const green = await pngSquare('#27ae60', 64);
  const font = path.resolve(__dirname, '../../node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
  return new Promise<Buffer>((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.font(font).fontSize(11);
    doc.text('Algoritmalar Sınavı (sentetik test belgesi)', 50, 50);
    doc.text('1. Aşağıdaki kod ne yazdırır? (10 puan)', 50, 80);
    doc.font('Courier').fontSize(10);
    doc.text('for i in range(3):', 50, 100);
    doc.text('    if i % 2 == 0:', 50, 114);
    doc.text('        print(i)', 50, 128);
    doc.font(font).fontSize(11);
    doc.text('A) 0 2', 50, 150);
    doc.text('B) 1', 50, 166);
    doc.text('Cevap: A', 50, 182);
    doc.text('2. Tabloya göre en hızlı arama hangisidir? (10 puan)', 50, 210);
    const row = (y: number, a: string, b: string, c: string) => {
      doc.text(a, 50, y);
      doc.text(b, 230, y);
      doc.text(c, 380, y);
    };
    row(230, 'Yapı', 'Ekleme', 'Arama');
    row(246, 'Dizi', 'O(n)', 'O(log n)');
    row(262, 'Hash', 'O(1)', 'O(1)');
    doc.text('A) Dizi', 50, 284);
    doc.text('B) Hash', 50, 300);
    doc.text('Cevap: B', 50, 316);
    doc.text('3. Şekildeki rengin adı nedir? (10 puan)', 50, 344);
    doc.image(green, 50, 362, { width: 64 });
    doc.text('A) Yeşil', 50, 436);
    doc.text('B) Mor', 50, 452);
    doc.text('Cevap: A', 50, 468);
    doc.end();
  });
}
