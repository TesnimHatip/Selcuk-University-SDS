import type { Request } from 'express';
import { BolognaImport, CourseDefinition } from '../models/Bologna';
import { Course } from '../models/Course';
import type { DepartmentDocument } from '../models/Organization';
import { User } from '../models/User';
import { consumeUpload } from '../middleware/upload';
import * as bologna from '../services/bologna/bolognaService';
import { parseBolognaFile } from '../services/bologna/bolognaParser';
import { fetchFromProvider, listProviders } from '../services/bologna/bolognaProviders';
import * as courseService from '../services/courseService';
import * as policyService from '../services/policyService';
import { assertDepartmentHead } from '../services/scopeService';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import { RESPONSIBLE_ELIGIBLE_ROLES, storedRolesFor } from '../utils/constants';

/**
 * Bölüm Başkanlığı panel. Every handler first verifies an ACTIVE head
 * assignment for :departmentId, so a head cannot act on another department
 * by changing the URL.
 */
const departmentOf = (req: Request) => assertDepartmentHead(req.user!, req.params.departmentId);

// ------------------------------------------------------------------ catalogue

export const listDefinitions = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const definitions = await CourseDefinition.find({ department: department._id }).sort({ semester: 1, code: 1 }).lean();
  sendSuccess(res, { department, definitions });
});

export const definitionHistory = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  sendSuccess(res, await bologna.definitionHistory(department._id, req.params.definitionId));
});

// ------------------------------------------------------------------ Bologna import

export const providers = asyncHandler(async (req, res) => {
  await departmentOf(req);
  sendSuccess(res, { providers: listProviders() });
});

export const fetchBologna = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const id = req.body.provider as 'SELCUK_WEB' | 'API' | 'SYNTHETIC';
  const parsed = await fetchFromProvider(id, department, { programUrl: req.body.programUrl });
  const label =
    id === 'SELCUK_WEB' ? `Selçuk Üniversitesi Bologna sitesi: ${parsed.sourceUrl}` : id === 'API' ? 'Resmî Bologna servisi' : 'Sentetik geliştirme verisi (gerçek Bologna verisi değildir)';
  const { sourceUrl: _url, ...data } = parsed;
  const batch = await bologna.createImport(req.user!, department, data, { type: id === 'SELCUK_WEB' ? 'WEB' : id, label, format: 'JSON' });
  sendSuccess(res, { import: batch }, 'Veriler alındı. Değişiklikleri inceleyip onaylayın.', 201);
});

export const importFile = asyncHandler(async (req, res) => {
  const department: DepartmentDocument = await departmentOf(req);
  const upload = await consumeUpload(req.file);
  const parsed = await parseBolognaFile(upload.buffer, upload.originalName);
  const batch = await bologna.createImport(req.user!, department, parsed, {
    type: 'FILE',
    label: `Dosya: ${upload.originalName}`,
    fileName: upload.originalName,
    sha256: upload.sha256,
    format: parsed.format,
  });
  sendSuccess(res, { import: batch }, 'Dosya okundu. Değişiklikleri inceleyip onaylayın.', 201);
});

export const listImports = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const imports = await BolognaImport.find({ department: department._id })
    .select('-items.incoming')
    .sort({ createdAt: -1 })
    .limit(30)
    .populate('createdBy', 'name surname')
    .populate('decidedBy', 'name surname')
    .lean();
  sendSuccess(res, { imports });
});

export const getImport = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const batch = await BolognaImport.findOne({ _id: req.params.importId, department: department._id })
    .populate('createdBy', 'name surname')
    .populate('decidedBy', 'name surname')
    .lean();
  if (!batch) throw AppError.notFound('İçe aktarma kaydı bulunamadı.');
  sendSuccess(res, { import: batch });
});

export const applyImport = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const batch = await bologna.applyImport(req.user!, department, req.params.importId, req.body.selectedCodes, req.body.note);
  sendSuccess(res, { import: batch }, `${batch.appliedCount} değişiklik onaylandı ve uygulandı.`);
});

export const rejectImport = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const batch = await bologna.rejectImport(req.user!, department, req.params.importId, req.body?.note);
  sendSuccess(res, { import: batch }, 'İçe aktarma reddedildi; hiçbir kayıt değişmedi.');
});

// ------------------------------------------------------------------ offerings (Ders Açma / Kapatma)

export const listOfferings = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  sendSuccess(res, await courseService.listTermOfferings(department._id, String(req.query.termId)));
});

export const setOfferingStatus = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const { termId, definitionId, status, reason } = req.body;
  const offering = await courseService.setOfferingStatus(req.user!, department._id, termId, definitionId, status, reason);
  sendSuccess(res, { offering }, status === 'AKTIF' ? 'Ders bu dönem için açıldı.' : 'Ders bu dönem için kapatıldı (pasif).');
});

async function offeringOf(req: Request) {
  const department = await departmentOf(req);
  const course = await Course.findOne({ _id: req.params.courseId, department: department._id });
  if (!course) throw AppError.notFound('Ders açılışı bu bölümde bulunamadı.');
  return course;
}

export const eligibleInstructors = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  const users = await User.find(courseService.teachingEligibilityFilter(department._id))
    .select('name surname email role department')
    .sort({ surname: 1, name: 1 })
    .lean();
  sendSuccess(res, { users });
});

export const offeringAssignments = asyncHandler(async (req, res) => {
  const course = await offeringOf(req);
  sendSuccess(res, { assignments: await courseService.listAssignments(course._id) });
});

export const setInstructors = asyncHandler(async (req, res) => {
  const course = await offeringOf(req);
  const updated = await courseService.setResponsibleInstructors(req.user!, course, req.body.instructorIds);
  sendSuccess(res, { course: updated }, 'Dersin öğretim elemanları güncellendi.');
});

export const offeringPolicy = asyncHandler(async (req, res) => {
  const course = await offeringOf(req);
  const [policy, history] = await Promise.all([policyService.resolvePolicy(course), policyService.listOfferingPolicies(course._id)]);
  sendSuccess(res, { policy, history });
});

export const saveOfferingPolicy = asyncHandler(async (req, res) => {
  const course = await offeringOf(req);
  await policyService.saveOfferingPolicy(req.user!, course, req.body);
  const [policy, history] = await Promise.all([policyService.resolvePolicy(course), policyService.listOfferingPolicies(course._id)]);
  sendSuccess(res, { policy, history }, 'Değerlendirme planı kaydedildi.');
});

// ------------------------------------------------------------------ monitoring

export const completion = asyncHandler(async (req, res) => {
  const department = await departmentOf(req);
  sendSuccess(res, { offerings: await courseService.departmentCompletion(department._id, String(req.query.termId)) });
});
