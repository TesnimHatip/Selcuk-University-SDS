import type { Types } from 'mongoose';
import type { CourseDocument } from '../models/Course';
import { AssessmentPolicy, type IAssessmentPolicy, type IPolicyComponent, type IPolicyGroup, type ITermBonusRule } from '../models/Governance';
import { AcademicTerm, termLabel } from '../models/Organization';
import { DEFAULT_LETTER_GRADES, type ILetterGrade } from '../models/SystemSettings';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { CANCEL_POLICIES, EXAM_TYPE_LABELS, type CancelPolicy } from '../utils/constants';
import { audit } from './auditService';
import { facultyIdOf, facultyOfDepartment, requireFaculty } from './scopeService';
import { getSettings } from './settingsService';

/**
 * Versioned assessment rules (Yönerge 3 and 6: "merkezi kural değişiklikleri
 * yürürlük tarihi ve dönem belirtilerek sürümlenir").
 */

export interface ResolvedPolicy {
  /** Effective (flat) weights; equal to group weight × component weight for nested plans. */
  components: IPolicyComponent[];
  groups: IPolicyGroup[];
  bonusRule: ITermBonusRule | null;
  makeupReplacesFinal: boolean;
  passingScore: number;
  minFinalScore: number | null;
  letterGrades: ILetterGrade[];
  cancelPolicy: CancelPolicy;
  kurum: { id: Types.ObjectId | null; version: number | null; effectiveTerm: string | null; legacy: boolean };
  ders: { id: Types.ObjectId; version: number } | null;
}

export function validateComponents(components: IPolicyComponent[]) {
  if (components.length === 0) throw AppError.badRequest('En az bir değerlendirme bileşeni tanımlanmalıdır.');
  const types = new Set<string>();
  for (const c of components) {
    if (types.has(c.examType)) throw AppError.badRequest(`${EXAM_TYPE_LABELS[c.examType]} bileşeni birden fazla kez tanımlanmış.`);
    types.add(c.examType);
    if (c.examType === 'MAKEUP') {
      throw AppError.badRequest('Bütünleme ayrı bir ağırlık almaz; "Bütünleme finalin yerine geçer" kuralıyla değerlendirilir.');
    }
  }
  const total = Math.round(components.reduce((s, c) => s + c.weight, 0) * 100) / 100;
  if (total !== 100) throw AppError.badRequest(`Bileşen ağırlıklarının toplamı 100 olmalıdır (şu an ${total}).`);
}

const sum2 = (v: number[]) => Math.round(v.reduce((s, x) => s + x, 0) * 100) / 100;

export interface PlanInput {
  components?: IPolicyComponent[];
  groups?: { code?: string; label: string; weight: number; components: IPolicyComponent[] }[];
}

/**
 * Normalises a plan. Nested: group weights total 100 and the components inside every group total
 * 100; a component type belongs to one group only, otherwise its exams could not be told apart.
 * The flat weights stored next to the groups are derived here, never entered twice.
 */
export function normalizePlan(input: PlanInput): { components: IPolicyComponent[]; groups: IPolicyGroup[] } {
  if (!input.groups?.length) {
    const components = input.components ?? [];
    validateComponents(components);
    return { components, groups: [] };
  }
  const seen = new Map<string, string>();
  for (const g of input.groups) {
    if (!Number.isFinite(g.weight) || g.weight <= 0) throw AppError.badRequest(`"${g.label}" grubunun ağırlığı 0’dan büyük olmalıdır.`);
    if (!g.components.length) throw AppError.badRequest(`"${g.label}" grubunda en az bir bileşen olmalıdır.`);
    for (const c of g.components) {
      if (c.examType === 'MAKEUP') throw AppError.badRequest('Bütünleme ayrı bir ağırlık almaz; "Bütünleme finalin yerine geçer" kuralıyla değerlendirilir.');
      const other = seen.get(c.examType);
      if (other) throw AppError.badRequest(`${EXAM_TYPE_LABELS[c.examType]} hem "${other}" hem "${g.label}" içinde tanımlanmış; bir bileşen tek grupta yer alabilir.`);
      seen.set(c.examType, g.label);
      if (!Number.isFinite(c.weight) || c.weight <= 0) throw AppError.badRequest(`"${g.label}" içindeki ${EXAM_TYPE_LABELS[c.examType]} ağırlığı 0’dan büyük olmalıdır.`);
    }
    const inner = sum2(g.components.map((c) => c.weight));
    if (inner !== 100) throw AppError.badRequest(`"${g.label}" grubunun iç ağırlıkları toplamı 100 olmalıdır (şu an ${inner}).`);
  }
  const total = sum2(input.groups.map((g) => g.weight));
  if (total !== 100) throw AppError.badRequest(`Grup ağırlıklarının toplamı 100 olmalıdır (şu an ${total}).`);
  const groups = input.groups.map((g, i) => ({ code: g.code?.trim() || `GRUP_${i + 1}`, label: g.label.trim(), weight: g.weight, components: g.components.map((c) => ({ examType: c.examType, weight: c.weight })) }));
  if (new Set(groups.map((g) => g.code)).size !== groups.length) throw AppError.badRequest('Grup kodları birbirinden farklı olmalıdır.');
  return { groups, components: groups.flatMap((g) => g.components.map((c) => ({ examType: c.examType, weight: Math.round(g.weight * c.weight * 100) / 10000 }))) };
}

function validateBonusRule(rule: ITermBonusRule | null | undefined, cap?: ITermBonusRule | null) {
  if (!rule?.enabled) return;
  if (!Number.isFinite(rule.maxPoints) || rule.maxPoints <= 0 || rule.maxPoints > 100) throw AppError.badRequest('Bonus üst sınırı 0’dan büyük ve en fazla 100 olmalıdır.');
  if (cap?.enabled && rule.maxPoints > cap.maxPoints) throw AppError.badRequest(`Dersin bonus üst sınırı fakülte kuralındaki ${cap.maxPoints} puanı aşamaz.`);
}

export const describePlan = (p: { components: IPolicyComponent[]; groups?: IPolicyGroup[] }) =>
  p.groups?.length
    ? p.groups.map((g) => `${g.label} %${g.weight} (${g.components.map((c) => `${EXAM_TYPE_LABELS[c.examType]} %${c.weight}`).join(' + ')})`).join(' + ')
    : p.components.map((c) => `${EXAM_TYPE_LABELS[c.examType]} %${c.weight}`).join(' + ');

function validateLetterGrades(letterGrades: ILetterGrade[]) {
  if (letterGrades.length < 2) throw AppError.badRequest('En az iki harf notu tanımlanmalıdır.');
  if (new Set(letterGrades.map((l) => l.letter)).size !== letterGrades.length) throw AppError.badRequest('Harf notları birbirinden farklı olmalıdır.');
  if (!letterGrades.some((l) => l.minScore === 0)) throw AppError.badRequest('Alt sınırı 0 olan bir harf notu tanımlanmalıdır.');
}

/** Institution policy in force for a term position (latest version whose effective term is not later). */
async function institutionPolicyFor(order: number, faculty: Types.ObjectId | null) {
  return AssessmentPolicy.findOne({ scope: 'KURUM', faculty: { $in: [faculty, null] }, effectiveOrder: { $lte: order } })
    .sort({ effectiveOrder: -1, version: -1 })
    .populate('effectiveTerm', 'academicYear season');
}

/**
 * Term position of an offering. Unmapped legacy courses only know their
 * academic year, so they are placed before both terms of that year (no
 * semester is assumed).
 */
export async function offeringOrder(course: CourseDocument): Promise<number> {
  if (course.term) {
    const term = await AcademicTerm.findById(course.term).select('order').lean();
    if (term) return term.order;
  }
  return Number(course.academicYear.slice(0, 4)) * 10;
}

export async function resolvePolicy(course: CourseDocument): Promise<ResolvedPolicy> {
  const faculty = (await facultyOfDepartment(course.department)) ?? (await facultyIdOf({ faculty: null, department: null }));
  const kurum = await institutionPolicyFor(await offeringOrder(course), faculty);
  const ders = await AssessmentPolicy.findOne({ scope: 'DERS', offering: course._id }).sort({ version: -1 });

  let base: Omit<ResolvedPolicy, 'ders' | 'kurum'>;
  let kurumInfo: ResolvedPolicy['kurum'];
  if (kurum) {
    base = {
      components: kurum.components,
      groups: kurum.groups ?? [],
      bonusRule: kurum.bonusRule ?? null,
      makeupReplacesFinal: kurum.makeupReplacesFinal,
      passingScore: kurum.passingScore ?? 50,
      minFinalScore: kurum.minFinalScore,
      letterGrades: kurum.letterGrades.length ? kurum.letterGrades : DEFAULT_LETTER_GRADES,
      cancelPolicy: kurum.cancelPolicy ?? CANCEL_POLICIES.TAM_PUAN,
    };
    const term = kurum.effectiveTerm as unknown as { academicYear: string; season: 'GUZ' | 'BAHAR' } | null;
    kurumInfo = { id: kurum._id, version: kurum.version, effectiveTerm: term ? termLabel(term) : null, legacy: false };
  } else {
    // No versioned rule yet (database not migrated): the Phase 1 settings are used as-is.
    const { grading } = await getSettings();
    base = {
      components: [
        { examType: 'MIDTERM', weight: grading.midtermWeight },
        { examType: 'FINAL', weight: grading.finalWeight },
      ],
      groups: [],
      bonusRule: null,
      makeupReplacesFinal: true,
      passingScore: grading.passingScore,
      minFinalScore: grading.minFinalScore,
      letterGrades: grading.letterGrades,
      cancelPolicy: CANCEL_POLICIES.TAM_PUAN,
    };
    kurumInfo = { id: null, version: null, effectiveTerm: null, legacy: true };
  }
  return {
    ...base,
    ...(ders && { components: ders.components, groups: ders.groups ?? [], makeupReplacesFinal: ders.makeupReplacesFinal, bonusRule: ders.bonusRule ?? base.bonusRule }),
    letterGrades: [...base.letterGrades].sort((a, b) => b.minScore - a.minScore),
    kurum: kurumInfo,
    ders: ders ? { id: ders._id, version: ders.version } : null,
  };
}

export async function listInstitutionPolicies(faculty: Types.ObjectId) {
  return AssessmentPolicy.find({ scope: 'KURUM', faculty: { $in: [faculty, null] } })
    .sort({ effectiveOrder: -1, version: -1 })
    .populate('effectiveTerm', 'academicYear season')
    .populate('createdBy', 'name surname')
    .lean();
}

type InstitutionInput = PlanInput & { bonusRule?: ITermBonusRule | null } & Pick<IAssessmentPolicy, 'makeupReplacesFinal' | 'passingScore' | 'minFinalScore' | 'letterGrades' | 'cancelPolicy'> & {
  effectiveTermId: string | null;
  note?: string;
};

/** New institution policy version (Dekanlık). Earlier versions remain for earlier terms. */
export async function saveInstitutionPolicy(actor: UserDocument, input: InstitutionInput) {
  const plan = normalizePlan(input);
  validateBonusRule(input.bonusRule);
  validateLetterGrades(input.letterGrades);
  const faculty = await requireFaculty(actor);
  let effectiveOrder = 0;
  let termName = 'başlangıçtan itibaren';
  if (input.effectiveTermId) {
    const term = await AcademicTerm.findById(input.effectiveTermId);
    if (!term) throw AppError.badRequest('Yürürlük dönemi bulunamadı.');
    if (term.status === 'ARSIV') throw AppError.badRequest('Arşivlenmiş bir döneme yeni kural uygulanamaz.');
    effectiveOrder = term.order;
    termName = `${termLabel(term)} döneminden itibaren`;
  }
  const last = await AssessmentPolicy.findOne({ scope: 'KURUM' }).sort({ version: -1 }).select('version').lean();
  const policy = await AssessmentPolicy.create({
    scope: 'KURUM',
    faculty,
    offering: null,
    effectiveTerm: input.effectiveTermId,
    effectiveOrder,
    version: (last?.version ?? 0) + 1,
    ...plan,
    bonusRule: input.bonusRule ?? null,
    makeupReplacesFinal: input.makeupReplacesFinal,
    passingScore: input.passingScore,
    minFinalScore: input.minFinalScore,
    letterGrades: [...input.letterGrades].sort((a, b) => b.minScore - a.minScore),
    cancelPolicy: input.cancelPolicy,
    note: input.note,
    createdBy: actor._id,
  });
  await audit(actor, {
    action: 'POLICY_SAVED',
    entityType: 'AssessmentPolicy',
    entityId: policy._id,
    summary: `Fakülte değerlendirme kuralı sürüm ${policy.version} (${termName}) kaydedildi: ${describePlan(plan)}.`.slice(0, 1000),
    after: { components: policy.components, groups: policy.groups, bonusRule: policy.bonusRule, makeupReplacesFinal: policy.makeupReplacesFinal, passingScore: policy.passingScore, minFinalScore: policy.minFinalScore },
    reason: input.note,
  });
  return policy;
}

export async function listOfferingPolicies(courseId: Types.ObjectId) {
  return AssessmentPolicy.find({ scope: 'DERS', offering: courseId }).sort({ version: -1 }).populate('createdBy', 'name surname').lean();
}

/** New version of a course offering's assessment plan. */
export async function saveOfferingPolicy(
  actor: UserDocument,
  course: CourseDocument,
  input: PlanInput & { makeupReplacesFinal: boolean; bonusRule?: ITermBonusRule | null; note?: string },
) {
  const plan = normalizePlan(input);
  const current = await resolvePolicy(course);
  if (input.bonusRule !== undefined) {
    const kurum = current.kurum.id ? await AssessmentPolicy.findById(current.kurum.id).select('bonusRule').lean() : null;
    validateBonusRule(input.bonusRule, kurum?.bonusRule);
  }
  const last = await AssessmentPolicy.findOne({ scope: 'DERS', offering: course._id }).sort({ version: -1 }).select('version').lean();
  const policy = await AssessmentPolicy.create({
    scope: 'DERS',
    offering: course._id,
    effectiveTerm: course.term,
    effectiveOrder: await offeringOrder(course),
    version: (last?.version ?? 0) + 1,
    ...plan,
    bonusRule: input.bonusRule === undefined ? (current.ders ? current.bonusRule : null) : input.bonusRule,
    makeupReplacesFinal: input.makeupReplacesFinal,
    note: input.note,
    createdBy: actor._id,
  });
  await audit(actor, {
    action: 'POLICY_SAVED',
    entityType: 'AssessmentPolicy',
    entityId: policy._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} değerlendirme planı sürüm ${policy.version} kaydedildi: ${describePlan(plan)}.`.slice(0, 1000),
    before: { components: current.components, groups: current.groups, makeupReplacesFinal: current.makeupReplacesFinal },
    after: { ...plan, bonusRule: input.bonusRule ?? null, makeupReplacesFinal: input.makeupReplacesFinal },
    reason: input.note,
  });
  return policy;
}
