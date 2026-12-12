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
import { facultyIdOf, isHeadOf, requireFaculty } from '../scopeService';
import { getAssignment } from '../courseAccessService';
import { getTermEvaluation } from '../termEvaluationService';
import { buildExamAnalysis, type ExamAnalysis, type RepresentativeCounts } from '../analysis/analysisService';
import { PAPER_GROUP_LABELS, paperShapes, representativePapers, shapesToSvg, type PaperModel } from '../analysis/paperService';
import { AnswerKeyVersion } from '../../models/History';
import type { ISubmissionSummary } from '../../models/ReportSubmission';
import { analysisOptionsFor } from '../analysis/outcomeService';
import { approvedEvaluation, SECTION_LABELS } from '../ai/evaluationService';
import { EVALUATION_SECTIONS } from '../../models/Phase4';

/**
 * One report model per report type. PDF, XLSX and DOCX are rendered from this
 * exact model, and the web preview shows the same model, so every value is
 * identical across formats. Statistics come from the shared analysis service.
 */

export const REPORT_TYPES = {
  SINAV_DEGERLENDIRME: 'Sınav Değerlendirme Raporu',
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
export const EXAM_REPORTS: ReportType[] = ['SINAV_DEGERLENDIRME', 'SINAV_BASARI', 'OGRENCI_PERFORMANS', 'SORU_ANALIZ', 'OGRENME_CIKTISI'];
export const COURSE_REPORTS: ReportType[] = ['DONEM_DEGERLENDIRME', 'IYILESTIRME', 'MUDEK'];

export type Cell = string | number | null;
export interface ReportSection {
  heading: string;
  paragraphs?: string[];
  kv?: [string, Cell][];
  table?: { columns: string[]; rows: Cell[][] };
  /** Optical sheets with the result drawn on them (data only; every format draws the same sheet). */
  papers?: (PaperModel & { svg?: string })[];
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
  /** Representative papers per group in exam reports. */
  papers?: RepresentativeCounts;
}

/** Turkish number formatting shared by all renderers and the web preview. */
export const fmt = (v: Cell): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toLocaleString('tr-TR', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return v;
};

// ------------------------------------------------------------------ access

/**
 * Live course reports are for the course team only. The department head reads the versions that the
 * instructor sent ("Bölüm Başkanlığına Gönder", see submissionService); Dekanlık sees department
 * totals of those reports. Neither role opens a course's current data.
 */
async function assertCourseTeam(user: UserDocument, course: CourseDocument): Promise<void> {
  if (await getAssignment(user._id, course._id)) return;
  throw AppError.forbidden('Ders raporları yalnızca dersin öğretim elemanlarına açıktır. Bölüm Başkanlığı, raporu öğretim elemanı gönderdikten sonra görür.', 'COURSE_ACCESS_DENIED');
}

async function departmentAccess(user: UserDocument, departmentId: string) {
  if (!Types.ObjectId.isValid(departmentId)) throw AppError.badRequest('Geçersiz bölüm.');
  if (await isHeadOf(user._id, departmentId)) return;
  if (effectiveRole(user.role) === ROLES.DEKANLIK) {
    const d = await Department.findById(departmentId).select('faculty').lean();
    if (d && (await facultyIdOf(user))?.equals(d.faculty)) return;
  }
  throw AppError.forbidden('Bu bölümün raporlarına erişim yetkiniz bulunmuyor.', 'DEPARTMENT_ACCESS_DENIED');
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
      ['Kalan öğrenci', c.graded - c.passCount],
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

async function evaluationSection(examId: Types.ObjectId | string): Promise<ReportSection | null> {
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

/** Improvement actions recorded for this offering (formerly a separate "Sürekli İyileştirme" report). */
async function improvementSection(course: CourseDocument): Promise<ReportSection | null> {
  const actions = await ImprovementAction.find({ sourceOffering: course._id, status: { $ne: 'IPTAL' } }).sort({ createdAt: -1 }).lean();
  if (!actions.length) return null;
  const statusTr = { PLANLANDI: 'Planlandı', UYGULANIYOR: 'Uygulanıyor', TAMAMLANDI: 'Tamamlandı', IPTAL: 'İptal' };
  return {
    heading: 'İyileştirme Önerileri ve Eylemleri',
    table: { columns: ['Çıktı', 'Tespit', 'Planlanan eylem', 'Sorumlu', 'Durum', 'Sonuç'], rows: actions.map((x) => [x.outcomeCode ?? null, x.issue, x.plannedAction, x.responsible, statusTr[x.status], x.followUp?.result ?? null]) },
  };
}

/** Approval and traceability data of the exam. */
async function recordSection(exam: ExamDocument): Promise<ReportSection> {
  const key = await AnswerKeyVersion.findOne({ exam: exam._id }).sort({ version: -1 }).lean();
  const source = { MANUEL: 'Elle giriş', OPTIK_ADAY: 'Optik cevap anahtarı kaydı', BELGE_ONAYLI: 'Soru kitapçığından okundu, öğretim elemanı onayladı', AI_ONAYLI: 'Yapay zekâ destekli belge okuma, öğretim elemanı onayladı', GERI_ALMA: 'Önceki sürüme dönüş', KITAPCIK_ESLEME: 'Kitapçık eşlemesi' };
  const when = (d?: Date | null) => (d ? new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : null);
  return {
    heading: 'Onay ve Kayıt Bilgileri',
    kv: [
      ['Cevap anahtarı sürümü', key ? `${key.version} (${when(key.createdAt)}, ${key.createdByName})` : null],
      ['Cevap anahtarı kaynağı', key ? source[key.source] : null],
      ['Kitapçık sayısı', exam.bookletCount],
      ['İptal edilen sorular', exam.cancelledQuestions.length ? exam.cancelledQuestions.join(', ') : 'Yok'],
      ['Optik okuma kaynağı', exam.opticalSource === 'AI_SCAN' ? 'Taranmış optik form' : exam.opticalSource === 'TXT_FILE' ? 'Optik okuyucu dosyası' : 'Kullanılmadı'],
      ['Elle düzenlenen puan', exam.studentResults.filter((s) => s.manualScore !== null).length],
      ['Değerlendirmenin tamamlanması', when(exam.completedAt)],
    ],
  };
}

function paperSection(exam: ExamDocument, course: CourseDocument, counts: RepresentativeCounts, anonymized: boolean, method: string): ReportSection | null {
  const { papers } = representativePapers(exam, course, counts, anonymized);
  if (!papers.length) return null;
  return {
    heading: 'Temsili Sınav Kâğıtları',
    paragraphs: [method],
    table: {
      columns: ['Grup', anonymized ? 'Öğrenci' : 'Numara', 'Ad Soyad', 'Kitapçık', 'Doğru', 'Yanlış', 'Boş', 'Puan'],
      rows: papers.map((p) => [PAPER_GROUP_LABELS[p.group], anonymized ? p.fullName : p.studentNumber, anonymized ? null : p.fullName, p.booklet, p.correct, p.wrong + p.invalid, p.blank, p.score]),
    },
    papers,
  };
}

/** Adds the drawn sheets for the browser preview. */
export function withPaperImages(m: ReportModel): ReportModel {
  return { ...m, sections: m.sections.map((s) => (s.papers ? { ...s, papers: s.papers.map((p) => ({ ...p, svg: shapesToSvg(paperShapes(p)) })) } : s)) };
}

/** Figures of one exam for the department overview (stored with the submitted version). */
export async function examSummaryFor(exam: ExamDocument, course: CourseDocument): Promise<ISubmissionSummary> {
  const a = buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
  const measured = a.outcomes.filter((o) => o.achievementPct !== null && o.status !== 'OLCULMEDI');
  return {
    students: a.classLevel.graded,
    mean: a.classLevel.graded && exam.maxScore ? round2((a.classLevel.mean / exam.maxScore) * 100) : null,
    passingRate: a.classLevel.passingRate,
    finalized: exam.status === EXAM_STATUS.COMPLETED,
    preliminary: false,
    outcomes: measured.length,
    outcomesBelow: measured.filter((o) => o.status === 'ULASILMADI').length,
    exams: 1,
  };
}

// ------------------------------------------------------------------ builders

async function examReport(user: UserDocument, type: ReportType, scope: ReportScope): Promise<ReportModel> {
  if (!scope.examId || !Types.ObjectId.isValid(scope.examId)) throw AppError.badRequest('Sınav seçilmelidir.');
  const exam = await Exam.findById(scope.examId);
  if (!exam) throw AppError.notFound('Sınav bulunamadı.');
  const course = await Course.findById(exam.course);
  if (!course) throw AppError.notFound('Ders bulunamadı.');
  await assertCourseTeam(user, course);
  const anonymized = !!scope.anonymize;
  const a = buildExamAnalysis(exam, await analysisOptionsFor(exam, course));
  const sections: ReportSection[] = [];
  const notes: string[] = [];
  if (exam.status !== EXAM_STATUS.COMPLETED) notes.push('Sınav değerlendirmesi henüz tamamlanmadı; değerler değişebilir.');
  if (a.mappingMissingBooklets.length) notes.push(`Kitapçık soru eşlemesi eksik (${a.mappingMissingBooklets.join(', ')}). Soru ve öğrenme çıktısı analizi KISMİDİR: ${a.coverage.label} analiz edildi; sonuçlar tüm sınıf için genellenemez. Öğrenci puanları eşlemeden etkilenmez.`);

  if (type === 'SINAV_DEGERLENDIRME') {
    sections.push({ ...classSection(a), heading: 'Katılım ve Başarı Özeti' }, ...distributionSections(a), questionSection(a));
    const optionNotes = [...new Set(a.questions.map((q) => q.optionNote).filter((n): n is string => !!n))];
    notes.push(...optionNotes);
    if (a.outcomes.length) sections.push(...outcomeSections(a));
    else notes.push('Bu sınavda öğrenme çıktısı eşleştirmesi yapılmamıştır.');
    const ev = await evaluationSection(exam._id);
    if (ev) sections.push(ev);
    else notes.push('Onaylanmış akademik değerlendirme metni bulunmuyor.');
    const improvements = await improvementSection(course);
    if (improvements) sections.push(improvements);
    sections.push(await recordSection(exam));
    const paper = paperSection(exam, course, scope.papers ?? { high: 1, middle: 1, low: 1 }, anonymized, a.methods.representative);
    if (paper) sections.push(paper);
  } else if (type === 'SINAV_BASARI') {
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
        table: { columns: ['Soru', 'Doğru cevap', 'A', 'B', 'C', 'D', 'E', 'Boş', 'Geçersiz'], rows: opt.map((q) => [q.question, (q.correctAnswers ?? []).find((c) => c?.booklet === 'A')?.accepted.join('/') || null, ...['A', 'B', 'C', 'D', 'E', 'BOŞ', 'GEÇERSİZ'].map((k) => (q.optionDistribution as Record<string, number> | undefined)?.[k] ?? 0)]) },
        paragraphs: [a.methods.optionDistribution, ...new Set(opt.map((q) => q.optionNote).filter((n): n is string => !!n))],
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
    const paper = paperSection(exam, course, scope.papers ?? { high: 1, middle: 1, low: 1 }, anonymized, a.methods.representative);
    if (paper) sections.push(paper);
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
  await assertCourseTeam(user, course);
  const anonymized = !!scope.anonymize;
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
        ...(policy.groups?.length
          ? policy.groups.flatMap((g) => [
              [`${g.label} ağırlığı (%)`, g.weight] as [string, Cell],
              ...g.components.map((c) => [`   ${g.label} içinde ${EXAM_TYPE_LABELS[c.examType]} (%)`, `${fmt(c.weight)} (dönem notuna etkisi %${fmt(round2((g.weight * c.weight) / 100))})`] as [string, Cell]),
            ])
          : policy.components.map((c) => [`${EXAM_TYPE_LABELS[c.examType]} ağırlığı (%)`, c.weight] as [string, Cell])),
        ['Bonus puan', policy.bonusRule?.enabled ? `Ağırlıklı nota eklenir; en fazla ${fmt(policy.bonusRule.maxPoints)} puan, toplam 100’ü geçemez` : 'Uygulanmıyor'],
        ['Bütünleme finalin yerine geçer', policy.makeupReplacesFinal ? 'Evet' : 'Hayır'],
        ['Geçme notu', policy.passingScore],
        ['Final/Bütünleme alt sınırı', policy.minFinalScore],
      ],
    });
    const scored = results.filter((r) => r.termScore !== null);
    const passed = scored.filter((r) => r.passed).length;
    const scores = scored.map((r) => r.termScore as number);
    const mean = scores.length ? round2(scores.reduce((x, y) => x + y, 0) / scores.length) : null;
    sections.push({ heading: 'Dönem Özeti', kv: [['Öğrenci', results.length], ['Notu hesaplanan', scored.length], ['Dönem ortalaması', mean], ['Geçen', passed], ['Kalan', scored.length - passed], ['Geçme oranı (%)', scored.length ? round2((passed / scored.length) * 100) : null]] });
    const letters = new Map<string, number>(policy.letterGrades.map((l) => [l.letter, 0]));
    for (const r of results) if (r.letter) letters.set(r.letter, (letters.get(r.letter) ?? 0) + 1);
    sections.push({ heading: 'Harf Notu Dağılımı', table: { columns: ['Harf', 'Öğrenci'], rows: [...letters.entries()] } });
    const comps = policy.components.map((c) => c.examType);
    const hasBonus = results.some((r) => (r.bonus ?? 0) > 0);
    sections.push({
      heading: 'Öğrenci Dönem Sonuçları',
      table: {
        columns: [anonymized ? 'Öğrenci' : 'Numara', 'Ad Soyad', ...comps.map((c) => `${EXAM_TYPE_LABELS[c]} puanı`), ...(policy.groups ?? []).map((g) => g.label), ...(hasBonus ? ['Bonus'] : []), 'Dönem notu', 'Harf', 'Durum'],
        rows: results.map((r, i) => [
          anonymized ? `Öğrenci ${i + 1}` : r.studentNumber,
          anonymized ? null : r.fullName,
          ...comps.map((c) => r.components.find((x) => x.examType === c)?.score ?? null),
          ...(policy.groups ?? []).map((g) => r.groups?.find((x) => x.code === g.code)?.score ?? null),
          ...(hasBonus ? [r.bonus || null] : []),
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

// ------------------------------------------------------------------ department and faculty (submitted reports only)

const weightedMean = (pairs: [number | null, number][]) => {
  const valid = pairs.filter((p): p is [number, number] => p[0] !== null && p[1] > 0);
  const n = valid.reduce((s, p) => s + p[1], 0);
  return n ? round2(valid.reduce((s, p) => s + p[0] * p[1], 0) / n) : null;
};
const SUBMITTED_ONLY = 'Değerler yalnızca öğretim elemanlarının Bölüm Başkanlığına gönderdiği raporlardan alınır; rapor gönderilmemiş derslerin sonuçları gösterilmez.';

async function departmentReport(user: UserDocument, scope: ReportScope): Promise<ReportModel> {
  await departmentAccess(user, scope.departmentId ?? '');
  const { submittedSummaries } = await import('./submissionService');
  const rows = await submittedSummaries(scope.departmentId!, scope.termId);
  const sent = rows.filter((r) => r.summary);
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
          columns: ['Ders kodu', 'Ders adı', 'Dönem', 'Durum', 'Dönem raporu', 'Gönderilen sınav raporu', 'Öğrenci', 'Dönem ortalaması', 'Geçme oranı (%)', 'Eşik altı çıktı / ölçülen'],
          rows: rows.map((r) => [
            r.course.courseCode,
            r.course.courseName,
            r.term,
            statusTr[r.course.offeringStatus] ?? r.course.offeringStatus,
            r.waitingRevision ? 'Revizyon bekleniyor' : r.submittedAt ? new Date(r.submittedAt).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' }) : 'Gönderilmedi',
            r.examReports,
            r.summary?.students ?? null,
            r.summary?.mean ?? null,
            r.summary?.passingRate ?? null,
            r.summary ? `${r.summary.outcomesBelow} / ${r.summary.outcomes}` : null,
          ]),
        },
      },
      {
        heading: 'Bölüm Özeti',
        kv: [
          ['Ders sayısı', rows.length],
          ['Aktif ders', rows.filter((r) => r.course.offeringStatus === 'AKTIF').length],
          ['Dönem raporu gönderilen ders', sent.length],
          ['Toplam öğrenci (gönderilen raporlar)', sent.reduce((s, r) => s + r.summary!.students, 0)],
          ['Ağırlıklı dönem ortalaması', weightedMean(sent.map((r) => [r.summary!.mean, r.summary!.students]))],
        ],
      },
    ],
    notes: [SUBMITTED_ONLY, ...(scope.termId ? [] : ['Dönem seçilmediği için bölümün tüm ders kayıtları listelenmiştir.'])],
  };
}

async function facultyReport(user: UserDocument, scope: ReportScope): Promise<ReportModel> {
  if (effectiveRole(user.role) !== ROLES.DEKANLIK) throw AppError.forbidden('Fakülte raporu yalnızca Dekanlık tarafından alınabilir.');
  const own = await requireFaculty(user);
  if (scope.facultyId && !own.equals(scope.facultyId)) throw AppError.forbidden('Yalnızca kendi fakültenizin raporunu alabilirsiniz.', 'FACULTY_ACCESS_DENIED');
  const { submittedSummaries } = await import('./submissionService');
  const departments = await Department.find({ faculty: own }).sort({ name: 1 });
  const rows: Cell[][] = [];
  const pairs: [number | null, number][] = [];
  for (const d of departments) {
    const all = await submittedSummaries(d._id, scope.termId);
    const s = all.filter((r) => r.summary);
    const students = s.reduce((x, r) => x + r.summary!.students, 0);
    const mean = weightedMean(s.map((r) => [r.summary!.mean, r.summary!.students]));
    const passing = weightedMean(s.map((r) => [r.summary!.passingRate, r.summary!.students]));
    pairs.push([mean, students]);
    rows.push([d.code, d.name, all.length, all.filter((r) => r.course.offeringStatus === 'AKTIF').length, s.length, students, mean, passing, s.reduce((x, r) => x + r.summary!.outcomesBelow, 0), all.reduce((x, r) => x + r.examReports, 0)]);
  }
  return {
    type: 'FAKULTE',
    title: REPORT_TYPES.FAKULTE,
    header: await headerFor(null, { faculty: own, term: scope.termId }),
    anonymized: true,
    generatedAt: new Date().toISOString(),
    sections: [
      { heading: 'Bölüm Bazında Özet', table: { columns: ['Kod', 'Bölüm', 'Ders', 'Aktif ders', 'Dönem raporu gönderilen ders', 'Öğrenci', 'Ağırlıklı ortalama', 'Geçme oranı (%)', 'Eşik altı çıktı', 'Gönderilen sınav raporu'], rows } },
      { heading: 'Fakülte Özeti', kv: [['Bölüm sayısı', departments.length], ['Ağırlıklı ortalama', weightedMean(pairs)]] },
    ],
    notes: [SUBMITTED_ONLY, 'Ortalama, geçme oranı ve öğrenci sayısı yalnızca gönderilen dönem raporlarından, öğrenci sayısıyla ağırlıklandırılarak hesaplanır. Sınav raporları yalnızca sayılır.'],
  };
}

export async function buildReport(user: UserDocument, type: ReportType, scope: ReportScope): Promise<ReportModel> {
  if (!(type in REPORT_TYPES)) throw AppError.badRequest('Geçersiz rapor türü.');
  if (EXAM_REPORTS.includes(type)) return examReport(user, type, scope);
  if (COURSE_REPORTS.includes(type)) return courseReport(user, type, scope);
  if (type === 'BOLUM') return departmentReport(user, scope);
  return facultyReport(user, scope);
}
