import { Types } from 'mongoose';
import { Course } from '../models/Course';
import { AuditLog } from '../models/Governance';
import { ErrorLog } from '../models/History';
import { AcademicTerm } from '../models/Organization';
import { PasswordResetRequest } from '../models/PasswordResetRequest';
import { User, type UserDocument } from '../models/User';
import { audit, displayName } from '../services/auditService';
import * as courseService from '../services/courseService';
import * as opticalTemplates from '../services/opticalTemplateService';
import * as policyService from '../services/policyService';
import { assertCanManageUser, headDepartmentIds, visibleDepartmentIds } from '../services/scopeService';
import { getSettings, updateSettings } from '../services/settingsService';
import * as userService from '../services/userService';
import { consumeUpload } from '../middleware/upload';
import { sendSuccess } from '../utils/apiResponse';
import { AppError } from '../utils/AppError';
import { asyncHandler } from '../utils/asyncHandler';
import {
  RESET_REQUEST_STATUS,
  ROLES,
  ROLE_LABELS,
  isDean,
  storedRolesFor,
  type Role,
} from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { escapeRegex } from '../utils/text';
import { opticalLayoutSchema } from '../validators/adminValidators';

const USER_SUMMARY_FIELDS = 'name surname email personnelNumber role isActive department';

/** Users the actor may see: everybody for Dekanlık, members of headed departments for a department head. */
async function userScopeFilter(actor: UserDocument): Promise<Record<string, unknown>> {
  if (isDean(actor.role)) return {};
  return { department: { $in: await headDepartmentIds(actor._id) } };
}

// ---------------------------------------------------------------- overview

export const getOverview = asyncHandler(async (req, res) => {
  const scope = await userScopeFilter(req.user!);
  const departments = await visibleDepartmentIds(req.user!);
  const courseScope = departments === 'ALL' ? {} : { department: { $in: departments } };
  const openTerms = await AcademicTerm.find({ status: 'ACIK' }).select('_id academicYear season').lean();
  const scopedUserIds = isDean(req.user!.role) ? null : (await User.find(scope).select('_id').lean()).map((u) => u._id);
  const [userCount, activeUserCount, deanCount, instructorCount, pendingResetCount, activeOfferingCount, legacyCourseCount] = await Promise.all([
    User.countDocuments(scope),
    User.countDocuments({ ...scope, isActive: true }),
    User.countDocuments({ role: { $in: storedRolesFor([ROLES.DEKANLIK]) }, isActive: true }),
    User.countDocuments({ ...scope, role: { $in: storedRolesFor([ROLES.OGRETIM_ELEMANI, ROLES.YARDIMCI_OGRETIM_ELEMANI, ROLES.BOLUM_BASKANI]) }, isActive: true }),
    PasswordResetRequest.countDocuments({ status: RESET_REQUEST_STATUS.BEKLEYEN, ...(scopedUserIds && { user: { $in: scopedUserIds } }) }),
    Course.countDocuments({ ...courseScope, term: { $in: openTerms.map((t) => t._id) }, offeringStatus: 'AKTIF' }),
    isDean(req.user!.role) ? Course.countDocuments({ term: null }) : Promise.resolve(0),
  ]);
  sendSuccess(res, {
    openTerms,
    userCount,
    activeUserCount,
    deanCount,
    instructorCount,
    pendingResetCount,
    activeOfferingCount,
    legacyCourseCount,
  });
});

// ---------------------------------------------------------------- users

export const listUsers = asyncHandler(async (req, res) => {
  const { search, role, status, departmentId } = req.query as { search?: string; role?: Role; status?: 'aktif' | 'pasif'; departmentId?: string };
  const filter: Record<string, unknown> = { ...(await userScopeFilter(req.user!)) };
  if (role) filter.role = { $in: storedRolesFor([role]) };
  if (status) filter.isActive = status === 'aktif';
  if (departmentId) filter.$and = [{ department: new Types.ObjectId(departmentId) }];
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: pattern }, { surname: pattern }, { email: pattern }, { personnelNumber: pattern }];
  }
  const users = await User.find(filter).sort({ surname: 1, name: 1 }).populate('department', 'code name');
  sendSuccess(res, { users });
});

/** Roles a department head may give: only teaching staff of their own department. */
const HEAD_ASSIGNABLE_ROLES: Role[] = [ROLES.OGRETIM_ELEMANI, ROLES.YARDIMCI_OGRETIM_ELEMANI];

async function checkDepartmentForActor(actor: UserDocument, departmentId: string | null | undefined) {
  if (isDean(actor.role)) return;
  const heads = await headDepartmentIds(actor._id);
  if (!departmentId || !heads.some((d) => d.equals(departmentId))) {
    throw AppError.forbidden('Yalnızca başkanı olduğunuz bölümlere kullanıcı ekleyebilirsiniz.', 'USER_SCOPE_DENIED');
  }
}

export const createUser = asyncHandler(async (req, res) => {
  const actor = req.user!;
  const { role, department, ...rest } = req.body as { role: Role; department?: string | null };
  if (role === ROLES.BOLUM_BASKANI) {
    throw AppError.badRequest('Bölüm başkanlığı yetkisi "Bölüm Başkanı Atama" ekranından verilir. Kullanıcıyı öğretim elemanı olarak oluşturun.');
  }
  if (!isDean(actor.role) && !HEAD_ASSIGNABLE_ROLES.includes(role)) {
    throw AppError.forbidden('Bölüm başkanı yalnızca öğretim elemanı veya yardımcı öğretim elemanı hesabı oluşturabilir.');
  }
  await checkDepartmentForActor(actor, department);
  const temporaryPassword = generateTemporaryPassword();
  const user = await User.create({
    ...rest,
    role,
    department: department ?? null,
    passwordHash: await hashPassword(temporaryPassword),
    mustChangePassword: true,
    isActive: true,
  });
  await audit(actor, {
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user._id,
    department: user.department,
    summary: `${displayName(user)} (${ROLE_LABELS[role]}) hesabı oluşturuldu.`,
  });
  sendSuccess(res, { user, temporaryPassword }, 'Kullanıcı oluşturuldu. Geçici şifreyi kullanıcıya iletin.', 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await userService.findUserOrFail(req.params.id);
  await assertCanManageUser(req.user!, user);
  if ('department' in req.body) await checkDepartmentForActor(req.user!, req.body.department);
  const before = { name: user.name, surname: user.surname, email: user.email, personnelNumber: user.personnelNumber, department: user.department };
  user.set(req.body);
  await user.save();
  await audit(req.user!, { action: 'USER_UPDATED', entityType: 'User', entityId: user._id, department: user.department, summary: `${displayName(user)} bilgileri güncellendi.`, before, after: req.body });
  sendSuccess(res, { user }, 'Kullanıcı bilgileri güncellendi.');
});

export const updateUserStatus = asyncHandler(async (req, res) => {
  const target = await userService.findUserOrFail(req.params.id);
  await assertCanManageUser(req.user!, target);
  const user = await userService.setUserActive(req.user!, target, req.body.isActive);
  sendSuccess(res, { user }, user.isActive ? 'Kullanıcı aktif hale getirildi.' : 'Kullanıcı pasif hale getirildi.');
});

export const updateUserRole = asyncHandler(async (req, res) => {
  const target = await userService.findUserOrFail(req.params.id);
  await assertCanManageUser(req.user!, target);
  const role = req.body.role as Role;
  if (!isDean(req.user!.role) && !HEAD_ASSIGNABLE_ROLES.includes(role)) {
    throw AppError.forbidden('Bölüm başkanı yalnızca öğretim elemanı ve yardımcı öğretim elemanı rolleri arasında değişiklik yapabilir.');
  }
  const user = await userService.setUserRole(req.user!, target, role);
  sendSuccess(res, { user }, 'Kullanıcı yetkisi güncellendi.');
});

export const resetUserPassword = asyncHandler(async (req, res) => {
  const target = await userService.findUserOrFail(req.params.id);
  await assertCanManageUser(req.user!, target);
  const { user, temporaryPassword } = await userService.assignTemporaryPassword(req.params.id, req.user!);
  sendSuccess(res, { user, temporaryPassword }, 'Geçici şifre oluşturuldu. Kullanıcı ilk girişte şifresini değiştirecek.');
});

// ---------------------------------------------------------------- password reset requests

export const listResetRequests = asyncHandler(async (req, res) => {
  const { status } = req.query as { status?: string };
  const filter: Record<string, unknown> = status ? { status } : {};
  if (!isDean(req.user!.role)) {
    const users = await User.find(await userScopeFilter(req.user!)).select('_id').lean();
    filter.user = { $in: users.map((u) => u._id) };
  }
  const requests = await PasswordResetRequest.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .populate('user', USER_SUMMARY_FIELDS)
    .populate('handledBy', 'name surname');
  sendSuccess(res, { requests });
});

async function findPendingRequest(actor: UserDocument, id: string) {
  const request = await PasswordResetRequest.findById(id);
  if (!request) throw AppError.notFound('Şifre sıfırlama talebi bulunamadı.');
  const target = await userService.findUserOrFail(request.user.toString());
  await assertCanManageUser(actor, target);
  if (request.status !== RESET_REQUEST_STATUS.BEKLEYEN) {
    throw AppError.badRequest('Bu talep daha önce sonuçlandırılmış.');
  }
  return request;
}

export const approveResetRequest = asyncHandler(async (req, res) => {
  const request = await findPendingRequest(req.user!, req.params.id);
  const { temporaryPassword } = await userService.assignTemporaryPassword(request.user.toString(), req.user!);

  request.status = RESET_REQUEST_STATUS.ONAYLANAN;
  request.handledBy = req.user!._id;
  request.handledAt = new Date();
  await request.save();
  await request.populate('user', USER_SUMMARY_FIELDS);

  sendSuccess(res, { request, temporaryPassword }, 'Talep onaylandı. Geçici şifreyi kullanıcıya iletin.');
});

export const rejectResetRequest = asyncHandler(async (req, res) => {
  const request = await findPendingRequest(req.user!, req.params.id);
  request.status = RESET_REQUEST_STATUS.REDDEDILEN;
  request.handledBy = req.user!._id;
  request.handledAt = new Date();
  request.note = req.body.note;
  await request.save();
  await request.populate('user', USER_SUMMARY_FIELDS);
  sendSuccess(res, { request }, 'Talep reddedildi.');
});

// ---------------------------------------------------------------- course offerings (read-only faculty overview)

export const listAllCourses = asyncHandler(async (req, res) => {
  const { academicYear, termId, departmentId, search } = req.query as { academicYear?: string; termId?: string; departmentId?: string; search?: string };
  const filter: Record<string, unknown> = {};
  if (academicYear) filter.academicYear = academicYear;
  if (termId) filter.term = new Types.ObjectId(termId);
  if (departmentId) filter.department = new Types.ObjectId(departmentId);
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ courseCode: pattern }, { courseName: pattern }];
  }
  const courses = await Course.find(filter)
    .sort({ academicYear: -1, courseCode: 1 })
    .populate('instructors', courseService.INSTRUCTOR_FIELDS)
    .populate('term', 'academicYear season status')
    .populate('department', 'code name');
  sendSuccess(res, { courses });
});

// ---------------------------------------------------------------- system settings (legacy Phase 1 settings)

export const getSystemSettings = asyncHandler(async (_req, res) => {
  sendSuccess(res, { settings: await getSettings() });
});

export const updateSystemSettings = asyncHandler(async (req, res) => {
  const before = (await getSettings()).toObject();
  const settings = await updateSettings(req.body, req.user!._id);
  await audit(req.user!, {
    action: 'SETTINGS_SAVED',
    entityType: 'SystemSettings',
    summary: `Sistem ayarları güncellendi (${Object.keys(req.body).join(', ')}).`,
    before: Object.fromEntries(Object.keys(req.body).map((k) => [k, (before as unknown as Record<string, unknown>)[k]])),
    after: req.body,
  });
  sendSuccess(res, { settings }, 'Sistem ayarları kaydedildi.');
});

// ---------------------------------------------------------------- optical templates

export const listOpticalTemplates = asyncHandler(async (req, res) => {
  sendSuccess(res, { templates: await opticalTemplates.listTemplates(req.query.active === 'true') });
});

export const saveOpticalTemplate = asyncHandler(async (req, res) => {
  const template = await opticalTemplates.saveTemplate(req.user!, req.body, req.params.id);
  sendSuccess(res, { template, versionCreated: template.versionCreated }, template.versionCreated ? `Optik şablon kaydedildi (yeni sürüm ${template.currentVersion}).` : `Şablon bilgileri güncellendi; alan düzeni değişmediği için sürüm ${template.currentVersion} geçerli.`, req.params.id ? 200 : 201);
});

export const previewOpticalTemplate = asyncHandler(async (req, res) => {
  const upload = await consumeUpload(req.file);
  let config: { encoding: 'windows-1254' | 'utf-8'; fields: never; answerKeyRule: { enabled: boolean; studentNumberPattern: string } };
  try {
    config = JSON.parse(String(req.body.layout ?? ''));
  } catch {
    throw AppError.badRequest('Şablon alanları okunamadı.');
  }
  const parsed = opticalLayoutSchema.safeParse(config);
  if (!parsed.success) throw AppError.badRequest(parsed.error.issues[0].message, parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })));
  sendSuccess(res, { preview: opticalTemplates.previewLayout(upload.buffer, parsed.data, parsed.data.answerKeyRule) });
});

// ---------------------------------------------------------------- assessment policies (institution)

export const listPolicies = asyncHandler(async (_req, res) => {
  sendSuccess(res, { policies: await policyService.listInstitutionPolicies() });
});

export const savePolicy = asyncHandler(async (req, res) => {
  const policy = await policyService.saveInstitutionPolicy(req.user!, req.body);
  sendSuccess(res, { policy }, `Değerlendirme kuralı sürüm ${policy.version} kaydedildi.`, 201);
});

// ---------------------------------------------------------------- audit log

// ---------------------------------------------------------------- error log (Dekanlık)

export const listErrorLogs = asyncHandler(async (req, res) => {
  const { level, resolved, page } = req.query as { level?: string; resolved?: string; page?: string };
  const filter: Record<string, unknown> = {};
  if (level) filter.level = level;
  if (resolved) filter.resolved = resolved === 'true';
  const pageNo = Math.max(1, Number(page) || 1);
  const [logs, total, open] = await Promise.all([
    ErrorLog.find(filter).sort({ createdAt: -1 }).skip((pageNo - 1) * 50).limit(50).populate('user', 'name surname email').populate('resolvedBy', 'name surname').lean(),
    ErrorLog.countDocuments(filter),
    ErrorLog.countDocuments({ resolved: false, level: 'HATA' }),
  ]);
  sendSuccess(res, { logs, total, page: pageNo, pageSize: 50, openErrors: open });
});

export const resolveErrorLog = asyncHandler(async (req, res) => {
  const log = await ErrorLog.findById(req.params.id);
  if (!log) throw AppError.notFound('Hata kaydı bulunamadı.');
  log.set({ resolved: true, resolvedBy: req.user!._id, resolvedAt: new Date(), note: req.body?.note });
  await log.save();
  sendSuccess(res, { log }, 'Hata kaydı çözüldü olarak işaretlendi.');
});

export const listAuditLogs = asyncHandler(async (req, res) => {
  const { action, departmentId, courseId, page } = req.query as { action?: string; departmentId?: string; courseId?: string; page?: string };
  const filter: Record<string, unknown> = {};
  const visible = await visibleDepartmentIds(req.user!);
  if (visible !== 'ALL') filter.department = { $in: visible };
  if (departmentId) {
    if (visible !== 'ALL' && !visible.some((d) => d.equals(departmentId))) throw AppError.forbidden('Bu bölümün kayıtlarını görme yetkiniz yok.');
    filter.department = new Types.ObjectId(departmentId);
  }
  if (action) filter.action = action;
  if (courseId) filter.course = new Types.ObjectId(courseId);
  const pageNo = Math.max(1, Number(page) || 1);
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((pageNo - 1) * 50).limit(50).lean(),
    AuditLog.countDocuments(filter),
  ]);
  sendSuccess(res, { logs, total, page: pageNo, pageSize: 50 });
});

