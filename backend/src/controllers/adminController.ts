import { Types } from 'mongoose';
import { Course } from '../models/Course';
import { ErrorLog } from '../models/History';
import { AcademicTerm, Department, Faculty } from '../models/Organization';
import { PasswordResetRequest } from '../models/PasswordResetRequest';
import { User, type UserDocument } from '../models/User';
import { audit, displayName } from '../services/auditService';
import * as courseService from '../services/courseService';
import * as opticalTemplates from '../services/opticalTemplateService';
import * as omr from '../services/omr/omrService';
import * as policyService from '../services/policyService';
import * as templateForm from '../services/templateFormService';
import { auditMeta, exportAuditLogs, listAuditLogs as queryAuditLogs, type AuditQuery } from '../services/auditQueryService';
import { listLegacyCourses } from '../services/organizationService';
import { assertCanManageUser, assertFacultyDepartment, facultyIdOf, headDepartmentIds, requireFaculty, userScopeFilter, visibleDepartmentIds } from '../services/scopeService';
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
  effectiveRole,
  isDean,
  isTechnicalAdmin,
  storedRolesFor,
  type Role,
} from '../utils/constants';
import { generateTemporaryPassword, hashPassword } from '../utils/password';
import { escapeRegex } from '../utils/text';
import { opticalLayoutSchema } from '../validators/adminValidators';

const USER_SUMMARY_FIELDS = 'name surname email personnelNumber role isActive department';

// ---------------------------------------------------------------- overview

export const getOverview = asyncHandler(async (req, res) => {
  const scope = await userScopeFilter(req.user!);
  const departments = await visibleDepartmentIds(req.user!);
  const courseScope = { department: { $in: departments } };
  const faculty = isDean(req.user!.role) ? await facultyIdOf(req.user!) : null;
  const openTerms = await AcademicTerm.find({ status: 'ACIK' }).select('_id academicYear season').lean();
  const scopedUserIds = (await User.find(scope).select('_id').lean()).map((u) => u._id);
  const [userCount, activeUserCount, deanCount, instructorCount, pendingResetCount, activeOfferingCount, legacyCourseCount] = await Promise.all([
    User.countDocuments(scope),
    User.countDocuments({ ...scope, isActive: true }),
    User.countDocuments({ $and: [scope, { role: { $in: storedRolesFor([ROLES.DEKANLIK]) }, isActive: true }] }),
    User.countDocuments({ ...scope, role: { $in: storedRolesFor([ROLES.OGRETIM_ELEMANI, ROLES.YARDIMCI_OGRETIM_ELEMANI, ROLES.BOLUM_BASKANI]) }, isActive: true }),
    PasswordResetRequest.countDocuments({ status: RESET_REQUEST_STATUS.BEKLEYEN, user: { $in: scopedUserIds } }),
    Course.countDocuments({ ...courseScope, term: { $in: openTerms.map((t) => t._id) }, offeringStatus: 'AKTIF' }),
    effectiveRole(req.user!.role) === ROLES.BOLUM_BASKANI ? listLegacyCourses(req.user!).then((c) => c.length) : Promise.resolve(0),
  ]);
  sendSuccess(res, {
    faculty: faculty ? await Faculty.findById(faculty).select('code name').lean() : null,
    departmentCount: isDean(req.user!.role) ? departments.length : undefined,
    activeHeadCount: isDean(req.user!.role) ? await User.countDocuments({ $and: [scope, { role: ROLES.BOLUM_BASKANI, isActive: true }] }) : undefined,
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
  // The scope is always one of the $and terms, so no query parameter can replace it.
  const and: Record<string, unknown>[] = [await userScopeFilter(req.user!)];
  if (role) and.push({ role: { $in: storedRolesFor([role]) } });
  if (status) and.push({ isActive: status === 'aktif' });
  if (departmentId) and.push({ department: new Types.ObjectId(departmentId) });
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i');
    and.push({ $or: [{ name: pattern }, { surname: pattern }, { email: pattern }, { personnelNumber: pattern }] });
  }
  const users = await User.find({ $and: and }).sort({ surname: 1, name: 1 }).populate('department', 'code name').populate('faculty', 'code name');
  sendSuccess(res, { users });
});

/** Roles a department head may give: only teaching staff of their own department. */
const HEAD_ASSIGNABLE_ROLES: Role[] = [ROLES.OGRETIM_ELEMANI, ROLES.YARDIMCI_OGRETIM_ELEMANI];

async function checkDepartmentForActor(actor: UserDocument, departmentId: string | null | undefined) {
  if (effectiveRole(actor.role) === ROLES.BILGI_ISLEM) {
    if (departmentId && !(await Department.exists({ _id: departmentId }))) throw AppError.badRequest('Seçilen bölüm bulunamadı.');
    return;
  }
  if (isDean(actor.role)) {
    if (departmentId) await assertFacultyDepartment(actor, departmentId);
    return;
  }
  const heads = await headDepartmentIds(actor._id);
  if (!departmentId || !heads.some((d) => d.equals(departmentId))) {
    throw AppError.forbidden('Yalnızca başkanı olduğunuz bölümlere kullanıcı ekleyebilirsiniz.', 'USER_SCOPE_DENIED');
  }
}

export const createUser = asyncHandler(async (req, res) => {
  const actor = req.user!;
  const { role, department, faculty: facultyInput, ...rest } = req.body as { role: Role; department?: string | null; faculty?: string | null };
  const actorRole = effectiveRole(actor.role);
  if (role === ROLES.BOLUM_BASKANI) {
    throw AppError.badRequest('Bölüm başkanlığı yetkisi "Bölüm Başkanı Atama" ekranından verilir. Kullanıcıyı öğretim elemanı olarak oluşturun.');
  }
  if (actorRole === ROLES.BILGI_ISLEM) {
    if (role !== ROLES.DEKANLIK && role !== ROLES.BILGI_ISLEM) throw AppError.forbidden('Bilgi İşlem Yöneticisi yalnızca Dekanlık ve Bilgi İşlem hesapları oluşturabilir.', 'ROLE_NOT_ASSIGNABLE');
  } else if (role === ROLES.BILGI_ISLEM) {
    throw AppError.forbidden('Bilgi İşlem Yöneticisi hesabını yalnızca Bilgi İşlem oluşturabilir.', 'ROLE_NOT_ASSIGNABLE');
  } else if (actorRole !== ROLES.DEKANLIK && !HEAD_ASSIGNABLE_ROLES.includes(role)) {
    throw AppError.forbidden('Bölüm başkanı yalnızca öğretim elemanı veya yardımcı öğretim elemanı hesabı oluşturabilir.');
  }
  await checkDepartmentForActor(actor, department);
  // Faculty-level accounts always carry their faculty; a dean can only create them for the own faculty.
  let faculty: Types.ObjectId | null = null;
  if (actorRole === ROLES.DEKANLIK) faculty = await requireFaculty(actor);
  else if (actorRole === ROLES.BILGI_ISLEM && role === ROLES.DEKANLIK) {
    const f = facultyInput ? await Faculty.findById(facultyInput) : null;
    if (!f) throw AppError.badRequest('Dekanlık hesabı için fakülte seçilmelidir.', [{ field: 'faculty', message: 'Fakülte seçilmelidir.' }]);
    faculty = f._id;
  }
  const temporaryPassword = generateTemporaryPassword();
  const user = await User.create({
    ...rest,
    role,
    department: department ?? null,
    faculty: department ? null : faculty,
    passwordHash: await hashPassword(temporaryPassword),
    mustChangePassword: true,
    isActive: true,
  });
  await audit(actor, {
    action: 'USER_CREATED',
    entityType: 'User',
    entityId: user._id,
    department: user.department,
    faculty: user.faculty,
    summary: `${displayName(user)} (${ROLE_LABELS[role]}) hesabı oluşturuldu.`,
  });
  sendSuccess(res, { user, temporaryPassword }, 'Kullanıcı oluşturuldu. Geçici şifreyi kullanıcıya iletin.', 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await userService.findUserOrFail(req.params.id);
  await assertCanManageUser(req.user!, user);
  if ('department' in req.body) await checkDepartmentForActor(req.user!, req.body.department);
  // Moving an account out of its department must not drop it from the faculty scope.
  if (req.body.department === null && !user.faculty) user.faculty = await facultyIdOf(user);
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
  if (effectiveRole(req.user!.role) === ROLES.BILGI_ISLEM || role === ROLES.BILGI_ISLEM) {
    throw AppError.forbidden('Bilgi İşlem Yöneticisi rolü bu işlemle verilemez veya kaldırılamaz; ayrı hesap oluşturun.', 'ROLE_NOT_ASSIGNABLE');
  }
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
  const scoped = await User.find(await userScopeFilter(req.user!)).select('_id').lean();
  filter.user = { $in: scoped.map((u) => u._id) };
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
  const target = await User.findById(request.user).select('name surname department faculty');
  await audit(req.user!, { action: 'PASSWORD_RESET_REJECTED', entityType: 'User', entityId: target?._id, department: target?.department, faculty: target?.faculty, summary: `${displayName(target)} için şifre sıfırlama talebi reddedildi.`, reason: req.body.note });
  await request.populate('user', USER_SUMMARY_FIELDS);
  sendSuccess(res, { request }, 'Talep reddedildi.');
});

// ---------------------------------------------------------------- course offerings (read-only faculty overview)

export const listAllCourses = asyncHandler(async (req, res) => {
  const { academicYear, termId, departmentId, search } = req.query as { academicYear?: string; termId?: string; departmentId?: string; search?: string };
  const filter: Record<string, unknown> = { department: { $in: await visibleDepartmentIds(req.user!) } };
  if (academicYear) filter.academicYear = academicYear;
  if (termId) filter.term = new Types.ObjectId(termId);
  if (departmentId) filter.department = (await assertFacultyDepartment(req.user!, departmentId))._id;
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
  // Sending data to an external AI service is a system-level decision (KVKK): Bilgi İşlem only.
  if (req.body.aiPolicy !== undefined && !isTechnicalAdmin(req.user!.role)) {
    throw AppError.forbidden('Yapay zekâ veri izinlerini yalnızca Bilgi İşlem Yöneticisi değiştirebilir.', 'AI_POLICY_TECHNICAL_ONLY');
  }
  // These settings are shared by the whole installation; with several faculties one dean must not change them for the others.
  if (isDean(req.user!.role) && (await Faculty.countDocuments({ isActive: true })) > 1) {
    throw AppError.forbidden('Bu ayarlar birden fazla fakülteyi etkiler; yalnızca Bilgi İşlem Yöneticisi değiştirebilir.', 'FACULTY_ACCESS_DENIED');
  }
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
  sendSuccess(res, { templates: await opticalTemplates.listTemplates(await requireFaculty(req.user!), req.query.active === 'true') });
});

export const saveOpticalTemplate = asyncHandler(async (req, res) => {
  const template = await opticalTemplates.saveTemplate(req.user!, req.body, req.params.id);
  sendSuccess(res, { template, versionCreated: template.versionCreated }, template.versionCreated ? `Optik şablon kaydedildi (yeni sürüm ${template.currentVersion}).` : `Şablon bilgileri güncellendi; alan düzeni değişmediği için sürüm ${template.currentVersion} geçerli.`, req.params.id ? 200 : 201);
});

/** "Hazır Şablon Ekle": an official form (e.g. Teknoloji Fakültesi Optik Formu) as a new versioned template. */
export const addOpticalPreset = asyncHandler(async (req, res) => {
  const template = await opticalTemplates.addPresetTemplate(req.user!, req.params.key as opticalTemplates.PresetKey, { isDefault: req.body?.isDefault === true });
  sendSuccess(res, { template }, `"${template.name}" sürüm ${template.currentVersion} olarak kaydedildi.`, 201);
});

/** Drawing of the form for an unsaved layout, with the problems found in it. */
export const illustrateOpticalTemplate = asyncHandler(async (req, res) => {
  const { name, fields, form } = req.body;
  const check = templateForm.checkTemplate(fields, form);
  sendSuccess(res, { svg: templateForm.templateSvg(name || 'Yeni şablon', fields, form), ...check, colors: templateForm.FIELD_COLORS });
});

/** Printable form of a saved template version. */
export const opticalTemplateForm = asyncHandler(async (req, res) => {
  const { template, version } = await opticalTemplates.templateVersion(await requireFaculty(req.user!), req.params.id, req.query.version ? Number(req.query.version) : undefined);
  if (req.query.format === 'svg') {
    return sendSuccess(res, { svg: templateForm.templateSvg(template.name, version.fields, version.form), ...templateForm.checkTemplate(version.fields, version.form), colors: templateForm.FIELD_COLORS, version: version.version });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="optik-form-v${version.version}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(await templateForm.templatePdf(`${template.name} v${version.version}`, version.fields, version.form));
});

/** Scannable A4 form of a template version: what is printed and what "Optik Form Tarama" reads. */
export const opticalTemplateScanForm = asyncHandler(async (req, res) => {
  const { template, version, layout } = await opticalTemplates.templateScanLayout(await requireFaculty(req.user!), req.params.id, req.query.version ? Number(req.query.version) : undefined);
  const fill = { title: `${template.name} · sürüm ${version.version}` };
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.query.format === 'png') {
    res.setHeader('Content-Type', 'image/png');
    return res.send(await omr.renderForm(layout, fill));
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="optik-form-${template._id}-v${version.version}.pdf"`);
  res.send(await omr.formPdf(layout, fill));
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

export const listPolicies = asyncHandler(async (req, res) => {
  sendSuccess(res, { policies: await policyService.listInstitutionPolicies(await requireFaculty(req.user!)) });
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

const auditQueryOf = (q: Record<string, unknown>) => q as AuditQuery;
export const listAuditLogs = asyncHandler(async (req, res) => sendSuccess(res, await queryAuditLogs(req.user!, auditQueryOf(req.query))));
export const auditOptions = asyncHandler(async (_req, res) => sendSuccess(res, auditMeta()));
export const downloadAuditLogs = asyncHandler(async (req, res) => {
  const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
  const buf = await exportAuditLogs(req.user!, auditQueryOf(req.query), format);
  res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="islem-kayitlari-${new Date().toISOString().slice(0, 10)}.${format}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buf);
});
