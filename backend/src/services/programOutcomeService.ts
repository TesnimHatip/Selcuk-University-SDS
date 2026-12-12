import { Types } from 'mongoose';
import { CourseDefinition, CourseDefinitionVersion } from '../models/Bologna';
import type { CourseDocument } from '../models/Course';
import { AcademicTerm, Department } from '../models/Organization';
import { OutcomeContributionMap, ProgramOutcomeSet, type IContributionRow } from '../models/ProgramOutcome';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { ROLES, effectiveRole } from '../utils/constants';
import { round2 } from '../utils/text';
import { audit, displayName } from './auditService';
import { assertDepartmentHead, isHeadOf } from './scopeService';
import { offeringOutcomes } from './reports/reportModel';

const EPS = 0.001;

/** Reading: the department head or Dekanlık. Writing: only the department head. */
async function readAccess(user: UserDocument, departmentId: string) {
  if (!Types.ObjectId.isValid(departmentId)) throw AppError.badRequest('Geçersiz bölüm kimliği.');
  const department = await Department.findById(departmentId);
  if (!department) throw AppError.notFound('Bölüm bulunamadı.');
  if (effectiveRole(user.role) === ROLES.DEKANLIK || (await isHeadOf(user._id, department._id))) return department;
  throw AppError.forbidden('Bu bölümün program çıktılarına erişim yetkiniz bulunmuyor.', 'DEPARTMENT_ACCESS_DENIED');
}

export async function listSets(user: UserDocument, departmentId: string) {
  await readAccess(user, departmentId);
  return ProgramOutcomeSet.find({ department: departmentId }).sort({ version: -1 }).populate('effectiveTerm', 'academicYear season').lean();
}

/** A new, immutable version of the department's program outcomes (entered from the official definitions). */
export async function createSet(user: UserDocument, departmentId: string, input: { outcomes: { code: string; description: string }[]; effectiveTermId?: string | null; note?: string }) {
  const department = await assertDepartmentHead(user, departmentId);
  const codes = input.outcomes.map((o) => o.code.trim().toLocaleUpperCase('tr-TR'));
  if (new Set(codes).size !== codes.length) throw AppError.badRequest('Program çıktısı kodları benzersiz olmalıdır.');
  if (input.effectiveTermId && !(await AcademicTerm.exists({ _id: input.effectiveTermId }))) throw AppError.badRequest('Yürürlük dönemi bulunamadı.');
  const last = await ProgramOutcomeSet.findOne({ department: department._id }).sort({ version: -1 }).select('version').lean();
  const set = await ProgramOutcomeSet.create({
    department: department._id,
    version: (last?.version ?? 0) + 1,
    effectiveTerm: input.effectiveTermId ?? null,
    outcomes: input.outcomes.map((o) => ({ code: o.code.trim(), description: o.description.trim() })),
    note: input.note,
    createdBy: user._id,
    createdByName: displayName(user),
  });
  await audit(user, { action: 'PROGRAM_OUTCOMES_SAVED', entityType: 'ProgramOutcomeSet', entityId: set._id, department: department._id, summary: `${department.name}: program çıktıları sürüm ${set.version} kaydedildi (${set.outcomes.length} PÇ).` });
  return set;
}

/** Validation of ÖÇ -> PÇ shares; returns Turkish problems (empty = valid). */
export function mappingProblems(rows: IContributionRow[], courseOutcomes: string[], programOutcomes: string[]) {
  const problems: string[] = [];
  const byO = new Map<string, IContributionRow[]>();
  for (const r of rows) {
    if (!courseOutcomes.includes(r.courseOutcome)) problems.push(`"${r.courseOutcome}" bu Bologna sürümünde dersin öğrenme çıktısı değil.`);
    if (!programOutcomes.includes(r.programOutcome)) problems.push(`"${r.programOutcome}" seçilen program çıktısı sürümünde yok.`);
    if (!(r.weight > 0 && r.weight <= 1)) problems.push(`${r.courseOutcome} → ${r.programOutcome}: pay 0’dan büyük ve en fazla 1 olmalıdır.`);
    byO.set(r.courseOutcome, [...(byO.get(r.courseOutcome) ?? []), r]);
  }
  for (const [o, list] of byO) {
    const sum = list.reduce((s, r) => s + r.weight, 0);
    if (Math.abs(sum - 1) > EPS) problems.push(`${o}: program çıktılarına verilen payların toplamı 1 olmalıdır (şu an ${round2(sum)}). Aynı puan iki kez sayılamaz.`);
    if (new Set(list.map((r) => r.programOutcome)).size !== list.length) problems.push(`${o}: aynı program çıktısı iki kez eşleştirilmiş.`);
  }
  return [...new Set(problems)];
}

export async function getMappings(user: UserDocument, departmentId: string, definitionId: string) {
  await readAccess(user, departmentId);
  const definition = await CourseDefinition.findOne({ _id: definitionId, department: departmentId }).lean();
  if (!definition) throw AppError.notFound('Ders tanımı bulunamadı.');
  const maps = await OutcomeContributionMap.find({ courseDefinition: definitionId }).sort({ version: -1 }).lean();
  return { definition: { id: definition._id, code: definition.code, name: definition.name, version: definition.version, outcomes: definition.outcomes }, maps };
}

export async function saveMapping(
  user: UserDocument,
  departmentId: string,
  definitionId: string,
  input: { definitionVersion: number; programOutcomeSetVersion: number; rows: IContributionRow[]; note?: string },
) {
  const department = await assertDepartmentHead(user, departmentId);
  const definition = await CourseDefinition.findOne({ _id: definitionId, department: department._id });
  if (!definition) throw AppError.notFound('Ders tanımı bulunamadı.');
  const dv = await CourseDefinitionVersion.findOne({ definition: definition._id, version: input.definitionVersion }).lean();
  if (!dv) throw AppError.badRequest('Belirtilen Bologna sürümü bulunamadı.');
  const set = await ProgramOutcomeSet.findOne({ department: department._id, version: input.programOutcomeSetVersion }).lean();
  if (!set) throw AppError.badRequest('Belirtilen program çıktısı sürümü bulunamadı.');
  const rows = input.rows.map((r) => ({ courseOutcome: r.courseOutcome.trim(), programOutcome: r.programOutcome.trim(), weight: Math.round(r.weight * 10000) / 10000 }));
  const problems = mappingProblems(rows, dv.snapshot.outcomes.map((o) => o.code), set.outcomes.map((o) => o.code));
  if (problems.length) throw AppError.badRequest(problems[0], problems.map((message) => ({ field: 'rows', message })));
  const last = await OutcomeContributionMap.findOne({ courseDefinition: definition._id }).sort({ version: -1 }).select('version').lean();
  const map = await OutcomeContributionMap.create({
    department: department._id,
    courseDefinition: definition._id,
    definitionVersion: input.definitionVersion,
    programOutcomeSetVersion: input.programOutcomeSetVersion,
    version: (last?.version ?? 0) + 1,
    rows,
    note: input.note,
    createdBy: user._id,
    createdByName: displayName(user),
  });
  await audit(user, { action: 'PROGRAM_OUTCOMES_SAVED', entityType: 'OutcomeContributionMap', entityId: map._id, department: department._id, summary: `${definition.code}: ÖÇ→PÇ katkı eşleştirmesi sürüm ${map.version} kaydedildi (Bologna v${input.definitionVersion}, PÇ v${input.programOutcomeSetVersion}).` });
  return map;
}

/**
 * Program-outcome contributions of one course offering. Each ÖÇ's measured
 * points (student-weighted, from the shared analysis) are split across PÇ
 * with the approved shares, so the same points are never counted twice.
 * Uses the latest map made for the offering's own Bologna version.
 */
export async function offeringContributions(course: CourseDocument) {
  if (!course.courseDefinition) return { available: false, reason: 'Ders bir Bologna tanımına bağlı değil; program çıktısı hesabı yapılamaz.' } as const;
  const map = await OutcomeContributionMap.findOne({ courseDefinition: course.courseDefinition, definitionVersion: course.definitionVersion ?? -1 }).sort({ version: -1 }).lean();
  if (!map) return { available: false, reason: `Bu dersin Bologna sürümü (v${course.definitionVersion ?? '—'}) için onaylı ÖÇ→PÇ eşleştirmesi yok.` } as const;
  const set = await ProgramOutcomeSet.findOne({ department: map.department, version: map.programOutcomeSetVersion }).lean();
  if (!set) return { available: false, reason: 'Eşleştirmenin dayandığı program çıktısı sürümü bulunamadı.' } as const;
  const measured = await offeringOutcomes(course);
  const byCode = new Map(measured.outcomes.map((o) => [o.code, o]));
  const trace = map.rows.map((r) => {
    const o = byCode.get(r.courseOutcome);
    return {
      courseOutcome: r.courseOutcome,
      programOutcome: r.programOutcome,
      weight: r.weight,
      courseOutcomePct: o?.achievementPct ?? null,
      allocatedAvailable: o ? round2(o.available * r.weight) : 0,
      allocatedEarned: o ? round2(o.earned * r.weight) : 0,
      measured: !!o,
      partial: o?.partial ?? false,
    };
  });
  const outcomes = set.outcomes.map((p) => {
    const rows = trace.filter((t) => t.programOutcome === p.code);
    const avail = rows.reduce((s, t) => s + t.allocatedAvailable, 0);
    const earned = rows.reduce((s, t) => s + t.allocatedEarned, 0);
    const status = rows.length === 0 ? 'ILISKILENDIRILMEDI' : avail === 0 ? 'OLCULMEDI' : rows.some((t) => t.partial) ? 'KISMI_ANALIZ' : 'HESAPLANDI';
    return {
      code: p.code,
      description: p.description,
      contributors: rows.map((t) => `${t.courseOutcome} (${round2(t.weight * 100)}%)`),
      achievementPct: avail > 0 ? round2((earned / avail) * 100) : null,
      status,
      statusLabel: { ILISKILENDIRILMEDI: 'İlişkilendirilmedi', OLCULMEDI: 'Ölçülmedi', KISMI_ANALIZ: 'Kısmi Analiz (eşleştirme eksik)', HESAPLANDI: 'Hesaplandı' }[status],
    };
  });
  const mappedOutcomes = [...new Set(map.rows.map((r) => r.courseOutcome))];
  const check = {
    measuredPoints: round2(mappedOutcomes.reduce((s, c) => s + (byCode.get(c)?.available ?? 0), 0)),
    allocatedPoints: round2(trace.reduce((s, t) => s + t.allocatedAvailable, 0)),
  };
  return {
    available: true,
    mapVersion: map.version,
    definitionVersion: map.definitionVersion,
    programOutcomeSetVersion: set.version,
    outcomes,
    trace,
    unmappedCourseOutcomes: measured.outcomes.filter((o) => !mappedOutcomes.includes(o.code)).map((o) => o.code),
    check,
  } as const;
}
