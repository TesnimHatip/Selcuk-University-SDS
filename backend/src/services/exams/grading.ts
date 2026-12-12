import type { ExamDocument, ICanonicalMapping, IExam, IOpticalRecord, IQuestionResult, IStudentResult } from '../../models/Exam';
import { bookletCodes, type CancelPolicy } from '../../utils/constants';
import { round2 } from '../../utils/text';

/**
 * Pure grading functions. Each student's answers are compared ONLY with the
 * answer key of the booklet they took.
 */

/** Even split of the maximum score; the last question absorbs rounding so the sum is exact. */
export function distributePoints(maxScore: number, questionCount: number): number[] {
  const each = Math.floor((maxScore / questionCount) * 100) / 100;
  const points = Array.from({ length: questionCount }, () => each);
  points[questionCount - 1] = round2(maxScore - each * (questionCount - 1));
  return points;
}

/** Booklet the student is graded against, or null when it cannot be determined. */
export function resolveBooklet(
  exam: Pick<IExam, 'bookletCount'>,
  student: Pick<IStudentResult, 'bookletOverride'>,
  record: Pick<IOpticalRecord, 'bookletType'> | undefined,
): string | null {
  const codes = bookletCodes(exam.bookletCount);
  if (exam.bookletCount === 1) return 'A';
  const code = (student.bookletOverride || record?.bookletType || '').toUpperCase();
  return codes.includes(code) ? code : null;
}

/** All questions of an exam: multiple-choice questions, then (MIXED) open questions. */
export function totalQuestionCount(exam: Pick<IExam, 'evaluationType' | 'questionCount' | 'openQuestions'>): number {
  if (exam.evaluationType === 'OPEN_ENDED') return exam.openQuestions.length || (exam.questionCount ?? 0);
  if (exam.evaluationType === 'MIXED') return (exam.questionCount ?? 0) + exam.openQuestions.length;
  return exam.questionCount ?? 0;
}

// ------------------------------------------------------------------ canonical question mapping

/**
 * Booklet question number of each canonical question (index k-1 = canonical k).
 * Booklet A defines the canonical order. Other booklets need an explicit
 * mapping by the teacher; identical numbers are never assumed to be the same question.
 */
export function positionsFor(exam: Pick<IExam, 'bookletCount' | 'questionCount' | 'canonicalMap'>, booklet: string): number[] | null {
  const n = exam.questionCount ?? 0;
  if (booklet === 'A' || exam.bookletCount === 1) return Array.from({ length: n }, (_, i) => i + 1);
  const m = exam.canonicalMap.find((x) => x.booklet === booklet);
  return m && m.positions.length === n ? m.positions : null;
}

// ------------------------------------------------------------------ option correspondence

const LETTERS = 'ABCDEFGHIJ';

/** Option order of canonical question k in a booklet ("CABDE"), or null when it is not defined. */
export function optionOrderFor(exam: Pick<IExam, 'bookletCount' | 'questionCount' | 'canonicalMap'>, booklet: string, k: number): string | null {
  if (booklet === 'A' || exam.bookletCount === 1) return LETTERS;
  const m = exam.canonicalMap.find((x) => x.booklet === booklet);
  return m?.options && m.options.length === (exam.questionCount ?? 0) ? m.options[k - 1] || null : null;
}

/** Letter printed in the booklet for a canonical option. */
export const toBookletLetter = (order: string, canonical: string) => order[LETTERS.indexOf(canonical)] ?? null;
/** Canonical option behind a letter marked in the booklet. */
export const toCanonicalLetter = (order: string, printed: string) => {
  const i = order.indexOf(printed);
  return i < 0 ? null : LETTERS[i];
};

/** True when the booklet's key shows that its options are ordered differently from booklet A. */
export function optionOrderDiffers(exam: Pick<IExam, 'booklets' | 'bookletCount' | 'questionCount' | 'canonicalMap'>, booklet: string, k: number): boolean {
  const pos = positionsFor(exam, booklet);
  const a = exam.booklets.find((b) => b.code === 'A')?.answerKey.find((x) => x.question === k)?.accepted ?? [];
  const b = pos ? exam.booklets.find((x) => x.code === booklet)?.answerKey.find((x) => x.question === pos[k - 1])?.accepted ?? [] : [];
  return [...a].sort().join() !== [...b].sort().join();
}

export interface MappingIssue {
  booklet: string;
  message: string;
}

/** Duplicate, missing, invalid or conflicting references in a booklet mapping. */
export function validateCanonicalMap(
  exam: Pick<IExam, 'bookletCount' | 'questionCount'> & Partial<Pick<IExam, 'booklets' | 'cancelledQuestions'>>,
  map: ICanonicalMapping[],
  /** The booklet keys are being derived from the mapping, so the current ones are not compared. */
  skipKeyCheck = false,
): MappingIssue[] {
  const n = exam.questionCount ?? 0;
  const issues: MappingIssue[] = [];
  const codes = bookletCodes(exam.bookletCount).filter((c) => c !== 'A');
  const seenBooklets = new Set<string>();
  for (const m of map) {
    if (m.booklet === 'A') {
      issues.push({ booklet: 'A', message: 'Kitapçık A kanonik sıradır; eşlemesi tanımlanmaz.' });
      continue;
    }
    if (!codes.includes(m.booklet)) {
      issues.push({ booklet: m.booklet, message: `Bu sınavda ${m.booklet} kitapçığı tanımlı değil.` });
      continue;
    }
    if (seenBooklets.has(m.booklet)) issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığı için birden fazla eşleme gönderildi.` });
    seenBooklets.add(m.booklet);
    if (m.positions.length !== n) {
      issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığı için ${n} sorunun tamamı eşlenmelidir (${m.positions.length} eşleme var).` });
    }
    const invalid = m.positions.filter((p) => !Number.isInteger(p) || p < 1 || p > n);
    if (invalid.length) issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığında geçersiz soru numarası: ${[...new Set(invalid)].join(', ')}.` });
    const counts = new Map<number, number[]>();
    m.positions.forEach((p, k) => counts.set(p, [...(counts.get(p) ?? []), k + 1]));
    for (const [p, canon] of counts) {
      if (canon.length > 1 && p >= 1 && p <= n) {
        issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığının ${p}. sorusu birden fazla kanonik soruya (A: ${canon.join(', ')}) eşlenmiş.` });
      }
    }
    for (let p = 1; p <= n; p++) {
      if (!counts.has(p) && m.positions.length === n) {
        issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığının ${p}. sorusu hiçbir kanonik soruya eşlenmemiş.` });
      }
    }
    if (!m.options) continue;
    if (m.options.length !== n) {
      issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığı için şık sırası ${n} sorunun tamamında verilmelidir (${m.options.length} soru var).` });
      continue;
    }
    m.options.forEach((order, i) => {
      const letters = [...order];
      if (letters.length < 2 || letters.length > 5 || new Set(letters).size !== letters.length || letters.some((l) => LETTERS.indexOf(l) < 0 || LETTERS.indexOf(l) >= letters.length)) {
        issues.push({ booklet: m.booklet, message: `${m.booklet} kitapçığı, A kitapçığının ${i + 1}. sorusu: şık sırası geçersiz ("${order}"). Her şık bir kez yer almalıdır.` });
      }
    });
    if (skipKeyCheck || !exam.booklets?.length) continue;
    // The mapped correct options must be exactly the booklet's own key: a contradiction means that
    // either the mapping or the key is wrong, and students would be graded with a wrong letter.
    const keyA = exam.booklets.find((b) => b.code === 'A')?.answerKey ?? [];
    const keyB = exam.booklets.find((b) => b.code === m.booklet)?.answerKey ?? [];
    for (let k = 1; k <= n; k++) {
      if (exam.cancelledQuestions?.includes(k)) continue;
      const a = keyA.find((x) => x.question === k)?.accepted ?? [];
      const b = keyB.find((x) => x.question === m.positions[k - 1])?.accepted ?? [];
      if (!a.length || !b.length) continue;
      const expected = a.map((l) => toBookletLetter(m.options![k - 1], l) ?? '?').sort();
      if (expected.join() !== [...b].sort().join()) {
        issues.push({ booklet: m.booklet, message: `A kitapçığı ${k}. soru → ${m.booklet} kitapçığı ${m.positions[k - 1]}. soru: A anahtarındaki ${a.join('/')} şıkkı ${m.booklet} kitapçığında ${expected.join('/')} olmalı, ancak ${m.booklet} anahtarında ${[...b].sort().join('/')} var.` });
      }
    }
  }
  return issues;
}

export function missingMappings(exam: Pick<IExam, 'bookletCount' | 'questionCount' | 'canonicalMap'>): string[] {
  return bookletCodes(exam.bookletCount).filter((c) => c !== 'A' && !positionsFor(exam, c));
}

/** Booklet question numbers that are cancelled for the given booklet. */
export function cancelledFor(exam: Pick<IExam, 'bookletCount' | 'questionCount' | 'canonicalMap' | 'cancelledQuestions'>, booklet: string): Set<number> {
  if (exam.cancelledQuestions.length === 0) return new Set();
  const positions = positionsFor(exam, booklet);
  if (!positions) return new Set();
  return new Set(exam.cancelledQuestions.map((k) => positions[k - 1]).filter(Boolean));
}

// ------------------------------------------------------------------ multiple choice

export function gradeAnswers(
  answers: string[],
  answerKey: { question: number; accepted: string[]; points: number }[],
  cancelled: Set<number> = new Set(),
  policy: CancelPolicy = 'TAM_PUAN',
): Pick<IStudentResult, 'questionResults' | 'correctCount' | 'wrongCount' | 'blankCount' | 'invalidCount' | 'rawScore'> {
  const questionResults: IQuestionResult[] = [];
  let correct = 0;
  let wrong = 0;
  let blank = 0;
  let invalid = 0;
  let raw = 0;
  let total = 0;
  let cancelledPoints = 0;

  for (const item of answerKey) {
    const answer = answers[item.question - 1] ?? '';
    total += item.points;
    if (cancelled.has(item.question)) {
      // Cancelled: worth full points for everybody, or removed and rescaled (PUANI_DAGIT).
      const earned = policy === 'TAM_PUAN' ? item.points : 0;
      if (policy === 'PUANI_DAGIT') cancelledPoints += item.points;
      raw += earned;
      questionResults.push({ question: item.question, answer, status: 'CANCELLED', earned, source: 'AUTO' });
      continue;
    }
    let status: IQuestionResult['status'];
    if (answer === '') {
      status = 'BLANK';
      blank++;
    } else if (answer === '*') {
      status = 'INVALID';
      invalid++;
    } else if (item.accepted.includes(answer)) {
      status = 'CORRECT';
      correct++;
    } else {
      status = 'WRONG';
      wrong++;
    }
    const earned = status === 'CORRECT' ? item.points : 0;
    raw += earned;
    questionResults.push({ question: item.question, answer, status, earned, source: 'AUTO' });
  }

  if (policy === 'PUANI_DAGIT' && cancelledPoints > 0) {
    const remaining = total - cancelledPoints;
    raw = remaining > 0 ? (raw * total) / remaining : 0;
  }

  return {
    questionResults,
    correctCount: correct,
    // Invalid marks (e.g. two options filled) count as wrong answers.
    wrongCount: wrong + invalid,
    blankCount: blank,
    invalidCount: invalid,
    rawScore: round2(raw),
  };
}

/** Final exam score: a manual override wins; otherwise raw + bonus, kept within 0..maxScore. */
export function computeFinalScore(student: IStudentResult, maxScore: number | null): number | null {
  if (!student.attended) return null;
  if (student.manualScore !== null && student.manualScore !== undefined) return student.manualScore;
  if (student.rawScore === null || student.rawScore === undefined) return null;
  const total = round2(student.rawScore + (student.bonus ?? 0));
  return Math.min(Math.max(total, 0), maxScore ?? total);
}

function clearAutomaticResult(student: IStudentResult) {
  student.bookletType = null;
  student.questionResults = [];
  student.correctCount = 0;
  student.wrongCount = 0;
  student.blankCount = 0;
  student.invalidCount = 0;
  student.rawScore = null;
}

/** Grades the optical (multiple-choice) part of one student. Returns false when it cannot be graded yet. */
function gradeOpticalPart(exam: ExamDocument, student: IStudentResult, record: IOpticalRecord | undefined): boolean {
  const keyReady = exam.booklets.length === exam.bookletCount && exam.booklets.every((b) => b.answerKey.length > 0);
  student.attended = !!record;
  clearAutomaticResult(student);
  if (!record) return false;
  const booklet = resolveBooklet(exam, student, record);
  student.bookletType = booklet;
  const key = booklet ? exam.booklets.find((b) => b.code === booklet) : undefined;
  if (!keyReady || !key) return false;
  Object.assign(student, gradeAnswers(record.answers, key.answerKey, cancelledFor(exam, booklet!), exam.cancelPolicy));
  return true;
}

/** Recalculates every multiple-choice result from the current matches and answer keys. */
export function gradeMultipleChoiceExam(exam: ExamDocument) {
  const records = new Map(exam.opticalRecords.map((r) => [r._id.toString(), r]));
  for (const student of exam.studentResults) {
    const record = student.opticalRecordId ? records.get(student.opticalRecordId.toString()) : undefined;
    gradeOpticalPart(exam, student, record);
    student.finalScore = computeFinalScore(student, exam.maxScore);
  }
}

/**
 * MIXED: optical part graded automatically, open part entered by the teacher
 * (stored as SCORED results numbered after the MC questions). The raw score is
 * their sum, only once every open question of an attending student is scored.
 */
export function gradeMixedExam(exam: ExamDocument) {
  const records = new Map(exam.opticalRecords.map((r) => [r._id.toString(), r]));
  const openNumbers = new Set(exam.openQuestions.map((q) => q.question));
  for (const student of exam.studentResults) {
    const open = student.questionResults.filter((r) => r.status === 'SCORED' && openNumbers.has(r.question));
    const record = student.opticalRecordId ? records.get(student.opticalRecordId.toString()) : undefined;
    const graded = gradeOpticalPart(exam, student, record);
    const mcRaw = student.rawScore;
    student.questionResults = [...student.questionResults, ...(student.attended ? open : [])];
    const openComplete = open.length === exam.openQuestions.length && exam.openQuestions.length > 0;
    student.rawScore = graded && openComplete && mcRaw !== null ? round2(mcRaw + open.reduce((s, r) => s + r.earned, 0)) : null;
    student.finalScore = computeFinalScore(student, exam.maxScore);
  }
}

/** Recalculates open-ended totals from the per-question scores entered by the teacher. */
export function gradeOpenEndedExam(exam: ExamDocument) {
  const questionNumbers = new Set(exam.openQuestions.map((q) => q.question));
  for (const student of exam.studentResults) {
    student.questionResults = student.questionResults.filter((r) => questionNumbers.has(r.question));
    if (!student.attended) {
      student.rawScore = null;
    } else {
      const complete = student.questionResults.length === exam.openQuestions.length;
      student.rawScore = complete ? round2(student.questionResults.reduce((s, r) => s + r.earned, 0)) : null;
    }
    student.finalScore = computeFinalScore(student, exam.maxScore);
  }
}

export function regrade(exam: ExamDocument) {
  if (exam.evaluationType === 'MULTIPLE_CHOICE') gradeMultipleChoiceExam(exam);
  else if (exam.evaluationType === 'MIXED') gradeMixedExam(exam);
  else gradeOpenEndedExam(exam);
}
