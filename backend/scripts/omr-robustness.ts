/**
 * OMR robustness characterisation (synthetic images only — NOT real phone photos).
 *
 *   npx tsx scripts/omr-robustness.ts
 *
 * Renders filled SDS forms, applies distortions that occur in scans and photos,
 * reads them and reports per case: alignment, student number, answer accuracy
 * and — most important — "confident wrong" values (a wrong value that would NOT
 * be sent to the "Optik Okuma Kontrolü" review). A safe reader must keep that
 * number at 0: when it cannot read reliably, it must ask for review.
 */
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import { generateAnswerKeys, generateStudents, simulateSheets } from '../src/scripts/sampleData';
import { pdfPageScans } from '../src/services/files/pdfImages';
import { DEFAULT_OMR_LAYOUT as L, formSvg, readForm } from '../src/services/omr/omrService';

type Case = { name: string; make: (png: Buffer) => Promise<Buffer>; note?: string };

const W = L.width;
const H = L.height;
const onBackground = async (png: Buffer, scale: number, dx: number, dy: number) => {
  const inner = await sharp(png).resize(Math.round(W * scale), Math.round(H * scale)).toBuffer();
  return sharp({ create: { width: W, height: H, channels: 3, background: '#9c9c9c' } }).composite([{ input: inner, left: dx, top: dy }]).jpeg({ quality: 85 }).toBuffer();
};
const gradient = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#777"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#g)"/></svg>`);

const CASES: Case[] = [
  { name: 'Temiz PNG (150 dpi)', make: async (p) => p },
  { name: 'JPEG kalite 50', make: (p) => sharp(p).jpeg({ quality: 50 }).toBuffer() },
  { name: 'Düşük çözünürlük (%50, ~75 dpi)', make: (p) => sharp(p).resize(Math.round(W / 2)).jpeg({ quality: 80 }).toBuffer() },
  { name: 'Çok düşük çözünürlük (%30)', make: (p) => sharp(p).resize(Math.round(W * 0.3)).jpeg({ quality: 80 }).toBuffer() },
  { name: 'Yüksek çözünürlük (300 dpi)', make: (p) => sharp(p).resize(W * 2).jpeg({ quality: 85 }).toBuffer() },
  { name: 'Gri tonlamalı JPEG', make: (p) => sharp(p).grayscale().jpeg().toBuffer() },
  { name: 'Kenar boşluklu kadraj (%92, kaydırılmış)', make: (p) => onBackground(p, 0.92, 40, 60) },
  { name: 'Uzak çekim (%75, fon üzerinde)', make: (p) => onBackground(p, 0.75, 150, 220) },
  { name: '2° döndürme', make: (p) => sharp(p).rotate(2, { background: '#fff' }).jpeg().toBuffer() },
  { name: '5° döndürme', make: (p) => sharp(p).rotate(5, { background: '#fff' }).jpeg().toBuffer() },
  { name: '10° döndürme', make: (p) => sharp(p).rotate(10, { background: '#fff' }).jpeg().toBuffer() },
  { name: 'Yamukluk (hafif eğme, afin)', make: (p) => sharp(p).affine([1, 0.03, 0.02, 1], { background: '#fff' }).jpeg().toBuffer() },
  { name: 'Bulanıklık (sigma 1,5)', make: (p) => sharp(p).blur(1.5).jpeg().toBuffer() },
  { name: 'Güçlü bulanıklık (sigma 4)', make: (p) => sharp(p).blur(4).jpeg().toBuffer() },
  { name: 'Düzensiz ışık (köşeye doğru koyulaşan)', make: (p) => sharp(p).composite([{ input: gradient, blend: 'multiply' }]).jpeg().toBuffer() },
  { name: 'Yan çevrilmiş (90°, EXIF yok)', make: (p) => sharp(p).rotate(90).jpeg().toBuffer() },
  { name: 'Ters çevrilmiş (180°)', make: (p) => sharp(p).rotate(180).jpeg().toBuffer() },
  { name: 'Kırpılmış (bir köşe işareti dışarıda)', make: (p) => sharp(p).extract({ left: 0, top: 120, width: W, height: H - 120 }).jpeg().toBuffer() },
];

async function pdfWithImage(png: Buffer) {
  return new Promise<Buffer>((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0 });
    const c: Buffer[] = [];
    doc.on('data', (d: Buffer) => c.push(d));
    doc.on('end', () => resolve(Buffer.concat(c)));
    doc.image(png, 0, 0, { width: doc.page.width, height: doc.page.height });
    doc.end();
  });
}

async function main() {
  const students = generateStudents(12, 5, '2333150');
  const key = generateAnswerKeys(1, 40, 17).A;
  const sheets = simulateSheets(students, { A: key }, 3);
  const rows: string[][] = [];
  let unsafe = 0;
  for (const c of CASES) {
    let aligned = 0;
    let numberOk = 0;
    let ansOk = 0;
    let ansTotal = 0;
    let confidentWrong = 0;
    let review = 0;
    for (const s of sheets) {
      const answers = [...s.answers].map((ch) => (ch === ' ' ? '' : ch === '*' ? 'AB' : ch));
      const png = await sharp(Buffer.from(formSvg(L, { studentNumber: s.studentNumber, booklet: 'A', answers, questions: 40 }))).png().toBuffer();
      const r = await readForm(await c.make(png), L, 40);
      const needsReview = r.studentNumberStatus === 'BELIRSIZ' || r.flags.includes('BELIRSIZ') || r.bookletStatus === 'BELIRSIZ';
      if (!r.warnings.some((w) => w.includes('güvenilir biçimde bulunamadı'))) aligned++;
      if (needsReview) review++;
      if (r.studentNumber === s.studentNumber) numberOk++;
      else if (r.studentNumberStatus !== 'BELIRSIZ') confidentWrong++;
      for (let i = 0; i < 40; i++) {
        const exp = s.answers[i] === ' ' ? '' : s.answers[i];
        ansTotal++;
        if ((r.answers[i] ?? '') === exp) ansOk++;
        else if (r.flags[i] !== 'BELIRSIZ') confidentWrong++;
      }
    }
    unsafe += confidentWrong;
    rows.push([c.name, `${aligned}/${sheets.length}`, `${numberOk}/${sheets.length}`, `%${((ansOk / ansTotal) * 100).toFixed(1)}`, String(review), String(confidentWrong)]);
  }
  // PDF containers: PNG (Flate) page and JPEG (DCT) page, read through the same pdfjs path as the application.
  let pdfOk = 0;
  let pdfTotal = 0;
  for (const s of sheets.slice(0, 6)) {
    const answers = [...s.answers].map((ch) => (ch === ' ' ? '' : ch === '*' ? 'AB' : ch));
    const png = await sharp(Buffer.from(formSvg(L, { studentNumber: s.studentNumber, booklet: 'A', answers, questions: 40 }))).png().toBuffer();
    for (const inner of [png, await sharp(png).jpeg({ quality: 85 }).toBuffer()]) {
      const pages = await pdfPageScans(await pdfWithImage(inner));
      pdfTotal++;
      const r = pages[0] ? await readForm(pages[0].png, L, 40) : null;
      if (r && r.studentNumber === s.studentNumber && [...s.answers].every((c, i) => (r.answers[i] ?? '') === (c === ' ' ? '' : c))) pdfOk++;
    }
  }
  rows.push(['PDF içinde PNG (Flate) ve JPEG (DCT) sayfa', `${pdfOk}/${pdfTotal}`, `${pdfOk}/${pdfTotal}`, pdfOk === pdfTotal ? '%100.0' : 'eksik', '0', '0']);
  const heifInfo = sharp.format.heif?.input?.fileSuffix?.join(', ') ?? '-';
  const heic = `HEVC kod çözücü yok; sharp ${sharp.versions.sharp} / libheif ${sharp.versions.heif ?? '-'} yalnızca ${heifInfo} (AV1) okuyabiliyor, HEIC desteklenmiyor`;
  console.log('| Durum | Hizalandı | Öğrenci no doğru | Cevap doğruluğu | İncelemeye giden form | Kendinden emin YANLIŞ değer |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const r of rows) console.log(`| ${r.join(' | ')} |`);
  console.log(`\nHEIC/HEIF (iPhone varsayılanı): ${heic}. Uygulama yalnızca JPG/JPEG/PNG/PDF kabul eder.`);
  console.log('Vektörel (yalnızca çizim/metin) PDF: sayfa görüntüsü olmadığından açık hata mesajıyla reddedilir.');
  console.log(`\nToplam kendinden emin yanlış değer: ${unsafe}`);
  process.exit(0);
}
main();
