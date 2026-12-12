import { CourseDefinition } from '../models/Bologna';
import { Course } from '../models/Course';
import { CourseInstructor } from '../models/CourseInstructor';
import { Exam } from '../models/Exam';
import {
  AcademicTerm,
  AcademicYear,
  Department,
  DepartmentHeadAssignment,
  Faculty,
  termLabel,
} from '../models/Organization';
import { User, type UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import {
  ROLES,
  TERM_STATUS_LABELS,
  TERM_TRANSITIONS,
  effectiveRole,
  isValidAcademicYear,
  type TermSeason,
  type TermStatus,
} from '../utils/constants';
import { audit, displayName } from './auditService';
import { assertDepartmentHead, facultyOfDepartment, headDepartmentIds, userScopeFilter } from './scopeService';
import { snapshotTermEvaluations } from './termEvaluationService';

// ------------------------------------------------------------------ faculties

export async function saveFaculty(actor: UserDocument, input: { code: string; name: string; isActive?: boolean }, id?: string) {
  const code = input.code.trim().toUpperCase();
  const dup = await Faculty.exists({ code, ...(id && { _id: { $ne: id } }) });
  if (dup) throw AppError.conflict('Bu fakülte kodu zaten kullanılıyor.');
  const faculty = id ? await Faculty.findById(id) : new Faculty({ createdBy: actor._id });
  if (!faculty) throw AppError.notFound('Fakülte bulunamadı.');
  const before = id ? { code: faculty.code, name: faculty.name, isActive: faculty.isActive } : undefined;
  faculty.set({ code, name: input.name.trim(), ...(input.isActive !== undefined && { isActive: input.isActive }) });
  await faculty.save();
  await audit(actor, {
    action: 'FACULTY_SAVED',
    entityType: 'Faculty',
    entityId: faculty._id,
    faculty: faculty._id,
    summary: `${faculty.code} - ${faculty.name} ${id ? 'güncellendi' : 'oluşturuldu'}.`,
    before,
    after: { code: faculty.code, name: faculty.name, isActive: faculty.isActive },
  });
  return faculty;
}

// ------------------------------------------------------------------ departments

export async function saveDepartment(
  actor: UserDocument,
  input: { faculty: string; code: string; name: string; isActive?: boolean },
  id?: string,
) {
  const faculty = await Faculty.findById(input.faculty);
  if (!faculty) throw AppError.badRequest('Seçilen fakülte bulunamadı.');
  const code = input.code.trim().toUpperCase();
  const dup = await Department.exists({ faculty: faculty._id, code, ...(id && { _id: { $ne: id } }) });
  if (dup) throw AppError.conflict('Bu bölüm kodu seçilen fakültede zaten kullanılıyor.');
  const department = id ? await Department.findById(id) : new Department({ createdBy: actor._id });
  if (!department) throw AppError.notFound('Bölüm bulunamadı.');
  const before = id ? { faculty: department.faculty, code: department.code, name: department.name, isActive: department.isActive } : undefined;
  department.set({ faculty: faculty._id, code, name: input.name.trim(), ...(input.isActive !== undefined && { isActive: input.isActive }) });
  await department.save();
  await audit(actor, {
    action: 'DEPARTMENT_SAVED',
    entityType: 'Department',
    entityId: department._id,
    department: department._id,
    summary: `${faculty.name} / ${department.name} bölümü ${id ? 'güncellendi' : 'oluşturuldu'}.`,
    before,
    after: { faculty: faculty._id, code, name: department.name, isActive: department.isActive },
  });
  return department;
}

export async function listDepartmentsWithHeads(filter: Record<string, unknown> = {}) {
  const departments = await Department.find(filter).sort({ name: 1 }).populate('faculty', 'code name').lean();
  const heads = await DepartmentHeadAssignment.find({ department: { $in: departments.map((d) => d._id) }, status: 'AKTIF' })
    .populate('user', 'name surname email')
    .lean();
  const headByDept = new Map(heads.map((h) => [h.department.toString(), h]));
  return departments.map((d) => ({ ...d, head: headByDept.get(d._id.toString()) ?? null }));
}

// ------------------------------------------------------------------ department heads

/** Keeps the functional role in line with active head assignments. */
async function syncHeadRole(user: UserDocument) {
  const role = effectiveRole(user.role);
  if (role === ROLES.DEKANLIK) return; // Dekanlık keeps its own role (it may also head a department).
  const heads = await DepartmentHeadAssignment.countDocuments({ user: user._id, status: 'AKTIF' });
  const next = heads > 0 ? ROLES.BOLUM_BASKANI : role === ROLES.BOLUM_BASKANI ? ROLES.OGRETIM_ELEMANI : role;
  if (next !== user.role) {
    const before = user.role;
    user.role = next;
    await user.save();
    return { before, after: next };
  }
}

export async function assignDepartmentHead(actor: UserDocument, departmentId: string, userId: string, note?: string) {
  const department = await Department.findById(departmentId);
  if (!department) throw AppError.notFound('Bölüm bulunamadı.');
  const user = await User.findById(userId);
  if (!user || !user.isActive) throw AppError.badRequest('Seçilen kullanıcı bulunamadı veya pasif durumda.');
  if (!(await User.exists({ $and: [{ _id: user._id }, await userScopeFilter(actor)] }))) {
    throw AppError.forbidden('Yalnızca kendi fakültenizdeki kullanıcıları bölüm başkanı atayabilirsiniz.', 'USER_SCOPE_DENIED');
  }
  const homeFaculty = await facultyOfDepartment(user.department);
  if (homeFaculty && !homeFaculty.equals(department.faculty)) throw AppError.badRequest('Seçilen kullanıcı başka bir fakültede görevli.');
  const role = effectiveRole(user.role);
  if (role === ROLES.BILGI_ISLEM) throw AppError.badRequest('Bilgi İşlem Yöneticisi bölüm başkanı olarak atanamaz.');
  if (role === ROLES.YARDIMCI_OGRETIM_ELEMANI) {
    throw AppError.badRequest('Yardımcı öğretim elemanı bölüm başkanı olarak atanamaz.');
  }

  const now = new Date();
  const current = await DepartmentHeadAssignment.findOne({ department: department._id, status: 'AKTIF' });
  if (current?.user.equals(user._id)) throw AppError.badRequest('Bu kullanıcı zaten bölüm başkanı.');
  if (current) {
    current.set({ status: 'SONA_ERDI', endedBy: actor._id, endedAt: now });
    await current.save();
    const previous = await User.findById(current.user);
    if (previous) await syncHeadRole(previous);
    await audit(actor, {
      action: 'DEPARTMENT_HEAD_ENDED',
      entityType: 'DepartmentHeadAssignment',
      entityId: current._id,
      department: department._id,
      summary: `${department.name}: ${displayName(previous)} bölüm başkanlığı sona erdi (yeni atama).`,
    });
  }
  const assignment = await DepartmentHeadAssignment.create({
    department: department._id,
    user: user._id,
    assignedBy: actor._id,
    assignedAt: now,
    note,
  });
  if (!user.department) user.department = department._id;
  await user.save();
  const roleChange = await syncHeadRole(user);
  await audit(actor, {
    action: 'DEPARTMENT_HEAD_ASSIGNED',
    entityType: 'DepartmentHeadAssignment',
    entityId: assignment._id,
    department: department._id,
    summary: `${department.name} bölüm başkanı olarak ${displayName(user)} atandı.`,
    before: current ? { user: current.user } : null,
    after: { user: user._id, roleChange },
    reason: note,
  });
  return assignment;
}

export async function endDepartmentHead(actor: UserDocument, departmentId: string, note?: string) {
  const current = await DepartmentHeadAssignment.findOne({ department: departmentId, status: 'AKTIF' });
  if (!current) throw AppError.badRequest('Bu bölümün aktif bir başkanı bulunmuyor.');
  current.set({ status: 'SONA_ERDI', endedBy: actor._id, endedAt: new Date(), note: note ?? current.note });
  await current.save();
  const user = await User.findById(current.user);
  if (user) await syncHeadRole(user);
  await audit(actor, {
    action: 'DEPARTMENT_HEAD_ENDED',
    entityType: 'DepartmentHeadAssignment',
    entityId: current._id,
    department: current.department,
    summary: `${displayName(user)} için bölüm başkanlığı sonlandırıldı.`,
    reason: note,
  });
  return current;
}

// ------------------------------------------------------------------ academic years and terms

export async function createAcademicYear(actor: UserDocument, code: string) {
  if (!isValidAcademicYear(code)) throw AppError.badRequest('Akademik yıl 2026-2027 biçiminde olmalıdır.');
  if (await AcademicYear.exists({ code })) throw AppError.conflict('Bu akademik yıl zaten tanımlı.');
  return AcademicYear.create({ code, startYear: Number(code.slice(0, 4)), createdBy: actor._id });
}

export async function createTerm(actor: UserDocument, academicYear: string, season: TermSeason) {
  if (!(await AcademicYear.exists({ code: academicYear }))) {
    await createAcademicYear(actor, academicYear);
  }
  if (await AcademicTerm.exists({ academicYear, season })) throw AppError.conflict('Bu akademik dönem zaten tanımlı.');
  const term = await AcademicTerm.create({
    academicYear,
    season,
    status: 'TASLAK',
    statusHistory: [{ from: null, to: 'TASLAK', changedBy: actor._id, changedAt: new Date() }],
    createdBy: actor._id,
  });
  await audit(actor, { action: 'TERM_CREATED', entityType: 'AcademicTerm', entityId: term._id, summary: `${termLabel(term)} dönemi taslak olarak oluşturuldu.` });
  return term;
}

/**
 * Lifecycle: TASLAK -> ACIK -> KAPALI -> ARSIV (KAPALI may be reopened).
 * Archiving first freezes the term-end results of every offering, so later
 * rule changes cannot alter the archive.
 */
export async function changeTermStatus(actor: UserDocument, termId: string, to: TermStatus, note?: string) {
  const term = await AcademicTerm.findById(termId);
  if (!term) throw AppError.notFound('Akademik dönem bulunamadı.');
  const from = term.status;
  if (!TERM_TRANSITIONS[from].includes(to)) {
    throw AppError.badRequest(`Dönem "${TERM_STATUS_LABELS[from]}" durumundan "${TERM_STATUS_LABELS[to]}" durumuna geçirilemez.`);
  }
  let snapshot: { offerings: number; finalized: number } | undefined;
  if (to === 'ARSIV') snapshot = await snapshotTermEvaluations(term._id, actor);
  term.status = to;
  term.statusHistory.push({ from, to, changedBy: actor._id, changedAt: new Date(), note });
  await term.save();
  await audit(actor, {
    action: 'TERM_STATUS_CHANGED',
    entityType: 'AcademicTerm',
    entityId: term._id,
    summary: `${termLabel(term)}: ${TERM_STATUS_LABELS[from]} → ${TERM_STATUS_LABELS[to]}${snapshot ? ` (${snapshot.finalized} dersin dönem sonu sonucu arşive alındı)` : ''}.`,
    before: { status: from },
    after: { status: to },
    reason: note,
  });
  return { term, snapshot };
}

// ------------------------------------------------------------------ legacy mapping

/**
 * Phase 1/2 courses without a term, limited to those that belong to the head's department: the
 * code is in its Bologna catalogue, or one of the instructors works there. A record with neither
 * link is shown to every head, because nobody else could place it.
 */
export async function listLegacyCourses(actor: UserDocument) {
  const departments = await headDepartmentIds(actor._id);
  if (!departments.length) return [];
  const mine = (id: unknown) => departments.some((d) => d.equals(id as string));
  const [courses, codes] = await Promise.all([
    Course.find({ term: null }).sort({ academicYear: -1, courseCode: 1 }).populate<{ instructors: { _id: unknown; name: string; surname: string; department: unknown }[] }>('instructors', 'name surname department').lean(),
    CourseDefinition.find().select('code department').lean(),
  ]);
  return courses.filter((c) => {
    if (c.department) return mine(c.department);
    const owners = codes.filter((d) => d.code === c.courseCode).map((d) => d.department);
    if (owners.length) return owners.some(mine);
    const homes = c.instructors.map((i) => i.department).filter(Boolean);
    return homes.length ? homes.some(mine) : true;
  });
}

/**
 * Explicitly maps a legacy course to a term and department chosen by the
 * department head (only the own department). The term must belong to the course's academic year; nothing is
 * inferred automatically.
 */
export async function mapLegacyCourse(actor: UserDocument, courseId: string, termId: string, departmentId: string) {
  await assertDepartmentHead(actor, departmentId);
  const course = await Course.findById(courseId);
  if (!course) throw AppError.notFound('Ders bulunamadı.');
  if (!course.term && !(await listLegacyCourses(actor)).some((c) => c._id.equals(course._id))) {
    throw AppError.forbidden('Bu ders kaydı sizin bölümünüze ait görünmüyor.', 'DEPARTMENT_ACCESS_DENIED');
  }
  if (course.term) throw AppError.badRequest('Bu ders zaten bir döneme bağlı.');
  const term = await AcademicTerm.findById(termId);
  if (!term) throw AppError.badRequest('Seçilen dönem bulunamadı.');
  if (term.academicYear !== course.academicYear) {
    throw AppError.badRequest(`Ders ${course.academicYear} akademik yılına ait; yalnızca bu yılın dönemlerine eşleştirilebilir.`);
  }
  const department = await Department.findById(departmentId);
  if (!department) throw AppError.badRequest('Seçilen bölüm bulunamadı.');
  const clash = await Course.exists({ _id: { $ne: course._id }, courseCode: course.courseCode, term: term._id });
  if (clash) throw AppError.conflict(`${course.courseCode} dersi ${termLabel(term)} döneminde zaten açılmış.`);

  course.term = term._id;
  course.department = department._id;
  await course.save();
  await CourseInstructor.updateMany({ course: course._id }, { $set: { term: term._id } });
  await Exam.updateMany({ course: course._id }, { $set: { term: term._id } });
  await audit(actor, {
    action: 'LEGACY_COURSE_MAPPED',
    entityType: 'Course',
    entityId: course._id,
    course: course._id,
    department: department._id,
    summary: `${course.courseCode} (${course.academicYear}) → ${termLabel(term)}, ${department.name}.`,
    before: { term: null, department: null },
    after: { term: term._id, department: department._id },
  });
  return course;
}

