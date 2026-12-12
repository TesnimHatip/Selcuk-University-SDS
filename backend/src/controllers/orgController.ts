import type { Request } from 'express';
import { AcademicTerm, AcademicYear, DepartmentHeadAssignment, Faculty } from '../models/Organization';
import * as org from '../services/organizationService';
import { assertFacultyDepartment, requireFaculty, visibleDepartmentIds } from '../services/scopeService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { ROLES, effectiveRole, isDean } from '../utils/constants';
import { AppError } from '../utils/AppError';

// ------------------------------------------------------------------ read (any signed-in user)

/** Bilgi İşlem sees every faculty; a dean only the own one. */
export const listFaculties = asyncHandler(async (req, res) => {
  const filter = isDean(req.user!.role) ? { _id: await requireFaculty(req.user!) } : {};
  sendSuccess(res, { faculties: await Faculty.find(filter).sort({ name: 1 }).lean() });
});

/** Dekanlık: departments of the own faculty; Bilgi İşlem: all; others: the departments they head. */
export const listDepartments = asyncHandler(async (req, res) => {
  const user = req.user!;
  const filter = effectiveRole(user.role) === ROLES.BILGI_ISLEM ? {} : { _id: { $in: await visibleDepartmentIds(user) } };
  sendSuccess(res, { departments: await org.listDepartmentsWithHeads(filter) });
});

export const listTerms = asyncHandler(async (_req, res) => {
  const [terms, years] = await Promise.all([
    AcademicTerm.find().sort({ order: -1 }).populate('statusHistory.changedBy', 'name surname').lean(),
    AcademicYear.find().sort({ startYear: -1 }).lean(),
  ]);
  sendSuccess(res, { terms, academicYears: years });
});

// ------------------------------------------------------------------ write (Dekanlık)

export const createFaculty = asyncHandler(async (req, res) => {
  sendSuccess(res, { faculty: await org.saveFaculty(req.user!, req.body) }, 'Fakülte oluşturuldu.', 201);
});

export const updateFaculty = asyncHandler(async (req, res) => {
  sendSuccess(res, { faculty: await org.saveFaculty(req.user!, req.body, req.params.id) }, 'Fakülte güncellendi.');
});

/** Departments are created and edited only inside the dean's own faculty. */
async function assertOwnFaculty(req: Request) {
  if (String(await requireFaculty(req.user!)) !== String(req.body.faculty)) {
    throw AppError.forbidden('Yalnızca kendi fakültenizin bölümlerini yönetebilirsiniz.', 'FACULTY_ACCESS_DENIED');
  }
  if (req.params.id) await assertFacultyDepartment(req.user!, req.params.id);
}

export const createDepartment = asyncHandler(async (req, res) => {
  await assertOwnFaculty(req);
  sendSuccess(res, { department: await org.saveDepartment(req.user!, req.body) }, 'Bölüm oluşturuldu.', 201);
});

export const updateDepartment = asyncHandler(async (req, res) => {
  await assertOwnFaculty(req);
  sendSuccess(res, { department: await org.saveDepartment(req.user!, req.body, req.params.id) }, 'Bölüm güncellendi.');
});

export const assignHead = asyncHandler(async (req, res) => {
  const department = await assertFacultyDepartment(req.user!, req.params.id);
  await org.assignDepartmentHead(req.user!, req.params.id, req.body.userId, req.body.note);
  sendSuccess(res, { departments: await org.listDepartmentsWithHeads({ faculty: department.faculty }) }, 'Bölüm başkanı atandı.');
});

export const endHead = asyncHandler(async (req, res) => {
  const department = await assertFacultyDepartment(req.user!, req.params.id);
  await org.endDepartmentHead(req.user!, req.params.id, req.body?.note);
  sendSuccess(res, { departments: await org.listDepartmentsWithHeads({ faculty: department.faculty }) }, 'Bölüm başkanlığı sonlandırıldı.');
});

export const headHistory = asyncHandler(async (req, res) => {
  await assertFacultyDepartment(req.user!, req.params.id);
  const history = await DepartmentHeadAssignment.find({ department: req.params.id })
    .sort({ assignedAt: -1 })
    .populate('user', 'name surname email')
    .populate('assignedBy', 'name surname')
    .populate('endedBy', 'name surname')
    .lean();
  sendSuccess(res, { history });
});

export const createAcademicYear = asyncHandler(async (req, res) => {
  sendSuccess(res, { academicYear: await org.createAcademicYear(req.user!, req.body.code) }, 'Akademik yıl eklendi.', 201);
});

export const createTerm = asyncHandler(async (req, res) => {
  sendSuccess(res, { term: await org.createTerm(req.user!, req.body.academicYear, req.body.season) }, 'Akademik dönem taslak olarak oluşturuldu.', 201);
});

export const changeTermStatus = asyncHandler(async (req, res) => {
  const { term, snapshot } = await org.changeTermStatus(req.user!, req.params.id, req.body.status, req.body.note);
  sendSuccess(
    res,
    { term, snapshot },
    snapshot ? `Dönem arşivlendi. ${snapshot.finalized} dersin dönem sonu sonuçları arşive sabitlendi.` : 'Dönem durumu güncellendi.',
  );
});

// ------------------------------------------------------------------ legacy records (Bölüm Başkanlığı)

export const listLegacyCourses = asyncHandler(async (req, res) => {
  sendSuccess(res, { courses: await org.listLegacyCourses(req.user!) });
});

export const mapLegacyCourse = asyncHandler(async (req, res) => {
  const course = await org.mapLegacyCourse(req.user!, req.params.id, req.body.termId, req.body.departmentId);
  sendSuccess(res, { course }, 'Ders kaydı döneme ve bölüme eşleştirildi.');
});
