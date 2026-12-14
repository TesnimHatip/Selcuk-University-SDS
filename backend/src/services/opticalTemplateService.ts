import { Types } from 'mongoose';
import { OpticalTemplate, type IAnswerKeyRule, type IOpticalPrintForm, type IOpticalTemplateVersion, type OpticalTemplateDocument } from '../models/Governance';
import { DEFAULT_OPTICAL_FORM, type IOpticalFormSettings } from '../models/SystemSettings';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { audit } from './auditService';
import { decodeText, parseOpticalText } from './files/opticalTextParser';
import { facultyIdOf, facultyOfDepartment, requireFaculty } from './scopeService';
import { getSettings } from './settingsService';
import { Course } from '../models/Course';
import type { IOmrLayout } from '../models/Governance';
import { DEFAULT_OMR_LAYOUT, TEKNOLOJI_FAKULTESI_FORMU, omrLayoutFor, omrLimitProblems } from './omr/omrLayout';

/**
 * Named, versioned optical form templates. Saving a template always adds a
 * new version; exams store the version (and its layout) they were parsed with.
 */

export interface TemplateInput {
  name: string;
  description?: string;
  encoding: IOpticalFormSettings['encoding'];
  fields: IOpticalFormSettings['fields'];
  answerKeyRule: IAnswerKeyRule;
  form?: IOpticalPrintForm | null;
  isDefault?: boolean;
  isActive?: boolean;
  note?: string;
}

export const currentVersionOf = (t: OpticalTemplateDocument | { versions: IOpticalTemplateVersion[]; currentVersion: number }) =>
  t.versions.find((v) => v.version === t.currentVersion) ?? t.versions[t.versions.length - 1];

/** Templates of one faculty plus the shared ones saved before faculty scoping. */
const inFaculty = (faculty: Types.ObjectId | null) => ({ faculty: { $in: [faculty, null] } });

export async function listTemplates(faculty: Types.ObjectId, activeOnly = false) {
  return OpticalTemplate.find({ ...inFaculty(faculty), ...(activeOnly && { isActive: true }) }).sort({ isDefault: -1, name: 1 }).populate('versions.createdBy', 'name surname');
}

export async function templateVersion(faculty: Types.ObjectId, id: string, version?: number) {
  const template = await OpticalTemplate.findOne({ _id: id, ...inFaculty(faculty) });
  if (!template) throw AppError.notFound('Optik şablon bulunamadı.');
  const v = version ? template.versions.find((x) => x.version === version) : currentVersionOf(template);
  if (!v) throw AppError.notFound('Şablonun bu sürümü bulunamadı.');
  return { template, version: v };
}

async function clearOtherDefaults(id: Types.ObjectId, faculty: Types.ObjectId) {
  await OpticalTemplate.updateMany({ _id: { $ne: id }, isDefault: true, ...inFaculty(faculty) }, { $set: { isDefault: false } });
}

export async function saveTemplate(actor: UserDocument, input: TemplateInput, id?: string) {
  const faculty = await requireFaculty(actor);
  const dup = await OpticalTemplate.exists({ name: input.name.trim(), ...(id && { _id: { $ne: id } }) });
  if (dup) throw AppError.conflict('Bu adla kayıtlı başka bir optik şablon var.');
  const template = id ? await OpticalTemplate.findById(id) : new OpticalTemplate({ faculty, createdBy: actor._id, versions: [], currentVersion: 0 });
  if (!template) throw AppError.notFound('Optik şablon bulunamadı.');
  if (template.faculty && !template.faculty.equals(faculty)) throw AppError.forbidden('Bu optik şablon başka bir fakülteye ait.', 'FACULTY_ACCESS_DENIED');
  const previous = template.versions.length ? currentVersionOf(template) : null;
  // A new version is created only when the layout really changes; name/description/status
  // edits update the template itself, so versions are not created by accident.
  const layoutKey = (v: { encoding: string; fields: IOpticalFormSettings['fields']; answerKeyRule: IAnswerKeyRule; form?: IOpticalPrintForm | null }) =>
    JSON.stringify({
      e: v.encoding,
      f: (['studentNumber', 'studentName', 'bookletType', 'examType', 'answers'] as const).map((k) => (v.fields[k] ? [v.fields[k]!.startIndex, v.fields[k]!.endIndex] : null)),
      r: [!!v.answerKeyRule?.enabled, v.answerKeyRule?.studentNumberPattern ?? ''],
      p: v.form ? [v.form.optionCount, v.form.bookletCount, v.form.title ?? '', v.form.subtitle ?? ''] : null,
    });
  if (input.form === undefined) input = { ...input, form: previous?.form ?? null };
  const layoutChanged = !previous || layoutKey(previous) !== layoutKey(input);
  if (!layoutChanged) {
    const metaChanged =
      template.name !== input.name.trim() ||
      (template.description ?? '') !== (input.description ?? '') ||
      (input.isActive !== undefined && input.isActive !== template.isActive) ||
      (input.isDefault !== undefined && input.isDefault !== template.isDefault);
    if (!metaChanged) throw AppError.badRequest('Değişiklik yok: şablonun alanları ve bilgileri aynı. Yeni sürüm oluşturulmadı.');
    template.set({
      name: input.name.trim(),
      description: input.description,
      ...(input.isActive !== undefined && { isActive: input.isActive }),
      ...(input.isDefault !== undefined && { isDefault: input.isDefault }),
      updatedBy: actor._id,
    });
    if (!template.isActive && template.isDefault) throw AppError.badRequest('Varsayılan şablon pasif yapılamaz.');
    await template.save();
    if (template.isDefault) await clearOtherDefaults(template._id, faculty);
    await audit(actor, {
      action: 'OPTICAL_TEMPLATE_SAVED',
      entityType: 'OpticalTemplate',
      entityId: template._id,
      summary: `"${template.name}" optik şablonunun bilgileri güncellendi (alan düzeni değişmediği için yeni sürüm oluşturulmadı; geçerli sürüm ${template.currentVersion}).`,
      reason: input.note,
    });
    return Object.assign(template, { versionCreated: false });
  }
  const version = (template.versions.reduce((m, v) => Math.max(m, v.version), 0) ?? 0) + 1;
  template.set({
    name: input.name.trim(),
    description: input.description,
    ...(input.isActive !== undefined && { isActive: input.isActive }),
    ...(input.isDefault !== undefined && { isDefault: input.isDefault }),
    updatedBy: actor._id,
  });
  // Every version also carries its scannable A4 form, derived from the same fields, so the printed
  // form, the image reader and the reader-file layout stay one definition (null when it does not fit).
  const omrLayout = omrLimitProblems(input.fields, input.form).length ? null : omrLayoutFor(input.fields, input.form);
  template.versions.push({
    version,
    encoding: input.encoding,
    fields: input.fields,
    answerKeyRule: input.answerKeyRule,
    form: input.form ?? null,
    omrLayout,
    note: input.note,
    createdBy: actor._id,
    createdAt: new Date(),
  });
  template.currentVersion = version;
  if (!template.isActive && template.isDefault) throw AppError.badRequest('Varsayılan şablon pasif yapılamaz.');
  await template.save();
  if (template.isDefault) await clearOtherDefaults(template._id, faculty);
  await audit(actor, {
    action: 'OPTICAL_TEMPLATE_SAVED',
    entityType: 'OpticalTemplate',
    entityId: template._id,
    summary: `"${template.name}" optik şablonu sürüm ${version} olarak kaydedildi.`,
    before: previous && { version: previous.version, fields: previous.fields, encoding: previous.encoding, answerKeyRule: previous.answerKeyRule },
    after: { version, fields: input.fields, encoding: input.encoding, answerKeyRule: input.answerKeyRule },
    reason: input.note,
  });
  return Object.assign(template, { versionCreated: true });
}

/**
 * Printed form read by "Optik Form Tarama" for an exam: the scannable form of the template the exam's
 * reader file was parsed with, else of the faculty's default template, else the built-in SDS form.
 */
export async function scanFormFor(exam: { course: Types.ObjectId; opticalTemplate?: { template: Types.ObjectId | null; version: number } | null }) {
  const own = exam.opticalTemplate?.template ? await OpticalTemplate.findById(exam.opticalTemplate.template) : null;
  const ownVersion = own?.versions.find((v) => v.version === exam.opticalTemplate!.version);
  if (own && ownVersion?.omrLayout) return { template: own._id, name: own.name, version: ownVersion.version, layout: ownVersion.omrLayout as IOmrLayout, source: 'SINAV' as const };
  const course = await Course.findById(exam.course).select('department').lean();
  const faculty = await facultyOfDepartment(course?.department ?? null);
  const def = faculty ? await OpticalTemplate.findOne({ isDefault: true, isActive: true, ...inFaculty(faculty) }) : null;
  const v = def ? currentVersionOf(def) : null;
  if (def && v?.omrLayout) return { template: def._id, name: def.name, version: v.version, layout: v.omrLayout as IOmrLayout, source: 'VARSAYILAN' as const };
  return { template: null, name: 'SDS optik formu (yerleşik)', version: 0, layout: DEFAULT_OMR_LAYOUT, source: 'SISTEM' as const };
}

/** Scannable form of one template version (Dekanlık preview and print). */
export async function templateScanLayout(faculty: Types.ObjectId, id: string, version?: number) {
  const { template, version: v } = await templateVersion(faculty, id, version);
  if (!v.omrLayout) {
    const why = omrLimitProblems(v.fields, v.form);
    throw AppError.badRequest(why.length ? `Bu şablon görüntüden okunabilir A4 forma sığmıyor: ${why.join('; ')}.` : 'Bu şablon sürümü taranabilir form özelliğinden önce kaydedilmiş. Şablonu yeniden kaydedin; yeni sürüm taranabilir formu da içerir.');
  }
  return { template, version: v, layout: v.omrLayout as IOmrLayout };
}

/** Ready-made official forms the Dekanlık can add with one action (same validation and versioning as the editor). */
export const PRESET_TEMPLATES = { 'teknoloji-fakultesi': TEKNOLOJI_FAKULTESI_FORMU } as const;
export type PresetKey = keyof typeof PRESET_TEMPLATES;

export async function addPresetTemplate(actor: UserDocument, key: PresetKey, opts: { isDefault?: boolean; note?: string } = {}) {
  const p = PRESET_TEMPLATES[key];
  if (!p) throw AppError.notFound('Hazır optik şablon bulunamadı.');
  if (await OpticalTemplate.exists({ name: p.name })) throw AppError.conflict(`"${p.name}" zaten kayıtlı. Değiştirmek için şablonu düzenleyin; her kayıt yeni bir sürüm oluşturur.`);
  return saveTemplate(actor, {
    name: p.name,
    description: p.description,
    encoding: p.encoding,
    fields: structuredClone(p.fields),
    answerKeyRule: { ...p.answerKeyRule },
    form: { ...p.form },
    isActive: true,
    isDefault: !!opts.isDefault,
    note: opts.note ?? 'Resmî fakülte formu (hazır şablon).',
  });
}

/** Template for a new upload: the requested one, else the faculty's default, else the legacy global settings. */
export async function resolveTemplate(templateId: string | null | undefined, department: Types.ObjectId | null) {
  const faculty = (await facultyOfDepartment(department)) ?? (await facultyIdOf({ faculty: null, department: null }));
  const usable = faculty ? inFaculty(faculty) : { faculty: null };
  if (templateId) {
    if (!Types.ObjectId.isValid(templateId)) throw AppError.badRequest('Geçersiz optik şablon kimliği.');
    const t = await OpticalTemplate.findOne({ _id: templateId, isActive: true, ...usable });
    if (!t) throw AppError.badRequest('Seçilen optik şablon bulunamadı veya pasif durumda.');
    const v = currentVersionOf(t);
    return { template: t._id, name: t.name, version: v.version, layout: { encoding: v.encoding, fields: v.fields }, answerKeyRule: v.answerKeyRule };
  }
  const def = await OpticalTemplate.findOne({ isDefault: true, isActive: true, ...usable });
  if (def) {
    const v = currentVersionOf(def);
    return { template: def._id, name: def.name, version: v.version, layout: { encoding: v.encoding, fields: v.fields }, answerKeyRule: v.answerKeyRule };
  }
  const settings = await getSettings();
  const form = settings.opticalForm ?? DEFAULT_OPTICAL_FORM;
  return {
    template: null,
    name: 'Sistem ayarları (şablon tanımlanmamış)',
    version: 0,
    layout: { encoding: form.encoding, fields: form.fields },
    answerKeyRule: { enabled: false, studentNumberPattern: '^0+$' },
  };
}

/** Parses a sample file with an (unsaved) layout and shows what each field would contain. */
export function previewLayout(buffer: Buffer, layout: Pick<IOpticalFormSettings, 'encoding' | 'fields'>, rule: IAnswerKeyRule) {
  const { text } = decodeText(buffer, layout.encoding);
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  let parsed;
  try {
    parsed = parseOpticalText(buffer, layout, rule);
  } catch (error) {
    if (error instanceof AppError) return { ok: false as const, message: error.message, lineCount: lines.length, maxLineLength: Math.max(0, ...lines.map((l) => l.length)) };
    throw error;
  }
  const answerLengths = parsed.records.map((r) => r.answers.length);
  return {
    ok: true as const,
    encoding: parsed.encoding,
    configuredEncoding: layout.encoding,
    encodingNote:
      parsed.encoding === layout.encoding
        ? `Dosya şablondaki kodlamayla (${layout.encoding}) okundu.`
        : `Dosya geçerli UTF-8 içerdiği için UTF-8 olarak okundu; şablonda ${layout.encoding} seçili. Türkçe karakterleri kontrol edin.`,
    lineCount: lines.length,
    maxLineLength: Math.max(0, ...lines.map((l) => l.length)),
    recordCount: parsed.records.length,
    answerKeyCandidates: parsed.answerKeyCandidates,
    maxAnswerCount: Math.max(0, ...answerLengths),
    sample: parsed.records.slice(0, 20),
    warnings: parsed.warnings,
  };
}
