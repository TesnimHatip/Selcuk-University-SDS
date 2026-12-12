import { Types } from 'mongoose';
import { Course, type CourseDocument } from '../../models/Course';
import { ACTIVE_ASSIGNMENT, CourseInstructor } from '../../models/CourseInstructor';
import { Exam, type ExamDocument } from '../../models/Exam';
import { AcademicTerm, Department, Faculty, termLabel } from '../../models/Organization';
import { ImprovementAction } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { EXAM_STATUS, EXAM_TYPE_LABELS, ROLES, effectiveRole } from '../../utils/constants';
import { round2 } from '../../utils/text';
import { examLabel } from '../exams/examService';
import { isHeadOf } from '../scopeService';
import { getAssignment } from '../courseAccessService';
import { getTermEvaluation } from '../termEvaluationService';
import { buildExamAnalysis, type ExamAnalysis } from '../analysis/analysisService';
import { analysisOptionsFor } from '../analysis/outcomeService';
import { approvedEvaluation, SECTION_LABELS } from '../ai/evaluationService';
import { EVALUATION_SECTIONS } from '../../models/Phase4';

/**
 * One report model per report type. PDF, XLSX and DOCX are rendered from this
 * exact model, and the web preview shows the same model, so every value is
 * identical across formats. Statistics come from the shared analysis service.
 */

export const REPORT_TYPES = {
  SINAV_BASARI: 'Sınav Başarı Raporu',
  OGRENCI_PERFORMANS: 'Öğrenci Performans Raporu',
  SORU_ANALIZ: 'Soru Bazlı Analiz Raporu',
  OGRENME_CIKTISI: 'Öğrenme Çıktısı Raporu',
  DONEM_DEGERLENDIRME: 'Dönem Değerlendirme Raporu',
  IYILESTIRME: 'İyileştirme Raporu',
  BOLUM: 'Bölüm Raporu',
  FAKULTE: 'Fakülte Raporu',
  MUDEK: 'MÜDEK Değerlendirme Raporu',
} as const;
export type ReportType = keyof typeof REPORT_TYPES;
export const EXAM_REPORTS: ReportType[] = ['SINAV_BASARI', 'OGRENCI_PERFORMANS', 'SORU_ANALIZ', 'OGRENME_CIKTISI'];
export const COURSE_REPORTS: ReportType[] = ['DONEM_DEGERLENDIRME', 'IYILESTIRME', 'MUDEK'];

export type Cell = string | number | null;
export interface ReportSection {
  heading: string;
  paragraphs?: string[];
  kv?: [string, Cell][];
  table?: { columns: string[]; rows: Cell[][] };
}
export interface ReportModel {
  type: ReportType;
  title: string;
  header: [string, string][];
  anonymized: boolean;
  generatedAt: string;
  sections: ReportSection[];
  notes: string[];
}

export interface ReportScope {
  examId?: string;
  courseId?: string;
  departmentId?: string;
  facultyId?: string;
  termId?: string;
  anonymize?: boolean;
}

/** Turkish number formatting shared by all renderers and the web preview. */
export const fmt = (v: Cell): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toLocaleString('tr-TR', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return v;
};

// ------------------------------------------------------------------ access

type Access = 'FULL' | 'AGGREGATE';

/** Course staff see everything; the department head and Dekanlık see aggregates only (no student identities). */
async function courseAccess(user: UserDocument, course: CourseDocument): Promise<Access> {
  if (await getAssignment(user._id, course._id)) return 'FULL';
  if (effectiveRole(user.role) === ROLES.DEKANLIK) return 'AGGREGATE';
  if (course.department && (await isHeadOf(user._id, course.department))) return 'AGGREGATE';
  throw AppError.forbidden('Bu dersin raporlarına erişim yetkiniz bulunmuyor.', 'COURSE_ACCESS_DENIED');
}

async function departmentAccess(user: UserDocument, departmentId: string) {
  if (!Types.ObjectId.isValid(departmentId)) throw AppError.badRequest('Geçersiz bölüm.');
  if (effectiveRole(user.role) === ROLES.DEKANLIK) return;
  if (!(await isHeadOf(user._id, departmentId))) throw AppError.forbidden('Bu bölümün raporlarına erişim yetkiniz bulunmuyor.', 'DEPARTMENT_ACCESS_DENIED');
}

// ------------------------------------------------------------------ header

async function headerFor(course: CourseDocument | null, extra: { department?: unknown; faculty?: unknown; term?: unknown; assessment?: string }) {
  const departmentId = course?.department ?? extra.department ?? null;
  const department = departmentId ? await Department.findById(departmentId).lean() : null;
  const facultyId = department?.faculty ?? extra.faculty ?? null;
  const faculty = facultyId ? await Faculty.findById(facultyId).lean() : null;
  const termId = course?.term ?? extra.term ?? null;
  const term = termId ? await AcademicTerm.findById(termId).lean() : null;
  let instructors = '—';
  if (course) {
    const rows = await CourseInstructor.find({ course: course._id, ...ACTIVE_ASSIGNMENT }).populate<{ instructor: { name: string; surname: string; title?: string } }>('instructor', 'name surname title').lean();
    instructors =
      rows
        .sort((a, b) => (a.assignmentRole === 'SORUMLU' ? -1 : 1) - (b.assignmentRole === 'SORUMLU' ? -1 : 1))
        .map((r) => `${r.instructor.title ? `${r.instructor.title} ` : ''}${r.instructor.name} ${r.instructor.surname}${r.assignmentRole === 'YARDIMCI' ? ' (yardımcı)' : ''}`)
        .join(', ') || '—';
  }
  const h: [string, string][] = [
    ['Üniversite', 'Selçuk Üniversitesi'],
    ['Fakülte', faculty?.name ?? '—'],
    ['Bölüm', department?.name ?? '—'],
    ['Akademik Yıl', term?.academicYear ?? course?.academicYear ?? '—'],
    ['Dönem', term ? termLabel(term) : '—'],
  ];
  if (course) h.push(['Ders', `${course.courseCode} — ${course.courseName}`], ['Öğretim Elemanı', instructors]);
  if (extra.assessment) h.push(['Değerlendirme Türü', extra.assessment]);
  h.push(['Rapor Tarihi', new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })]);
  return h;
}

const assessmentOf = (exam: ExamDocument) =>
  `${examLabel(exam)} (${{ MULTIPLE_CHOICE: 'Çoktan seçmeli', OPEN_ENDED: 'Açık uçlu', MIXED: 'Karma' }[exam.evaluationType]})`;

// ------------------------------------------------------------------ exam-level sections (shared with the web analysis)

function classSection(a: ExamAnalysis): ReportSection {
  const c = a.classLevel;
  return {
    heading: 'Sınıf Düzeyi Sonuçlar',
    kv: [
      ['Sınıf listesindeki öğrenci', c.enrolled],
      ['Sınava giren öğrenci', c.attended],
      [c.absentLabel === 'Optik kaydı yok' ? 'Optik kaydı olmayan öğrenci' : 'Sınava girmeyen öğrenci', c.absent],
      ['Katılım oranı (%)', c.participationRate],
      ['Maksimum puan', c.maxScore],
      ['Ortalama', c.mean],
      ['Medyan', c.median],
      ['Standart sapma', c.standardDeviation],
      ['En düşük puan', c.min],
      ['En yüksek puan', c.max],
      ['Geçme notu (%)', c.passingScore],
      ['Geçen öğrenci', c.passCount],
      ['Geçme oranı (%)', c.passingRate],
    ],
  };
}

function distributionSections(a: ExamAnalysis): ReportSection[] {
  return [
    { heading: 'Başarı Dağılımı (puanın maksimuma oranı, %)', table: { columns: ['Aralık', 'Öğrenci'], rows: a.classLevel.distribution.map((d) => [d.range, d.count]) } },
    { heading: 'Harf Notu Dağılımı (sınav puanına göre)', table: { columns: ['Harf', 'Öğrenci'], rows: a.classLevel.letterDistribution.map((d) => [d.letter, d.count]) } },
  ];
}

function questionSection(a: ExamAnalysis): ReportSection {
  return {
    heading: 'Soru Bazlı Analiz',
    table: {
      columns: ['Soru', 'Tür', 'Doğru %', 'Yanlış %', 'Boş %', 'Geçersiz %', 'Ort. Puan', 'Maks.', 'Güçlük (p)', 'Ayırt Edicilik (D)', 'Öğrenme Çıktıları'],
      rows: a.questions.map((q) => [
        q.question,
        q.cancelled ? 'İptal' : q.type === 'ACIK_UCLU' ? 'Açık uçlu' : 'Çoktan seçmeli',
        q.correctPct,
        q.wrongPct,
        q.blankPct,
        q.invalidPct,
        q.avgEarned,
        q.maxPoints,
        q.difficulty,
        q.discrimination ?? (q.discriminationNote ? 'Yetersiz Veri' : null),
        q.outcomes.map((o) => `${o.outcome} (${fmt(round2(o.weight * 100))}%${o.relation === 'IKINCIL' ? ', ikincil' : ''})`).join(', ') || null,
      ]),
    },
  };
}

function outcomeSections(a: ExamAnalysis): ReportSection[] {
  return [
    {
      heading: 'Öğrenme Çıktısı Başarısı',
      table: {
        columns: ['Kod', 'Açıklama', 'Soru sayısı', 'Ayrılan maks. puan', 'Ort. kazanılan', 'Başarı %', 'Kapsam', 'Eşik %', 'Durum'],
        rows: a.outcomes.map((o) => [o.code, o.description, o.questionCount, o.availableMax, o.avgEarned, o.achievementPct, o.coverageLabel, o.threshold, o.statusLabel]),
      },
    },
    {
      heading: 'Çıktılara Katkı Veren Sorular (izlenebilirlik)',
      table: {
        columns: ['Çıktı', 'Soru', 'İlişki', 'Pay', 'Soru maks. puanı', 'Çıktıya ayrılan puan'],
        rows: a.outcomes.flatMap((o) => o.questions.map((q) => [o.code, q.question, q.relation === 'IKINCIL' ? 'İkincil' : 'Birincil', round2(q.weight), q.maxPoints, q.allocatedMax])),
      },
      paragraphs: [`Kontrol: çıktıya bağlı soruların toplam puanı ${fmt(a.allocationCheck.mappedQuestionPoints)}, çıktılara dağıtılan toplam puan ${fmt(a.allocationCheck.allocatedPoints)} (eşit olmalıdır; aynı puan iki kez sayılmaz).`],
    },
  ];
}

async function evaluationSection(examId: unknown): Promise<ReportSection | null> {
  const ev = await approvedEvaluation(examId);
  if (!ev) return null;
  const label = { ONAYLANDI: 'Yapay zekâ önerisi öğretim elemanınca kabul edildi', DUZENLENDI: 'Yapay zekâ önerisi öğretim elemanınca düzenlendi', KENDI_DEGERLENDIRMESI: 'Öğretim elemanının kendi değerlendirmesi' }[ev.status as 'ONAYLANDI'];
  return {
    heading: 'Akademik Değerlendirme',
    paragraphs: [
      `(${label}${ev.model ? `; model: ${ev.model}` : ''})`,
      ...EVALUATION_SECTIONS.filter((s) => ev.finalText?.[s]).map((s) => `${SECTION_LABELS[s]}: ${ev.finalText[s]}`),
    ],
  };
}

const methodsSection = (a: ExamAnalysis): ReportSection => ({ heading: 'Hesaplama Yöntemleri', paragraphs: Object.values(a.methods) });

// ------------------------------------------------------------------ builders

async function examReport(user: UserDocument, type: ReportType, scope: ReportScope): Promise<ReportModel> {
  if (!scope.examId || !Types.ObjectId.isValid(scope.examId)) throw AppError.badRequest('Sınav seçilmelidir.');
  const exam = await Exam.findById(scope.examId);
  if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  const course = await Course.findById(exam.course);
  if (!course) throw AppError.notFound('Ders bulunamadı.');
  const access = await courseAccess(user, course);
  if (type === 'OGRENCI_PERFORMANS' && access !== 'FULL' && !scope.anonymize) {
    throw AppError.forbidden('Öğrenci kimlikleri yalnızca dersin öğretim elemanlarına gösterilir. Anonim rapor seçin.', 'STUDENT_DATA_DENIED');
  }
  const anonymized = access !== 'FULL' || !!scope.anonymize;
  const a = buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
  const sections: ReportSection[] = [];
  const notes: string[] = [];
  if (exam.status !== EXAM_STATUS.COMPLETED) notes.push('Sınav değerlendirmesi henüz tamamlanmadı; değerler değişebilir.');
  if (a.mappingMissingBooklets.length) notes.push(`Kitapçık soru eşlemesi eksik (${a.mappingMissingBooklets.join(', ')}). Soru ve öğrenme çıktısı analizi KISMİDİR: ${a.coverage.label} analiz edildi; sonuçlar tüm sınıf için genellenemez. Öğrenci puanları eşlemeden etkilenmez.`);

  if (type === 'SINAV_BASARI') {
    sections.push(classSection(a), ...distributionSections(a));
    sections.push({ heading: 'Öğrenme Çıktısı Özeti', table: { columns: ['Kod', 'Başarı %', 'Kapsam', 'Durum'], rows: a.outcomes.map((o) => [o.code, o.achievementPct, o.coverageLabel, o.statusLabel]) } });
    const ev = await evaluationSection(exam._id);
    if (ev) sections.push(ev);
  } else if (type === 'SORU_ANALIZ') {
    sections.push(questionSection(a));
    const opt = a.questions.filter((q) => q.type !== 'ACIK_UCLU');
    if (opt.length) {
      sections.push({
        heading: 'Şık Dağılımı (öğrenci sayısı)',
        table: { columns: ['Soru', 'Doğru cevap', 'A', 'B', 'C', 'D', 'E', 'Boş', 'Geçersiz'], rows: opt.map((q) => [q.question, [...new Set((q.correctAnswers ?? []).flatMap((c) => c?.accepted ?? []))].join('/') || null, ...['A', 'B', 'C', 'D', 'E', 'BOŞ', 'GEÇERSİZ'].map((k) => (q.optionDistribution as Record<string, number> | undefined)?.[k] ?? 0)]) },
      });
    }
    const open = a.questions.filter((q) => q.type === 'ACIK_UCLU');
    if (open.length) {
      sections.push({ heading: 'Açık Uçlu Sorular', table: { columns: ['Soru', 'Maks. puan', 'Ort. puan', 'Puanlanan öğrenci', 'Eksik puanlama'], rows: open.map((q) => [q.question, q.maxPoints, q.avgEarned, q.n, q.missingScores ?? 0]) } });
      sections.push({
        heading: 'Açık Uçlu Puan Dağılımı (maksimuma oranla, öğrenci sayısı)',
        table: { columns: ['Soru', ...(open[0].scoreDistribution ?? []).map((b) => b.range)], rows: open.map((q) => [q.question, ...(q.scoreDistribution ?? []).map((b) => b.count)]) },
      });
    }
    sections.push(methodsSection(a));
  } else if (type === 'OGRENME_CIKTISI') {
    sections.push(...outcomeSections(a), methodsSection(a));
  } else if (type === 'OGRENCI_PERFORMANS') {
    const outcomeCodes = a.outcomes.map((o) => o.code);
    const rows = a.students
      .slice()
      .sort((x, y) => x.studentNumber.localeCompare(y.studentNumber, 'tr'))
      .map((s, i) => [
        anonymized ? `Öğrenci ${i + 1}` : s.studentNumber,
        anonymized ? null : s.fullName,
        s.attendanceLabel,
        s.bookletType ?? null,
        s.rawScore,
        s.bonus || null,
        s.manualScore,
        s.finalScore,
        ...outcomeCodes.map((c) => s.outcomes.find((o) => o.code === c)?.achievementPct ?? null),
      ]);
    sections.push({ heading: 'Öğrenci Sonuçları', table: { columns: [anonymized ? 'Öğrenci' : 'Numara', 'Ad Soyad', 'Durum', 'Kitapçık', 'Ham puan', 'Bonus', 'Elle verilen', 'Sınav puanı', ...outcomeCodes.map((c) => `${c} %`)], rows } });
    if (anonymized) notes.push('Öğrenci kimlikleri bu raporda gizlenmiştir (KVKK).');
    const rep = a.representatives;
    if (!anonymized) {
      const name = (id: string | null) => (id ? a.students.find((s) => s.studentId === id) : null);
      sections.push({
        heading: 'Temsili Sınav Kâğıtları',
        table: { columns: ['Düzey', 'Numara', 'Ad Soyad', 'Puan'], rows: (['yuksek', 'orta', 'dusuk'] as const).map((k) => [{ yuksek: 'Yüksek', orta: 'Orta', dusuk: 'Düşük' }[k], name(rep[k])?.studentNumber ?? null, name(rep[k])?.fullName ?? null, name(rep[k])?.finalScore ?? null]) },
        paragraphs: [a.methods.representative],
      });
    }
  }
  return {
    type,
    title: REPORT_TYPES[type],
    header: await headerFor(course, { assessment: assessmentOf(exam) }),
    anonymized,
    generatedAt: new Date().toISOString(),
    sections,
    notes,
  };
}

/** Outcome achievement of an offering across its completed exams (weighted by allocated points × students). */
export async function offeringOutcomes(course: CourseDocument) {
  const exams = await Exam.find({ course: course._id, status: EXAM_STATUS.COMPLETED });
  const acc = new Map<string, { description: string; earned: number; available: number; exams: string[]; students: number; partial: boolean }>();
  const perExam: { exam: string; examId: Types.ObjectId; analysis: ExamAnalysis }[] = [];
  for (const exam of exams) {
    const a = buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
    perExam.push({ exam: examLabel(exam), examId: exam._id, analysis: a });
    for (const o of a.outcomes) {
      if (o.achievementPct === null || o.status === 'OLCULMEDI') continue;
      const r = acc.get(o.code) ?? { description: o.description, earned: 0, available: 0, exams: [], students: 0, partial: false };
      if (o.partial) r.partial = true;
      r.earned += (o.avgEarned ?? 0) * o.students;
      r.available += o.availableMax * o.students;
      r.exams.push(o.partial ? `${examLabel(exam)} (kısmi: ${o.coverageLabel})` : examLabel(exam));
      r.students = Math.max(r.students, o.students);
      acc.set(o.code, r);
    }
  }
  const threshold = perExam[0]?.analysis.thresholds.outcomeThreshold ?? 60;
  return {
    threshold,
    perExam,
    // earned/available: student-weighted points (used for program-outcome contributions without double counting)
    outcomes: [...acc.entries()].map(([code, r]) => ({ code, description: r.description, achievementPct: r.available ? round2((r.earned / r.available) * 100) : null, exams: r.exams, students: r.students, partial: r.partial, earned: round2(r.earned), available: round2(r.available) })),
  };
}

async function courseReport(user: UserDocument, type: ReportType, scope: ReportScope): Promise<ReportModel> {
  if (!scope.courseId || !Types.ObjectId.isValid(scope.courseId)) throw AppError.badRequest('Ders seçilmelidir.');
  const course = await Course.findById(scope.courseId);
  if (!course) throw AppError.notFound('Ders bulunamadı.');
  const access = await courseAccess(user, course);
  const anonymized = access !== 'FULL' || !!scope.anonymize;
  const sections: ReportSection[] = [];
  const notes: string[] = [];

  if (type === 'DONEM_DEGERLENDIRME') {
    const { finalized, preview, stale } = await getTermEvaluation(course);
    const results = (finalized?.results ?? preview.results) as typeof preview.results;
    const policy = finalized ? (finalized.policy as unknown as typeof preview.policy) : preview.policy;
    notes.push(finalized ? `Kesinleşmiş dönem sonu sonuçları (${new Date(finalized.finalizedAt).toLocaleDateString('tr-TR')}).${stale ? ' Kesinleştirmeden sonra sınav kayıtları değişti; resmi değerler kesinleşmiş anlık görüntüdür.' : ''}` : preview.preliminary ? 'ÖN DEĞERLENDİRME — KESİNLEŞMEDİ: planlanan bileşenlerden en az biri (ör. final) için tamamlanmış sınav yok; eksik bileşen 0 sayıldığından değerler dönem notu değildir.' : 'Dönem sonu notları henüz kesinleştirilmedi; değerler önizlemedir.');
    if (!finalized && preview.issues.length) notes.push(...preview.issues);
    sections.push({
      heading: 'Değerlendirme Kuralı',
      kv: [
        ...policy.components.map((c) => [`${EXAM_TYPE_LABELS[c.examType]} ağırlığı (%)`, c.weight] as [string, Cell]),
        ['Bütünleme finalin yerine geçer', policy.makeupReplacesFinal ? 'Evet' : 'Hayır'],
        ['Geçme notu', policy.passingScore],
        ['Final/Bütünleme alt sınırı', policy.minFinalScore],
      ],
    });
    const scored = results.filter((r) => r.termScore !== null);
    const passed = scored.filter((r) => r.passed).length;
    const scores = scored.map((r) => r.termScore as number);
    const mean = scores.length ? round2(scores.reduce((x, y) => x + y, 0) / scores.length) : null;
    sections.push({ heading: 'Dönem Özeti', kv: [['Öğrenci', results.length], ['Notu hesaplanan', scored.length], ['Dönem ortalaması', mean], ['Geçen', passed], ['Geçme oranı (%)', scored.length ? round2((passed / scored.length) * 100) : null]] });
    const letters = new Map<string, number>(policy.letterGrades.map((l) => [l.letter, 0]));
    for (const r of results) if (r.letter) letters.set(r.letter, (letters.get(r.letter) ?? 0) + 1);
    sections.push({ heading: 'Harf Notu Dağılımı', table: { columns: ['Harf', 'Öğrenci'], rows: [...letters.entries()] } });
    const comps = policy.components.map((c) => c.examType);
    sections.push({
      heading: 'Öğrenci Dönem Sonuçları',
      table: {
        columns: [anonymized ? 'Öğrenci' : 'Numara', 'Ad Soyad', ...comps.map((c) => `${EXAM_TYPE_LABELS[c]} %`), 'Dönem notu', 'Harf', 'Durum'],
        rows: results.map((r, i) => [
          anonymized ? `Öğrenci ${i + 1}` : r.studentNumber,
          anonymized ? null : r.fullName,
          ...comps.map((c) => r.components.find((x) => x.examType === c)?.score ?? null),
          r.termScore,
          r.letter,
          r.passed === null ? null : r.passed ? 'Geçti' : 'Kaldı',
        ]),
      },
    });
  } else if (type === 'IYILESTIRME' || type === 'MUDEK') {
    const filter = course.courseDefinition ? { courseDefinition: course.courseDefinition } : { courseCode: course.courseCode };
    const actions = await ImprovementAction.find(filter).populate<{ sourceTerm: { academicYear: string; season: 'GUZ' | 'BAHAR' } | null; targetTerm: { academicYear: string; season: 'GUZ' | 'BAHAR' } | null }>('sourceTerm targetTerm', 'academicYear season').sort({ createdAt: -1 }).lean();
    const statusTr = { PLANLANDI: 'Planlandı', UYGULANIYOR: 'Uygulanıyor', TAMAMLANDI: 'Tamamlandı', IPTAL: 'İptal' };
    if (type === 'MUDEK') {
      const o = await offeringOutcomes(course);
      sections.push({
        heading: 'Öğrenme Çıktılarının Ölçülmesi (dönem içi tamamlanan sınavlar)',
        table: { columns: ['Kod', 'Açıklama', 'Başarı %', `Eşik %`, 'Durum', 'Ölçüldüğü sınavlar'], rows: o.outcomes.map((x) => [x.code, x.description, x.achievementPct, o.threshold, x.achievementPct === null ? 'Yetersiz Veri' : x.partial ? 'Kısmi Analiz' : x.achievementPct >= o.threshold ? 'Ulaşıldı' : 'Ulaşılmadı', x.exams.join(', ')]) },
        paragraphs: ['Dönem başarısı, her sınavda çıktıya ayrılan puan × öğrenci sayısı ağırlığıyla hesaplanır (aynı soru puanı iki kez sayılmaz).'],
      });
      for (const e of o.perExam) {
        const ev = await evaluationSection(e.examId);
        if (ev) sections.push({ ...ev, heading: `Akademik Değerlendirme — ${e.exam}` });
      }
      // Optional program-outcome section (only when the department has approved definitions and shares).
      const { offeringContributions } = await import('../programOutcomeService');
      const pc = await offeringContributions(course);
      if (pc.available) {
        sections.push({
          heading: 'Program Çıktılarına Katkı (isteğe bağlı)',
          table: { columns: ['PÇ', 'Açıklama', 'Katkı veren ÖÇ (pay)', 'Başarı %', 'Durum'], rows: pc.outcomes.map((p) => [p.code, p.description, p.contributors.join(', ') || null, p.achievementPct, p.statusLabel]) },
          paragraphs: [
            `Kaynak: bölüm başkanının onayladığı ÖÇ→PÇ eşleştirmesi sürüm ${pc.mapVersion} (Bologna v${pc.definitionVersion}, PÇ v${pc.programOutcomeSetVersion}). Her ÖÇ’nün ölçülen puanı paylara bölünür; toplam ölçülen puan ${fmt(pc.check.measuredPoints)}, PÇ’lere dağıtılan puan ${fmt(pc.check.allocatedPoints)} (eşit olmalıdır; çift sayım yok).`,
            ...(pc.unmappedCourseOutcomes.length ? [`PÇ ile eşleştirilmemiş ölçülen ÖÇ: ${pc.unmappedCourseOutcomes.join(', ')}.`] : []),
          ],
        });
      } else {
        notes.push(`Program çıktısı bölümü yok: ${pc.reason}`);
      }
    }
    const rows = actions.filter((a) => type === 'IYILESTIRME' || a.status !== 'IPTAL');
    sections.push({
      heading: type === 'MUDEK' ? 'Sürekli İyileştirme Kayıtları' : 'İyileştirme Eylemleri',
      table: {
        columns: ['Kaynak dönem', 'Çıktı', 'Tespit edilen sorun', 'Kanıt', 'Planlanan eylem', 'Sorumlu', 'Hedef dönem', 'Durum', 'İzleme sonucu'],
        rows: rows.map((a) => [
          a.sourceTerm ? termLabel(a.sourceTerm) : null,
          a.outcomeCode ?? null,
          a.issue,
          a.evidence?.text ?? null,
          a.plannedAction,
          a.responsible,
          a.targetTerm ? termLabel(a.targetTerm) : null,
          statusTr[a.status],
          a.followUp ? `${a.followUp.result}${a.followUp.comparable ? '' : ' (karşılaştırılabilir değil)'}` : null,
        ]),
      },
    });
    if (!rows.length) notes.push('Kayıtlı iyileştirme eylemi yok.');
  }
  return { type, title: REPORT_TYPES[type], header: await headerFor(course, {}), anonymized, generatedAt: new Date().toISOString(), sections, notes };
}

/** Summary of the offerings of one department in one term (aggregates only). */
export async function departmentSummary(departmentId: Types.ObjectId | string, termId?: string) {
  const filter: Record<string, unknown> = { department: departmentId };
  if (termId) filter.term = termId;
  const courses = await Course.find(filter).sort({ courseCode: 1 });
  const rows = [];
  for (const c of courses) {
    const { finalized, preview } = await getTermEvaluation(c);
    const res = (finalized?.results ?? preview.results).filter((r) => r.termScore !== null);
    const mean = res.length ? round2(res.reduce((s, r) => s + (r.termScore as number), 0) / res.length) : null;
    const passing = res.length ? round2((res.filter((r) => r.passed).length / res.length) * 100) : null;
    const o = await offeringOutcomes(c);
    rows.push({
      course: c,
      students: res.length,
      mean,
      passing,
      finalized: !!finalized,
      preliminary: !finalized && !!preview.preliminary,
      outcomes: o.outcomes.length,
      outcomesBelow: o.outcomes.filter((x) => x.achievementPct !== null && !x.partial && x.achievementPct < o.threshold).length,
      exams: o.perExam.length,
    });
  }
  return rows;
}

async function departmentReport(user: UserDocument, scope: ReportScope): Promise<ReportModel> {
  await departmentAccess(user, scope.departmentId ?? '');
  const rows = await departmentSummary(scope.departmentId!, scope.termId);
  const statusTr = { AKTIF: 'Aktif', PASIF: 'Pasif' } as Record<string, string>;
  return {
    type: 'BOLUM',
    title: REPORT_TYPES.BOLUM,
    header: await headerFor(null, { department: scope.departmentId, term: scope.termId }),
    anonymized: true,
    generatedAt: new Date().toISOString(),
    sections: [
      {
        heading: 'Ders Bazında Özet',
        table: {
          columns: ['Ders kodu', 'Ders adı', 'Durum', 'Tamamlanan sınav', 'Notu hesaplanan öğrenci', 'Dönem ortalaması', 'Geçme oranı (%)', 'Kesinleşti', 'Eşik altı çıktı / ölçülen'],
          rows: rows.map((r) => [r.course.courseCode, r.course.courseName, statusTr[r.course.offeringStatus] ?? r.course.offeringStatus, r.exams, r.students, r.mean, r.passing, r.finalized ? 'Evet' : r.preliminary ? 'Ön değerlendirme' : 'Hayır', `${r.outcomesBelow} / ${r.outcomes}`]),
        },
      },
      {
        heading: 'Bölüm Özeti',
        kv: [
          ['Ders sayısı', rows.length],
          ['Aktif ders', rows.filter((r) => r.course.offeringStatus === 'AKTIF').length],
          ['Toplam öğrenci (dönem notu hesaplanan)', rows.reduce((s, r) => s + r.students, 0)],
          ['Ağırlıklı dönem ortalaması', weightedMean(rows.map((r) => [r.mean, r.students]))],
        ],
      },
    ],
    notes: ['Bu rapor yalnızca toplu bilgileri içerir; öğrenci kimlikleri yoktur.', ...(scope.termId ? [] : ['Dönem seçilmediği için bölümün tüm ders kayıtları listelenmiştir.'])],
  };
}

const weightedMean = (pairs: [number | null, number][]) => {
  const valid = pairs.filter((p): p is [number, number] => p[0] !== null && p[1] > 0);
  const n = valid.reduce((s, p) => s + p[1], 0);
  return n ? round2(valid.reduce((s, p) => s + p[0] * p[1], 0) / n) : null;
};

async function facultyReport(user: UserDocument, scope: ReportScope): Promise<ReportModel> {
  if (effectiveRole(user.role) !== ROLES.DEKANLIK) throw AppError.forbidden('Fakülte raporu yalnızca Dekanlık tarafından alınabilir.');
  if (!scope.facultyId || !Types.ObjectId.isValid(scope.facultyId)) throw AppError.badRequest('Fakülte seçilmelidir.');
  const departments = await Department.find({ faculty: scope.facultyId }).sort({ name: 1 });
  const rows: Cell[][] = [];
  const pairs: [number | null, number][] = [];
  for (const d of departments) {
    const s = await departmentSummary(d._id, scope.termId);
    const students = s.reduce((x, r) => x + r.students, 0);
    const mean = weightedMean(s.map((r) => [r.mean, r.students]));
    const passing = weightedMean(s.map((r) => [r.passing, r.students]));
    pairs.push([mean, students]);
    rows.push([d.code, d.name, s.length, s.filter((r) => r.course.offeringStatus === 'AKTIF').length, students, mean, passing, s.reduce((x, r) => x + r.outcomesBelow, 0)]);
  }
  return {
    type: 'FAKULTE',
    title: REPORT_TYPES.FAKULTE,
    header: await headerFor(null, { faculty: scope.facultyId, term: scope.termId }),
    anonymized: true,
    generatedAt: new Date().toISOString(),
    sections: [
      { heading: 'Bölüm Bazında Özet', table: { columns: ['Kod', 'Bölüm', 'Ders', 'Aktif ders', 'Öğrenci', 'Ağırlıklı ortalama', 'Geçme oranı (%)', 'Eşik altı çıktı'], rows } },
      { heading: 'Fakülte Özeti', kv: [['Bölüm sayısı', departments.length], ['Ağırlıklı ortalama', weightedMean(pairs)]] },
    ],
    notes: ['Bu rapor yalnızca toplu bilgileri içerir; öğrenci kimlikleri yoktur.', 'Ortalamalar, dönem notu hesaplanan öğrenci sayısıyla ağırlıklandırılmıştır.'],
  };
}

export async function buildReport(user: UserDocument, type: ReportType, scope: ReportScope): Promise<ReportModel> {
  if (!(type in REPORT_TYPES)) throw AppError.badRequest('Geçersiz rapor türü.');
  if (EXAM_REPORTS.includes(type)) return examReport(user, type, scope);
  if (COURSE_REPORTS.includes(type)) return courseReport(user, type, scope);
  if (type === 'BOLUM') return departmentReport(user, scope);
  return facultyReport(user, scope);
}
