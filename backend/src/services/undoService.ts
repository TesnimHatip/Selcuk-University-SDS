import { Types } from 'mongoose';
import { Course } from '../models/Course';
import { Exam } from '../models/Exam';
import { AuditLog, TermEvaluation } from '../models/Governance';
import { AnswerKeyVersion } from '../models/History';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { audit, displayName } from './auditService';
import { assertCourseAccess } from './courseAccessService';
import * as courseService from './courseService';
import * as examService from './exams/examService';
import { isHeadOf } from './scopeService';

/**
 * E2 — reversal of supported academic operations.
 *
 * Supported (each has an exact inverse and is re-checked before it runs):
 *   MANUAL_SCORE       manual score change          -> previous manual score
 *   BONUS              bonus points                 -> same points subtracted
 *   ANSWER_KEY         answer-key change            -> previous key version (new version "GERI_ALMA")
 *   ASSISTANT_ASSIGNED assistant assignment         -> revocation
 *   ASSISTANT_REVOKED  assistant revocation         -> re-assignment
 *   OFFERING_STATUS    course opened/closed         -> previous status
 *
 * Rules: the actor needs the same rights as for the original action; the
 * course/term must still be writable (closed or archived terms are refused);
 * the current value must still be the value the action produced (otherwise a
 * later change would be overwritten silently); an entry is undone once. The
 * undo itself is a new audited action. Finalized term-end snapshots are never
 * modified — they are reported as outdated instead.
 */
export const UNDO_KINDS = ['MANUAL_SCORE', 'BONUS', 'ANSWER_KEY', 'ASSISTANT_ASSIGNED', 'ASSISTANT_REVOKED', 'OFFERING_STATUS'] as const;
type UndoKind = (typeof UNDO_KINDS)[number];

const stale = () =>
  AppError.conflict('Bu işlemden sonra kayıt yeniden değiştirilmiş. Sonraki değişikliği ezmemek için geri alma yapılamaz; değeri elle düzeltin.');

async function finalizedWarning(courseId: Types.ObjectId) {
  return (await TermEvaluation.exists({ offering: courseId }))
    ? 'Bu dersin dönem sonu notları daha önce kesinleşti; kesinleşmiş sonuçlar değişmedi ve "güncel değil" olarak işaretlenecek. Gerekirse gerekçeyle yeniden kesinleştirin.'
    : undefined;
}

export async function undoAction(actor: UserDocument, auditId: string, reason: string) {
  if (!Types.ObjectId.isValid(auditId)) throw AppError.badRequest('Geçersiz işlem kaydı.');
  const entry = await AuditLog.findById(auditId);
  if (!entry) throw AppError.notFound('İşlem kaydı bulunamadı.');
  const undo = entry.undo as (Record<string, string | number | null | string[]> & { kind: UndoKind }) | null;
  if (!undo || !UNDO_KINDS.includes(undo.kind)) throw AppError.badRequest('Bu işlem geri alınabilir işlemler arasında değil.');
  if (entry.undoneAt) throw AppError.badRequest('Bu işlem daha önce geri alındı.');
  const why = `Geri alma: ${reason}`;
  let summary = '';
  let warning: string | undefined;

  switch (undo.kind) {
    case 'MANUAL_SCORE':
    case 'BONUS':
    case 'ANSWER_KEY': {
      const { exam, access } = await examService.loadExamForUser(actor, String(undo.exam), 'write');
      const course = access.course;
      if (undo.kind === 'MANUAL_SCORE') {
        const student = exam.studentResults.find((s) => s._id.toString() === undo.student);
        if (!student) throw AppError.notFound('Öğrenci kaydı bulunamadı.');
        if (student.manualScore !== (undo.appliedManual as number | null)) throw stale();
        await examService.setManualScore(exam, student._id.toString(), (undo.previousManual as number | null) ?? null, why, actor, course);
        summary = `${course.courseCode}: ${student.studentNumber} için not değişikliği geri alındı.`;
      } else if (undo.kind === 'BONUS') {
        const ids = undo.students as string[];
        const targets = exam.studentResults.filter((s) => ids.includes(s._id.toString()));
        if (targets.length !== ids.length || targets.some((s) => !s.attended)) throw stale();
        await examService.addBonus(exam, ids, -Number(undo.points), why, actor, course);
        summary = `${course.courseCode}: ${ids.length} öğrenciye verilen ${undo.points} bonus puan geri alındı.`;
      } else {
        const latest = await AnswerKeyVersion.findOne({ exam: exam._id }).sort({ version: -1 }).lean();
        if (!latest || latest.version !== Number(undo.createdVersion)) throw stale();
        const target = await AnswerKeyVersion.findOne({ exam: exam._id, version: Number(undo.toVersion) }).lean();
        if (!target) throw AppError.notFound('Dönülecek cevap anahtarı sürümü bulunamadı.');
        await examService.restoreAnswerKeyVersion(exam, course, actor, target, why);
        summary = `${course.courseCode}: cevap anahtarı sürüm ${target.version} içeriğine geri döndürüldü.`;
      }
      warning = await finalizedWarning(course._id);
      break;
    }
    case 'ASSISTANT_ASSIGNED':
    case 'ASSISTANT_REVOKED': {
      const access = await assertCourseAccess(actor, String(undo.course), 'write');
      if (access.assignmentRole !== 'SORUMLU') throw AppError.forbidden('Yardımcı atamasını yalnızca dersin sorumlu öğretim elemanı geri alabilir.', 'RESPONSIBLE_ONLY');
      if (undo.kind === 'ASSISTANT_ASSIGNED') await courseService.revokeAssistant(actor, access.course, String(undo.user), why);
      else await courseService.assignAssistant(actor, access.course, String(undo.user));
      summary = `${access.course.courseCode}: yardımcı ${undo.kind === 'ASSISTANT_ASSIGNED' ? 'ataması' : 'yetki kaldırma işlemi'} geri alındı.`;
      break;
    }
    case 'OFFERING_STATUS': {
      if (!(await isHeadOf(actor._id, String(undo.department)))) {
        throw AppError.forbidden('Ders açma/kapatma işlemini yalnızca bölümün başkanı geri alabilir.', 'DEPARTMENT_ACCESS_DENIED');
      }
      const course = await Course.findById(undo.course);
      if (!course) throw AppError.notFound('Ders açılışı bulunamadı.');
      if (course.offeringStatus !== undo.applied) throw stale();
      await courseService.setOfferingStatus(actor, new Types.ObjectId(String(undo.department)), String(undo.term), String(undo.definition), undo.previous as 'AKTIF' | 'PASIF', why);
      summary = `${course.courseCode}: ders ${undo.previous === 'AKTIF' ? 'yeniden açıldı' : 'yeniden kapatıldı (pasif)'}.`;
      break;
    }
  }

  // Mark atomically so that two concurrent requests cannot both succeed.
  const marked = await AuditLog.findOneAndUpdate(
    { _id: entry._id, undoneAt: { $exists: false } },
    { $set: { undoneAt: new Date(), undoneBy: actor._id, undoneByName: displayName(actor) } },
    { new: true },
  );
  if (!marked) throw AppError.conflict('Bu işlem başka bir oturumda geri alındı.');
  await audit(actor, {
    action: 'UNDO',
    entityType: entry.entityType,
    entityId: entry.entityId,
    course: entry.course,
    department: entry.department,
    summary,
    reason,
    undoOf: entry._id,
  });
  return { summary, warning };
}

/**
 * Course-level history (course team only) with an "undoable" flag per entry.
 * The flag reflects the viewer's own rights (same rule undoAction enforces), so an
 * assistant is never offered "Geri Al" for assistant assignments or course status.
 */
export async function courseHistory(courseId: Types.ObjectId, viewer?: UserDocument, assignmentRole?: string | null) {
  const examIds = (await Exam.find({ course: courseId }).select('_id').lean()).map((e) => e._id.toString());
  const logs = await AuditLog.find({ course: courseId }).sort({ createdAt: -1 }).limit(200).lean();
  const headOf = new Map<string, boolean>();
  const out = [];
  for (const l of logs) {
    const undo = l.undo as { kind: UndoKind; exam?: string; department?: string } | null;
    let allowed = !!undo && !l.undoneAt && UNDO_KINDS.includes(undo.kind) && (!undo.exam || examIds.includes(undo.exam));
    if (allowed && undo && viewer) {
      if (undo.kind === 'ASSISTANT_ASSIGNED' || undo.kind === 'ASSISTANT_REVOKED') allowed = assignmentRole === 'SORUMLU';
      else if (undo.kind === 'OFFERING_STATUS') {
        const dep = String(undo.department);
        if (!headOf.has(dep)) headOf.set(dep, await isHeadOf(viewer._id, dep));
        allowed = !!headOf.get(dep);
      }
    }
    out.push({ ...l, undoable: allowed });
  }
  return out;
}
