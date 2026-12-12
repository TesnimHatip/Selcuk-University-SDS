import { AcademicTerm, AcademicYear, DepartmentHeadAssignment, Faculty } from '../models/Organization';
import * as org from '../services/organizationService';
import { headDepartmentIds } from '../services/scopeService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { isDean } from '../utils/constants';

// ------------------------------------------------------------------ read (any signed-in user)

export const listFaculties = asyncHandler(async (_req, res) => {
  sendSuccess(res, { faculties: await Faculty.find().sort({ name: 1 }).lean() });
});

/** Dekanlık sees all departments; others see the departments they head (for the department panel). */
export const listDepartments = asyncHandler(async (req, res) => {
  const user = req.user!;
  const filter = isDean(user.role) || req.query.all === 'true' ? {} : { _id: { $in: await headDepartmentIds(user._id) } };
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

export const createDepartment = asyncHandler(async (req, res) => {
  sendSuccess(res, { department: await org.saveDepartment(req.user!, req.body) }, 'Bölüm oluşturuldu.', 201);
});

export const updateDepartment = asyncHandler(async (req, res) => {
  sendSuccess(res, { department: await org.saveDepartment(req.user!, req.body, req.params.id) }, 'Bölüm güncellendi.');
});

export const assignHead = asyncHandler(async (req, res) => {
  await org.assignDepartmentHead(req.user!, req.params.id, req.body.userId, req.body.note);
  sendSuccess(res, { departments: await org.listDepartmentsWithHeads() }, 'Bölüm başkanı atandı.');
});

export const endHead = asyncHandler(async (req, res) => {
  await org.endDepartmentHead(req.user!, req.params.id, req.body?.note);
  sendSuccess(res, { departments: await org.listDepartmentsWithHeads() }, 'Bölüm başkanlığı sonlandırıldı.');
});

export const headHistory = asyncHandler(async (req, res) => {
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

export const listLegacyCourses = asyncHandler(async (_req, res) => {
  sendSuccess(res, { courses: await org.listLegacyCourses() });
});

export const mapLegacyCourse = asyncHandler(async (req, res) => {
  const course = await org.mapLegacyCourse(req.user!, req.params.id, req.body.termId, req.body.departmentId);
  sendSuccess(res, { course }, 'Ders kaydı döneme ve bölüme eşleştirildi.');
});
