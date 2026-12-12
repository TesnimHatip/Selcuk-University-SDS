import ExcelJS from 'exceljs';
import { Types, type QueryFilter } from 'mongoose';
import { Course } from '../models/Course';
import { ACTIVE_ASSIGNMENT, CourseInstructor } from '../models/CourseInstructor';
import { AuditLog, type IAuditLog } from '../models/Governance';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ROLES, ROLE_LABELS, effectiveRole, type StoredRole } from '../utils/constants';
import { escapeRegex } from '../utils/text';
import { AUDIT_ACTIONS, audit, type AuditAction } from './auditService';
import { facultyDepartmentIds, headDepartmentIds, requireFaculty } from './scopeService';

/**
 * Reading the audit trail. What a person sees follows the role hierarchy:
 *   Dekanlık            -> own faculty
 *   Bölüm Başkanlığı    -> own department(s)
 *   Öğretim Elemanı     -> own actions and every action in the courses they are responsible for
 *                          (therefore also the actions of their assistants)
 *   Yardımcı            -> own actions only
 *   Bilgi İşlem         -> account, session, faculty and setting events (no academic records)
 * In the two management views, entries about exam content carry no student, grade, key or draft
 * details: the event is visible, its content stays with the course team.
 */

export const AUDIT_CATEGORIES: Record<string, { label: string; actions: AuditAction[] }> = {
  OTURUM: { label: 'Giriş, çıkış ve şifre', actions: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGED', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_REJECTED', 'USER_PASSWORD_RESET'] },
  KULLANICI: { label: 'Kullanıcı ve yetki', actions: ['USER_CREATED', 'USER_UPDATED', 'USER_ROLE_CHANGED', 'USER_STATUS_CHANGED', 'DEPARTMENT_HEAD_ASSIGNED', 'DEPARTMENT_HEAD_ENDED', 'INSTRUCTORS_ASSIGNED', 'ASSISTANT_ASSIGNED', 'ASSISTANT_REVOKED'] },
  YAPI: { label: 'Dönem, bölüm ve ders', actions: ['FACULTY_SAVED', 'DEPARTMENT_SAVED', 'TERM_CREATED', 'TERM_STATUS_CHANGED', 'OFFERING_STATUS_CHANGED', 'LEGACY_COURSE_MAPPED', 'BOLOGNA_IMPORT_CREATED', 'BOLOGNA_IMPORT_APPLIED', 'BOLOGNA_IMPORT_REJECTED', 'PROGRAM_OUTCOMES_SAVED'] },
  KURAL: { label: 'Kural, şablon ve ayar', actions: ['POLICY_SAVED', 'OPTICAL_TEMPLATE_SAVED', 'SETTINGS_SAVED'] },
  SINAV: { label: 'Sınav ve cevap anahtarı', actions: ['EXAM_CREATED', 'EXAM_FILE_UPLOADED', 'ANSWER_KEY_SAVED', 'CANONICAL_MAP_SAVED', 'BOOKLETS_GENERATED', 'MATCHING_SAVED', 'OMR_SCAN_CORRECTED', 'OMR_IMPORTED', 'QUESTION_EXTRACTION_DECIDED', 'OUTCOME_MAPPING_SAVED', 'OUTCOME_SUGGESTION_DECIDED', 'EXAM_COMPLETED', 'EXAM_DELETED', 'QUESTION_BANK_SAVED', 'RUBRIC_SAVED'] },
  NOT: { label: 'Puan ve not', actions: ['GRADE_CHANGED', 'BONUS_ADDED', 'TERM_BONUS_SAVED', 'TERM_EVALUATION_FINALIZED', 'SCORE_SUGGESTION_DECIDED', 'UNDO'] },
  YAPAY_ZEKA: { label: 'Yapay zekâ', actions: ['AI_REQUEST', 'AI_EVALUATION_DECIDED'] },
  RAPOR: { label: 'Rapor', actions: ['REPORT_ARCHIVED', 'REPORT_DOWNLOADED', 'REPORT_DRAFT_SAVED', 'REPORT_SUBMITTED', 'REPORT_VIEWED', 'REPORT_REVISION_REQUESTED', 'IMPROVEMENT_ACTION_SAVED', 'AUDIT_EXPORTED'] },
};

/** Events whose details (student numbers, scores, key letters, draft texts) belong to the course team. */
const COURSE_TEAM_DETAIL = new Set<string>([
  ...AUDIT_CATEGORIES.SINAV.actions,
  ...AUDIT_CATEGORIES.NOT.actions,
  ...AUDIT_CATEGORIES.YAPAY_ZEKA.actions,
  'REPORT_ARCHIVED',
  'REPORT_DOWNLOADED',
  'REPORT_DRAFT_SAVED',
  'IMPROVEMENT_ACTION_SAVED',
]);
COURSE_TEAM_DETAIL.delete('EXAM_CREATED');
COURSE_TEAM_DETAIL.delete('EXAM_COMPLETED');

export interface AuditQuery {
  /** Department heads may switch to their own teaching records with "ders". */
  view?: 'yonetim' | 'ders';
  action?: string;
  category?: string;
  departmentId?: string;
  courseId?: string;
  actor?: string;
  q?: string;
  result?: 'BASARILI' | 'BASARISIZ';
  from?: string;
  to?: string;
  page?: string;
}

type View = 'FAKULTE' | 'BOLUM' | 'DERS' | 'KENDI' | 'TEKNIK';

async function scopeFor(user: UserDocument, q: AuditQuery): Promise<{ view: View; filter: QueryFilter<IAuditLog>; redact: boolean }> {
  const role = effectiveRole(user.role);
  if (role === ROLES.BILGI_ISLEM) {
    return { view: 'TEKNIK', filter: { action: { $in: [...AUDIT_CATEGORIES.OTURUM.actions, ...AUDIT_CATEGORIES.KULLANICI.actions, 'FACULTY_SAVED', 'SETTINGS_SAVED'] } }, redact: true };
  }
  if (role === ROLES.DEKANLIK && q.view !== 'ders') {
    const faculty = await requireFaculty(user);
    const departments = await facultyDepartmentIds(faculty);
    if (q.departmentId && !departments.some((d) => d.equals(q.departmentId))) throw AppError.forbidden('Bu bölüm sizin fakültenize bağlı değil.', 'FACULTY_ACCESS_DENIED');
    // Entries written before faculty scoping have no faculty; they are matched by department or actor.
    return { view: 'FAKULTE', filter: { $or: [{ faculty }, { department: { $in: departments } }, { faculty: null, department: null, actor: user._id }] }, redact: true };
  }
  if (role === ROLES.BOLUM_BASKANI && q.view !== 'ders') {
    const departments = await headDepartmentIds(user._id);
    if (q.departmentId && !departments.some((d) => d.equals(q.departmentId))) throw AppError.forbidden('Bu bölümün kayıtlarını görme yetkiniz yok.', 'DEPARTMENT_ACCESS_DENIED');
    return { view: 'BOLUM', filter: { department: { $in: departments } }, redact: true };
  }
  const own = await CourseInstructor.find({ instructor: user._id, assignmentRole: { $ne: 'YARDIMCI' }, ...ACTIVE_ASSIGNMENT }).select('course').lean();
  if (!own.length) return { view: 'KENDI', filter: { actor: user._id }, redact: false };
  return { view: 'DERS', filter: { $or: [{ actor: user._id }, { course: { $in: own.map((a) => a.course) } }] }, redact: false };
}

function buildFilter(scope: QueryFilter<IAuditLog>, q: AuditQuery): QueryFilter<IAuditLog> {
  const and: QueryFilter<IAuditLog>[] = [scope];
  if (q.action) and.push({ action: q.action });
  if (q.category) and.push({ action: { $in: AUDIT_CATEGORIES[q.category]?.actions ?? [] } });
  if (q.departmentId) and.push({ department: new Types.ObjectId(q.departmentId) });
  if (q.courseId) and.push({ course: new Types.ObjectId(q.courseId) });
  if (q.result) and.push(q.result === 'BASARILI' ? { result: { $ne: 'BASARISIZ' } } : { result: 'BASARISIZ' });
  if (q.actor) and.push({ actorName: new RegExp(escapeRegex(q.actor), 'i') });
  if (q.from) and.push({ createdAt: { $gte: new Date(`${q.from}T00:00:00+03:00`) } });
  if (q.to) and.push({ createdAt: { $lte: new Date(`${q.to}T23:59:59.999+03:00`) } });
  if (q.q) {
    const re = new RegExp(escapeRegex(q.q), 'i');
    const actions = Object.entries(AUDIT_ACTIONS).filter(([, label]) => re.test(label)).map(([a]) => a);
    and.push({ $or: [{ summary: re }, { actorName: re }, ...(actions.length ? [{ action: { $in: actions } }] : [])] });
  }
  return { $and: and };
}

const PAGE_SIZE = 50;

async function present(rows: (IAuditLog & { _id: Types.ObjectId })[], redact: boolean) {
  const courses = await Course.find({ _id: { $in: rows.map((r) => r.course).filter(Boolean) } }).select('courseCode courseName').lean();
  const byId = new Map(courses.map((c) => [c._id.toString(), c]));
  return rows.map((r) => {
    const course = r.course ? byId.get(r.course.toString()) : undefined;
    const hidden = redact && COURSE_TEAM_DETAIL.has(r.action);
    const label = (AUDIT_ACTIONS as Record<string, string>)[r.action] ?? r.action;
    return {
      ...r,
      ...(hidden && { summary: `${course ? `${course.courseCode}: ` : ''}${label} (ayrıntı ders ekibinde).`, before: undefined, after: undefined, reason: undefined, undo: null, entityId: undefined }),
      actionLabel: label,
      actorRoleLabel: r.actorRole ? ROLE_LABELS[effectiveRole(r.actorRole as StoredRole)] : null,
      courseCode: course?.courseCode ?? null,
      result: r.result ?? 'BASARILI',
      detailHidden: hidden,
    };
  });
}

export async function listAuditLogs(user: UserDocument, q: AuditQuery) {
  const scope = await scopeFor(user, q);
  const filter = buildFilter(scope.filter, q);
  const page = Math.max(1, Number(q.page) || 1);
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    AuditLog.countDocuments(filter),
  ]);
  return { view: scope.view, logs: await present(rows as never, scope.redact), total, page, pageSize: PAGE_SIZE };
}

export function auditMeta() {
  return {
    actions: AUDIT_ACTIONS,
    categories: Object.entries(AUDIT_CATEGORIES).map(([id, c]) => ({ id, label: c.label, actions: c.actions })),
  };
}

const EXPORT_LIMIT = 10000;
const COLUMNS = ['Tarih', 'Kullanıcı', 'Rol', 'İşlem', 'Sonuç', 'Ders', 'Açıklama', 'Önceki değer', 'Yeni değer', 'Gerekçe'] as const;
const brief = (v: unknown) => (v === undefined || v === null ? '' : (typeof v === 'string' ? v : JSON.stringify(v)).slice(0, 500));

/** The current filter as CSV (UTF-8 with BOM, ";" separated for Turkish Excel) or XLSX. The export is audited. */
export async function exportAuditLogs(user: UserDocument, q: AuditQuery, format: 'csv' | 'xlsx') {
  const scope = await scopeFor(user, q);
  const rows = await AuditLog.find(buildFilter(scope.filter, q)).sort({ createdAt: -1 }).limit(EXPORT_LIMIT).lean();
  const data = (await present(rows as never, scope.redact)).map((r) => [
    new Date(r.createdAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' }),
    r.actorName,
    r.actorRoleLabel ?? '',
    r.actionLabel,
    r.result === 'BASARISIZ' ? 'Başarısız' : 'Başarılı',
    r.courseCode ?? '',
    r.summary,
    brief(r.before),
    brief(r.after),
    r.reason ?? '',
  ]);
  await audit(user, { action: 'AUDIT_EXPORTED', entityType: 'AuditLog', department: user.department, summary: `${data.length} işlem kaydı ${format.toUpperCase()} olarak indirildi.` });
  // Cells starting with a formula character are neutralised (CSV/Excel formula injection).
  const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
  if (format === 'csv') {
    const cell = (v: string) => `"${safe(v).replace(/"/g, '""')}"`;
    return Buffer.from(`﻿${[COLUMNS as readonly string[], ...data].map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`, 'utf8');
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('İşlem Kayıtları', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(COLUMNS as unknown as string[]).font = { bold: true };
  for (const r of data) ws.addRow(r.map(safe));
  [20, 24, 22, 30, 11, 12, 70, 40, 40, 40].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
