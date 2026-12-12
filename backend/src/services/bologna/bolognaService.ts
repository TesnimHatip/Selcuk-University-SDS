import { Types } from 'mongoose';
import {
  BolognaImport,
  CourseDefinition,
  CourseDefinitionVersion,
  DEFINITION_FIELDS,
  DEFINITION_FIELD_LABELS,
  type IBolognaSource,
  type ICourseDefinition,
  type IDefinitionData,
  type IFieldChange,
  type IImportItem,
} from '../../models/Bologna';
import type { DepartmentDocument } from '../../models/Organization';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { foldTurkish } from '../../utils/text';
import { COURSE_CODE_REGEX } from '../../models/Course';
import { audit } from '../auditService';
import type { ParsedBologna } from './bolognaParser';

/**
 * Bologna import with review: a source is parsed into a pending BolognaImport
 * that lists Yeni / Güncellenen / Değişmeyen / Kaynakta Bulunamayan courses
 * with field-level differences. Nothing changes until the department head
 * approves; every applied change creates a new immutable definition version.
 */

const toData = (d: Pick<ICourseDefinition, keyof IDefinitionData>): IDefinitionData => ({
  code: d.code,
  name: d.name,
  semester: d.semester ?? null,
  category: d.category ?? null,
  credits: d.credits ?? null,
  ects: d.ects ?? null,
  theoryHours: d.theoryHours ?? null,
  practiceHours: d.practiceHours ?? null,
  language: d.language ?? null,
  objectives: d.objectives ?? null,
  content: d.content ?? null,
  prerequisites: d.prerequisites ?? null,
  outcomes: (d.outcomes ?? []).map((o) => ({ code: o.code, description: o.description })),
  extra: { ...(d.extra ?? {}) },
});

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export function diffDefinition(current: IDefinitionData, incoming: IDefinitionData, fields?: Set<string>): IFieldChange[] {
  const changes: IFieldChange[] = [];
  const has = (f: string) => !fields || fields.has(f);
  for (const field of DEFINITION_FIELDS) {
    if (!has(field)) continue;
    if (!same(current[field], incoming[field])) {
      changes.push({ field, label: DEFINITION_FIELD_LABELS[field], oldValue: current[field], newValue: incoming[field] });
    }
  }
  if (has('outcomes') && !same(current.outcomes, incoming.outcomes)) {
    changes.push({ field: 'outcomes', label: DEFINITION_FIELD_LABELS.outcomes, oldValue: current.outcomes, newValue: incoming.outcomes });
  }
  if (has('extra') && !same(current.extra, incoming.extra)) {
    changes.push({ field: 'extra', label: 'Diğer kaynak bilgileri', oldValue: current.extra, newValue: incoming.extra });
  }
  return changes;
}

function matchesDepartment(ref: string | undefined, department: DepartmentDocument) {
  if (!ref) return true;
  const r = foldTurkish(ref).replace(/[^a-z0-9]/g, '');
  return r === foldTurkish(department.code).replace(/[^a-z0-9]/g, '') || r === foldTurkish(department.name).replace(/[^a-z0-9]/g, '');
}

/** Builds the pending comparison. `source` says where the data came from (file, API or synthetic). */
export async function createImport(actor: UserDocument, department: DepartmentDocument, parsed: ParsedBologna, source: IBolognaSource) {
  const warnings = [...parsed.warnings];
  const incoming = new Map<string, IDefinitionData>();
  const duplicates = new Set<string>();

  parsed.courses.forEach((c, i) => {
    const row = `Kayıt ${i + 1}`;
    if (!c.code) return warnings.push(`${row}: Ders kodu boş, atlandı.`);
    if (!COURSE_CODE_REGEX.test(c.code)) return warnings.push(`${row}: "${c.code}" geçerli bir ders kodu değil, atlandı.`);
    if (!c.name) return warnings.push(`${row}: ${c.code} için ders adı boş, atlandı.`);
    if (!matchesDepartment(c.departmentRef, department)) {
      return warnings.push(`${row}: ${c.code} başka bir bölüme ait ("${c.departmentRef}"), atlandı.`);
    }
    if (incoming.has(c.code)) return duplicates.add(c.code);
    const codes = c.outcomes.map((o) => o.code);
    if (new Set(codes).size !== codes.length) warnings.push(`${c.code}: Öğrenme çıktısı kodları tekrar ediyor.`);
    const { departmentRef: _ignored, ...data } = c;
    incoming.set(c.code, data);
  });
  if (duplicates.size > 0) {
    throw AppError.badRequest(`Kaynakta aynı ders kodu birden fazla kez geçiyor: ${[...duplicates].join(', ')}. Lütfen kaynağı düzeltin.`);
  }
  if (incoming.size === 0) {
    throw AppError.badRequest('Kaynakta içe aktarılabilecek ders bulunamadı.', warnings.slice(0, 10).map((message) => ({ field: 'file', message })));
  }

  const sourceFields = new Set<string>(['name', ...parsed.fields]);
  const existing = await CourseDefinition.find({ department: department._id });
  const byCode = new Map(existing.map((d) => [d.code, d]));
  const items: IImportItem[] = [];
  for (const [code, data] of incoming) {
    const current = byCode.get(code);
    if (!current) {
      items.push({ code, name: data.name, changeType: 'YENI', incoming: data, fieldChanges: [], selected: true });
      continue;
    }
    const fieldChanges = diffDefinition(toData(current), data, sourceFields);
    if (current.sourceStatus === 'KAYNAKTA_YOK') {
      fieldChanges.push({ field: 'sourceStatus', label: 'Kaynak durumu', oldValue: 'Kaynakta bulunamadı', newValue: 'Kaynakta mevcut' });
    }
    items.push({
      code,
      name: data.name,
      changeType: fieldChanges.length ? 'GUNCELLENEN' : 'DEGISMEYEN',
      definition: current._id,
      incoming: { ...data, extra: { ...data.extra } },
      fieldChanges,
      selected: fieldChanges.length > 0,
    });
  }
  for (const d of existing) {
    if (!incoming.has(d.code)) {
      items.push({ code: d.code, name: d.name, changeType: 'KAYNAKTA_YOK', definition: d._id, fieldChanges: [], selected: false });
    }
  }
  const order = { YENI: 0, GUNCELLENEN: 1, DEGISMEYEN: 2, KAYNAKTA_YOK: 3 };
  items.sort((a, b) => order[a.changeType] - order[b.changeType] || a.code.localeCompare(b.code));
  // Remember the definition versions the comparison was made against.
  const baseVersions = Object.fromEntries(existing.map((d) => [d.code, d.version]));

  const batch = await BolognaImport.create({
    department: department._id,
    source,
    items,
    warnings: warnings.slice(0, 200),
    baseVersions,
    sourceFields: [...sourceFields],
    createdBy: actor._id,
  });
  const count = (t: string) => items.filter((i) => i.changeType === t).length;
  await audit(actor, {
    action: 'BOLOGNA_IMPORT_CREATED',
    entityType: 'BolognaImport',
    entityId: batch._id,
    department: department._id,
    summary: `${department.name}: ${source.label} — ${count('YENI')} yeni, ${count('GUNCELLENEN')} güncellenen, ${count('DEGISMEYEN')} değişmeyen, ${count('KAYNAKTA_YOK')} kaynakta bulunamayan ders.`,
  });
  return batch;
}


async function loadPending(importId: string, departmentId: Types.ObjectId) {
  if (!Types.ObjectId.isValid(importId)) throw AppError.badRequest('Geçersiz içe aktarma kimliği.');
  const batch = await BolognaImport.findOne({ _id: importId, department: departmentId });
  if (!batch) throw AppError.notFound('İçe aktarma kaydı bulunamadı.');
  if (batch.status !== 'BEKLIYOR') throw AppError.badRequest('Bu içe aktarma daha önce sonuçlandırılmış.');
  return batch;
}

/**
 * Applies the selected items. Courses missing from the source are only
 * flagged (KAYNAKTA_YOK), never deleted, so offerings and exams keep their data.
 */
export async function applyImport(actor: UserDocument, department: DepartmentDocument, importId: string, selectedCodes?: string[], note?: string) {
  const batch = await loadPending(importId, department._id);
  if (selectedCodes) {
    const set = new Set(selectedCodes);
    for (const item of batch.items) item.selected = item.changeType !== 'DEGISMEYEN' && set.has(item.code);
  }
  const base = batch.baseVersions ?? {};
  const now = new Date();
  const selected = batch.items.filter((i) => i.selected && i.changeType !== 'DEGISMEYEN');
  if (selected.length === 0) throw AppError.badRequest('Uygulanacak değişiklik seçilmedi.');

  // Stale check before writing anything.
  for (const item of selected) {
    if (item.changeType === 'YENI') {
      if (await CourseDefinition.exists({ department: department._id, code: item.code })) {
        throw AppError.conflict(`${item.code} bu karşılaştırmadan sonra eklenmiş. Lütfen verileri yeniden içe aktarın.`);
      }
    } else {
      const d = await CourseDefinition.findById(item.definition).select('version').lean();
      if (!d || d.version !== base[item.code]) {
        throw AppError.conflict(`${item.code} bu karşılaştırmadan sonra değişmiş. Lütfen verileri yeniden içe aktarın.`);
      }
    }
  }

  const source = { ...batch.source, importId: batch._id, importedAt: now };
  let applied = 0;
  for (const item of selected) {
    if (item.changeType === 'YENI') {
      const data = item.incoming!;
      const def = await CourseDefinition.create({ ...data, department: department._id, version: 1, source, sourceStatus: 'KAYNAKTA_VAR', createdBy: actor._id, updatedBy: actor._id });
      await CourseDefinitionVersion.create({
        definition: def._id, department: department._id, version: 1, snapshot: toData(def), changeType: 'OLUSTURULDU',
        fieldChanges: [], source: batch.source, importId: batch._id, approvedBy: actor._id, approvedAt: now,
      });
      item.definition = def._id;
    } else {
      const def = await CourseDefinition.findById(item.definition);
      if (!def) continue;
      if (item.changeType === 'GUNCELLENEN') {
        // Only fields present in the source are taken over; the rest keep their approved value.
        const fields = new Set(batch.sourceFields.length ? batch.sourceFields : Object.keys(item.incoming!));
        const incoming = item.incoming as unknown as Record<string, unknown>;
        const taken = Object.fromEntries(Object.keys(incoming).filter((k) => k !== 'code' && fields.has(k)).map((k) => [k, incoming[k]]));
        def.set({ ...taken, sourceStatus: 'KAYNAKTA_VAR' });
      }
      else def.sourceStatus = 'KAYNAKTA_YOK';
      def.version += 1;
      def.source = source;
      def.updatedBy = actor._id;
      await def.save();
      await CourseDefinitionVersion.create({
        definition: def._id,
        department: department._id,
        version: def.version,
        snapshot: toData(def),
        changeType: 'GUNCELLENDI',
        fieldChanges:
          item.changeType === 'KAYNAKTA_YOK'
            ? [{ field: 'sourceStatus', label: 'Kaynak durumu', oldValue: 'Kaynakta mevcut', newValue: 'Kaynakta bulunamadı' }]
            : item.fieldChanges,
        source: batch.source,
        importId: batch._id,
        approvedBy: actor._id,
        approvedAt: now,
      });
    }
    applied++;
  }

  batch.set({ status: 'UYGULANDI', decidedBy: actor._id, decidedAt: now, decisionNote: note, appliedCount: applied });
  await batch.save();
  await audit(actor, {
    action: 'BOLOGNA_IMPORT_APPLIED',
    entityType: 'BolognaImport',
    entityId: batch._id,
    department: department._id,
    summary: `${department.name}: ${applied} Bologna değişikliği onaylanıp uygulandı (${selected.map((s) => s.code).join(', ')}).`,
    reason: note,
  });
  return batch;
}

export async function rejectImport(actor: UserDocument, department: DepartmentDocument, importId: string, note?: string) {
  const batch = await loadPending(importId, department._id);
  batch.set({ status: 'REDDEDILDI', decidedBy: actor._id, decidedAt: new Date(), decisionNote: note });
  await batch.save();
  await audit(actor, {
    action: 'BOLOGNA_IMPORT_REJECTED',
    entityType: 'BolognaImport',
    entityId: batch._id,
    department: department._id,
    summary: `${department.name}: Bologna içe aktarması reddedildi; hiçbir kayıt değişmedi.`,
    reason: note,
  });
  return batch;
}

export async function definitionHistory(departmentId: Types.ObjectId, definitionId: string) {
  const definition = await CourseDefinition.findOne({ _id: definitionId, department: departmentId }).lean();
  if (!definition) throw AppError.notFound('Ders tanımı bulunamadı.');
  const versions = await CourseDefinitionVersion.find({ definition: definition._id }).sort({ version: -1 }).populate('approvedBy', 'name surname').lean();
  return { definition, versions };
}
