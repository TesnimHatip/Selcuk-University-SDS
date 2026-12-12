import { Types } from 'mongoose';
import type { ExamDocument, IOpticalRecord, IStudentResult } from '../../models/Exam';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { bookletCodes } from '../../utils/constants';
import { levenshtein, nameSimilarity } from '../../utils/text';
import { resolveBooklet } from './grading';

/**
 * Matching between the class list and optical records.
 *
 * Only unambiguous, exact student-number matches are made automatically.
 * Anything uncertain (leading zeros, a one-digit typo, a similar name, or
 * several optical sheets with the same number) is shown to the teacher and
 * never assigned without confirmation.
 */

export type CandidateReason = 'EXACT' | 'LEADING_ZEROS' | 'NUMBER_TYPO' | 'NAME';
export type StudentMatchStatus = 'MATCHED' | 'UNMATCHED' | 'CONFLICT' | 'NEEDS_REVIEW';

export interface MatchCandidate {
  opticalRecordId: string;
  lineNumber: number;
  studentNumber: string;
  studentName: string;
  bookletType: string;
  reason: CandidateReason;
  similarity: number;
}

export interface StudentMatchView {
  studentId: string;
  studentNumber: string;
  fullName: string;
  status: StudentMatchStatus;
  reviewReason?: 'SUGGESTION' | 'BOOKLET';
  matchMethod: IStudentResult['matchMethod'];
  record: MatchCandidate | null;
  bookletType: string | null;
  bookletOverride: string | null;
  candidates: MatchCandidate[];
}

export interface RecordView extends MatchCandidate {
  /** DISMISSED: the teacher rejected it for the student with this number. */
  issue: 'DUPLICATE_NUMBER' | 'NOT_IN_CLASS_LIST' | 'CANDIDATE' | 'DISMISSED';
}

export interface MatchingView {
  students: StudentMatchView[];
  unassignedRecords: RecordView[];
  bookletCodes: string[];
  summary: {
    total: number;
    matched: number;
    unmatched: number;
    conflicts: number;
    needsReview: number;
    unassignedRecords: number;
    canComplete: boolean;
  };
}

const stripZeros = (n: string) => n.replace(/^0+/, '');

function toCandidate(r: IOpticalRecord, reason: CandidateReason, similarity = 1): MatchCandidate {
  return {
    opticalRecordId: r._id.toString(),
    lineNumber: r.lineNumber,
    studentNumber: r.studentNumber,
    studentName: r.studentName,
    bookletType: r.bookletType,
    reason,
    similarity: Math.round(similarity * 100) / 100,
  };
}

function findCandidates(student: IStudentResult, records: IOpticalRecord[]): MatchCandidate[] {
  const dismissed = new Set(student.dismissedSuggestions.map((d) => d.toString()));
  const result: MatchCandidate[] = [];
  for (const r of records) {
    if (dismissed.has(r._id.toString())) continue;
    const sim = r.studentName ? nameSimilarity(student.fullName, r.studentName) : 0;
    if (r.studentNumber === student.studentNumber) {
      result.push(toCandidate(r, 'EXACT', sim || 1));
    } else if (stripZeros(r.studentNumber) === stripZeros(student.studentNumber)) {
      result.push(toCandidate(r, 'LEADING_ZEROS', sim));
    } else if (
      Math.abs(r.studentNumber.length - student.studentNumber.length) <= 1 &&
      levenshtein(r.studentNumber, student.studentNumber) === 1 &&
      (!r.studentName || sim >= 0.5)
    ) {
      result.push(toCandidate(r, 'NUMBER_TYPO', sim));
    } else if (r.studentName && sim >= 0.85) {
      result.push(toCandidate(r, 'NAME', sim));
    }
  }
  const order: Record<CandidateReason, number> = { EXACT: 0, LEADING_ZEROS: 1, NUMBER_TYPO: 2, NAME: 3 };
  return result.sort((a, b) => order[a.reason] - order[b.reason] || b.similarity - a.similarity);
}

export function buildMatchingView(exam: ExamDocument): MatchingView {
  const assigned = new Map<string, IStudentResult>();
  for (const s of exam.studentResults) if (s.opticalRecordId) assigned.set(s.opticalRecordId.toString(), s);
  const recordById = new Map(exam.opticalRecords.map((r) => [r._id.toString(), r]));
  const unassigned = exam.opticalRecords.filter((r) => !assigned.has(r._id.toString()));

  const numberCounts = new Map<string, number>();
  for (const r of exam.opticalRecords) numberCounts.set(r.studentNumber, (numberCounts.get(r.studentNumber) ?? 0) + 1);
  const classNumbers = new Set(exam.studentResults.map((s) => s.studentNumber));

  const candidateRecordIds = new Set<string>();
  const students: StudentMatchView[] = exam.studentResults.map((s) => {
    const base = {
      studentId: s._id.toString(),
      studentNumber: s.studentNumber,
      fullName: s.fullName,
      matchMethod: s.matchMethod,
      bookletOverride: s.bookletOverride,
    };
    if (s.opticalRecordId) {
      const record = recordById.get(s.opticalRecordId.toString());
      const booklet = resolveBooklet(exam, s, record);
      return {
        ...base,
        status: booklet ? 'MATCHED' : 'NEEDS_REVIEW',
        reviewReason: booklet ? undefined : 'BOOKLET',
        record: record ? toCandidate(record, 'EXACT') : null,
        bookletType: booklet,
        candidates: [],
      };
    }
    const candidates = findCandidates(s, unassigned);
    candidates.forEach((c) => candidateRecordIds.add(c.opticalRecordId));
    const exact = candidates.filter((c) => c.reason === 'EXACT');
    const status: StudentMatchStatus =
      exact.length > 1 ? 'CONFLICT' : candidates.length > 0 ? 'NEEDS_REVIEW' : 'UNMATCHED';
    return {
      ...base,
      status,
      reviewReason: status === 'NEEDS_REVIEW' ? 'SUGGESTION' : undefined,
      record: null,
      bookletType: null,
      candidates,
    };
  });

  const unassignedRecords: RecordView[] = unassigned.map((r) => ({
    ...toCandidate(r, 'EXACT'),
    issue:
      (numberCounts.get(r.studentNumber) ?? 0) > 1
        ? 'DUPLICATE_NUMBER'
        : candidateRecordIds.has(r._id.toString())
          ? 'CANDIDATE'
          : classNumbers.has(r.studentNumber)
            ? 'DISMISSED'
            : 'NOT_IN_CLASS_LIST',
  }));

  const count = (st: StudentMatchStatus) => students.filter((s) => s.status === st).length;
  const summary = {
    total: students.length,
    matched: count('MATCHED'),
    unmatched: count('UNMATCHED'),
    conflicts: count('CONFLICT'),
    needsReview: count('NEEDS_REVIEW'),
    unassignedRecords: unassignedRecords.length,
    canComplete: false,
  };
  summary.canComplete = summary.conflicts === 0 && summary.needsReview === 0 && summary.matched > 0;
  return { students, unassignedRecords, bookletCodes: bookletCodes(exam.bookletCount), summary };
}

/** Assigns exact, unique student-number matches. Existing manual decisions are kept. */
export function autoMatch(exam: ExamDocument): number {
  const assignedIds = new Set(exam.studentResults.filter((s) => s.opticalRecordId).map((s) => s.opticalRecordId!.toString()));
  const byNumber = new Map<string, IOpticalRecord[]>();
  for (const r of exam.opticalRecords) {
    const list = byNumber.get(r.studentNumber) ?? [];
    list.push(r);
    byNumber.set(r.studentNumber, list);
  }
  let matched = 0;
  for (const s of exam.studentResults) {
    if (s.opticalRecordId) continue;
    const records = byNumber.get(s.studentNumber) ?? [];
    // Several sheets with the same number = conflict; never pick one silently.
    if (records.length !== 1) continue;
    const record = records[0];
    if (assignedIds.has(record._id.toString())) continue;
    if (s.dismissedSuggestions.some((d) => d.equals(record._id))) continue;
    s.opticalRecordId = record._id;
    s.matchMethod = 'AUTO';
    assignedIds.add(record._id.toString());
    matched++;
  }
  return matched;
}

function findStudent(exam: ExamDocument, studentId: string) {
  const student = exam.studentResults.find((s) => s._id.toString() === studentId);
  if (!student) throw AppError.notFound('Öğrenci bulunamadı.');
  return student;
}

export function assignRecord(
  exam: ExamDocument,
  studentId: string,
  recordId: string | null,
  confirmSuggestion: boolean,
  user: UserDocument,
) {
  const student = findStudent(exam, studentId);
  const previous = student.opticalRecordId?.toString() ?? null;
  const now = new Date();

  if (recordId === null) {
    if (!student.opticalRecordId) return student;
    // Do not suggest the removed record to this student again.
    student.dismissedSuggestions.push(student.opticalRecordId);
    student.opticalRecordId = null;
    student.matchMethod = null;
    student.bookletOverride = null;
  } else {
    const record = exam.opticalRecords.find((r) => r._id.toString() === recordId);
    if (!record) throw AppError.notFound('Optik kayıt bulunamadı.');
    const owner = exam.studentResults.find((s) => s.opticalRecordId?.toString() === recordId && s !== student);
    if (owner) {
      throw AppError.conflict(
        `Bu optik kayıt zaten ${owner.studentNumber} numaralı ${owner.fullName} adlı öğrenciye atanmış. Önce o eşleşmeyi kaldırın.`,
      );
    }
    student.opticalRecordId = record._id;
    student.matchMethod = confirmSuggestion ? 'SUGGESTION_CONFIRMED' : 'MANUAL';
    student.dismissedSuggestions = student.dismissedSuggestions.filter((d) => !d.equals(record._id));
  }

  student.history.push({
    type: 'MATCH',
    field: 'opticalRecordId',
    oldValue: previous,
    newValue: student.opticalRecordId?.toString() ?? null,
    reason: recordId === null ? 'Eşleşme kaldırıldı' : confirmSuggestion ? 'Önerilen eşleşme onaylandı' : 'Manuel eşleştirme',
    changedBy: user._id,
    changedByName: `${user.name} ${user.surname}`,
    changedAt: now,
  });
  return student;
}

export function dismissSuggestions(exam: ExamDocument, studentId: string, recordIds: string[]) {
  const student = findStudent(exam, studentId);
  for (const id of recordIds) {
    if (!student.dismissedSuggestions.some((d) => d.toString() === id)) {
      student.dismissedSuggestions.push(new Types.ObjectId(id));
    }
  }
  return student;
}

export function setBookletOverride(exam: ExamDocument, studentId: string, bookletType: string | null) {
  const student = findStudent(exam, studentId);
  if (!student.opticalRecordId) throw AppError.badRequest('Kitapçık yalnızca eşleşmiş öğrenciler için seçilebilir.');
  if (bookletType && !bookletCodes(exam.bookletCount).includes(bookletType)) {
    throw AppError.badRequest(`Bu sınavda ${bookletType} kitapçığı tanımlı değil.`);
  }
  student.bookletOverride = bookletType;
  return student;
}
