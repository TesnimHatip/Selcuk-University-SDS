/**
 * Writes sample upload files to <project>/samples for testing the exam wizard.
 *
 *   npm run samples
 */
import fs from 'fs';
import ExcelJS from 'exceljs';
import path from 'path';
import {
  buildSpreadsheet,
  classListSpreadsheet,
  encodeOpticalFile,
  formatOpticalLine,
  generateAnswerKeys,
  generateStudents,
  simulateSheets,
} from './sampleData';

const OUT_DIR = path.resolve(__dirname, '../../../samples');

function keyTable(keys: Record<string, string[]>) {
  return Object.entries(keys)
    .map(([code, answers]) => `Kitapçık ${code}: ${answers.map((a, i) => `${i + 1}-${a}`).join(' ')}`)
    .join('\n');
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const write = (name: string, data: Buffer | string) => {
    fs.writeFileSync(path.join(OUT_DIR, name), data);
    console.log(`  samples/${name}`);
  };

  const students = generateStudents(40);
  write('sinif-listesi.xlsx', await classListSpreadsheet(students));

  // 1 booklet, 20 questions
  const keys1 = generateAnswerKeys(1, 20, 101);
  write('optik-tek-kitapcik.txt', encodeOpticalFile(simulateSheets(students, keys1, 1).map((s) => formatOpticalLine(s))));

  // 2 booklets, 20 questions
  const keys2 = generateAnswerKeys(2, 20, 202);
  write('optik-iki-kitapcik.txt', encodeOpticalFile(simulateSheets(students, keys2, 2).map((s) => formatOpticalLine(s))));

  // 4 booklets, 25 questions
  const keys4 = generateAnswerKeys(4, 25, 404);
  write('optik-dort-kitapcik.txt', encodeOpticalFile(simulateSheets(students, keys4, 4).map((s) => formatOpticalLine(s))));

  // Problem cases on top of the 2-booklet exam
  const sheets = simulateSheets(students, keys2, 2);
  const lines = sheets
    // students 39 and 40 are absent
    .slice(0, 38)
    .map((s, i) => {
      if (i === 4) return { ...s, studentNumber: '0' + s.studentNumber }; // extra leading zero -> needs review
      if (i === 6) return { ...s, studentNumber: s.studentNumber.slice(0, -2) + '9' + s.studentNumber.slice(-1) }; // one-digit typo -> needs review
      if (i === 8) return { ...s, bookletType: ' ' }; // booklet not marked -> needs review
      return s;
    })
    .map((s) => formatOpticalLine(s));
  lines.push(formatOpticalLine({ ...sheets[10], answers: sheets[11].answers })); // second sheet with the same number -> conflict
  lines.push(formatOpticalLine({ studentNumber: '999999999', studentName: 'Listede Olmayan', bookletType: 'A', answers: sheets[0].answers }));
  lines.push('');
  lines.push('12345'); // malformed short line
  write('optik-sorunlu.txt', encodeOpticalFile(lines));

  // Class list with duplicate student numbers (must be rejected)
  const dup = [...students.slice(0, 10), students[3]];
  write('sinif-listesi-tekrarli.xlsx', await classListSpreadsheet(dup));

  // Project scores: one unknown student and one invalid score
  const projectRows: (string | number)[][] = students.slice(0, 30).map((s, i) => [s.studentNumber, 60 + ((i * 7) % 41)]);
  projectRows.push(['999999999', 80]);
  projectRows.push([students[31].studentNumber, 'yok']);
  write('proje-notlari.xlsx', await buildSpreadsheet(['Öğrenci No', 'Proje Notu'], projectRows, 'Proje Notları'));

  // Bologna catalogue import example (synthetic): course sheet + one outcome per row.
  const bologna = new ExcelJS.Workbook();
  const courseSheet = bologna.addWorksheet('Dersler');
  courseSheet.addRow(['Ders Kodu', 'Ders Adı', 'Bölüm', 'Yarıyıl', 'Zorunlu/Seçmeli', 'Kredi', 'AKTS', 'Teori', 'Uygulama', 'Öğretim Dili', 'Dersin Amacı', 'Dersin İçeriği', 'Ön Koşullar']);
  courseSheet.addRow(['BIL301', 'Veri Yapıları ve Algoritmalar', 'BM', 5, 'Zorunlu', 4, 7, 3, 2, 'Türkçe', 'Örnek amaç (sentetik)', 'Örnek içerik (sentetik)', 'BIL203']);
  courseSheet.addRow(['BIL465', 'Derin Öğrenme', 'BM', 7, 'Seçmeli', 3, 5, 3, 0, 'Türkçe', 'Örnek amaç (sentetik)', 'Örnek içerik (sentetik)', '']);
  const outcomeSheet = bologna.addWorksheet('Öğrenme Çıktıları');
  outcomeSheet.addRow(['Ders Kodu', 'Çıktı Kodu', 'Açıklama']);
  outcomeSheet.addRow(['BIL301', 'ÖÇ1', 'Temel veri yapılarını açıklar.']);
  outcomeSheet.addRow(['BIL301', 'ÖÇ2', 'Algoritma karmaşıklığını analiz eder.']);
  outcomeSheet.addRow(['BIL465', 'ÖÇ1', 'Sinir ağı modellerini açıklar.']);
  write('bologna-ornek.xlsx', Buffer.from(await bologna.xlsx.writeBuffer()));

  write(
    'CEVAP-ANAHTARLARI.txt',
    [
      'SDS örnek dosyaları - cevap anahtarları',
      '',
      'optik-tek-kitapcik.txt (1 kitapçık, 20 soru)',
      keyTable(keys1),
      '',
      'optik-iki-kitapcik.txt ve optik-sorunlu.txt (2 kitapçık, 20 soru)',
      keyTable(keys2),
      '',
      'optik-dort-kitapcik.txt (4 kitapçık, 25 soru)',
      keyTable(keys4),
      '',
      'optik-sorunlu.txt içeriği: 2 öğrenci sınava girmemiş, 1 numara başında sıfır, 1 numarada tek hane hatası,',
      '1 kitapçık türü boş, 1 numara iki kez okutulmuş (çakışma), 1 sınıf listesinde olmayan kayıt, 1 bozuk satır.',
      '',
    ].join('\r\n'),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
