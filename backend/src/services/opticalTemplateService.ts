import { Types } from 'mongoose';
import { OpticalTemplate, type IAnswerKeyRule, type IOpticalTemplateVersion, type OpticalTemplateDocument } from '../models/Governance';
import { DEFAULT_OPTICAL_FORM, type IOpticalFormSettings } from '../models/SystemSettings';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { audit } from './auditService';
import { decodeText, parseOpticalText } from './files/opticalTextParser';
import { getSettings } from './settingsService';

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
  isDefault?: boolean;
  isActive?: boolean;
  note?: string;
}

export const currentVersionOf = (t: OpticalTemplateDocument | { versions: IOpticalTemplateVersion[]; currentVersion: number }) =>
  t.versions.find((v) => v.version === t.currentVersion) ?? t.versions[t.versions.length - 1];

export async function listTemplates(activeOnly = false) {
  return OpticalTemplate.find(activeOnly ? { isActive: true } : {}).sort({ isDefault: -1, name: 1 }).populate('versions.createdBy', 'name surname');
}

async function clearOtherDefaults(id: Types.ObjectId) {
  await OpticalTemplate.updateMany({ _id: { $ne: id }, isDefault: true }, { $set: { isDefault: false } });
}

export async function saveTemplate(actor: UserDocument, input: TemplateInput, id?: string) {
  const dup = await OpticalTemplate.exists({ name: input.name.trim(), ...(id && { _id: { $ne: id } }) });
  if (dup) throw AppError.conflict('Bu adla kayıtlı başka bir optik şablon var.');
  const template = id ? await OpticalTemplate.findById(id) : new OpticalTemplate({ createdBy: actor._id, versions: [], currentVersion: 0 });
  if (!template) throw AppError.notFound('Optik şablon bulunamadı.');
  const previous = template.versions.length ? currentVersionOf(template) : null;
  // A new version is created only when the layout really changes; name/description/status
  // edits update the template itself, so versions are not created by accident.
  const layoutKey = (v: { encoding: string; fields: IOpticalFormSettings['fields']; answerKeyRule: IAnswerKeyRule }) =>
    JSON.stringify({
      e: v.encoding,
      f: (['studentNumber', 'studentName', 'bookletType', 'examType', 'answers'] as const).map((k) => (v.fields[k] ? [v.fields[k]!.startIndex, v.fields[k]!.endIndex] : null)),
      r: [!!v.answerKeyRule?.enabled, v.answerKeyRule?.studentNumberPattern ?? ''],
    });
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
    if (template.isDefault) await clearOtherDefaults(template._id);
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
  template.versions.push({
    version,
    encoding: input.encoding,
    fields: input.fields,
    answerKeyRule: input.answerKeyRule,
    note: input.note,
    createdBy: actor._id,
    createdAt: new Date(),
  });
  template.currentVersion = version;
  if (!template.isActive && template.isDefault) throw AppError.badRequest('Varsayılan şablon pasif yapılamaz.');
  await template.save();
  if (template.isDefault) await clearOtherDefaults(template._id);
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

/** Template for a new upload: the requested one, else the default, else the legacy global settings. */
export async function resolveTemplate(templateId?: string | null) {
  if (templateId) {
    if (!Types.ObjectId.isValid(templateId)) throw AppError.badRequest('Geçersiz optik şablon kimliği.');
    const t = await OpticalTemplate.findOne({ _id: templateId, isActive: true });
    if (!t) throw AppError.badRequest('Seçilen optik şablon bulunamadı veya pasif durumda.');
    const v = currentVersionOf(t);
    return { template: t._id, name: t.name, version: v.version, layout: { encoding: v.encoding, fields: v.fields }, answerKeyRule: v.answerKeyRule };
  }
  const def = await OpticalTemplate.findOne({ isDefault: true, isActive: true });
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
