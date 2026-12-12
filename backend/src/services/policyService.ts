import type { Types } from 'mongoose';
import type { CourseDocument } from '../models/Course';
import { AssessmentPolicy, type IAssessmentPolicy, type IPolicyComponent } from '../models/Governance';
import { AcademicTerm, termLabel } from '../models/Organization';
import { DEFAULT_LETTER_GRADES, type ILetterGrade } from '../models/SystemSettings';
import type { UserDocument } from '../models/User';
import { AppError } from '../utils/AppError';
import { CANCEL_POLICIES, EXAM_TYPE_LABELS, type CancelPolicy } from '../utils/constants';
import { audit } from './auditService';
import { getSettings } from './settingsService';

/**
 * Versioned assessment rules (Yönerge 3 and 6: "merkezi kural değişiklikleri
 * yürürlük tarihi ve dönem belirtilerek sürümlenir").
 */

export interface ResolvedPolicy {
  components: IPolicyComponent[];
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

function validateLetterGrades(letterGrades: ILetterGrade[]) {
  if (letterGrades.length < 2) throw AppError.badRequest('En az iki harf notu tanımlanmalıdır.');
  if (new Set(letterGrades.map((l) => l.letter)).size !== letterGrades.length) throw AppError.badRequest('Harf notları birbirinden farklı olmalıdır.');
  if (!letterGrades.some((l) => l.minScore === 0)) throw AppError.badRequest('Alt sınırı 0 olan bir harf notu tanımlanmalıdır.');
}

/** Institution policy in force for a term position (latest version whose effective term is not later). */
async function institutionPolicyFor(order: number) {
  return AssessmentPolicy.findOne({ scope: 'KURUM', effectiveOrder: { $lte: order } })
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
  const kurum = await institutionPolicyFor(await offeringOrder(course));
  const ders = await AssessmentPolicy.findOne({ scope: 'DERS', offering: course._id }).sort({ version: -1 });

  let base: Omit<ResolvedPolicy, 'ders' | 'kurum'>;
  let kurumInfo: ResolvedPolicy['kurum'];
  if (kurum) {
    base = {
      components: kurum.components,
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
    ...(ders && { components: ders.components, makeupReplacesFinal: ders.makeupReplacesFinal }),
    letterGrades: [...base.letterGrades].sort((a, b) => b.minScore - a.minScore),
    kurum: kurumInfo,
    ders: ders ? { id: ders._id, version: ders.version } : null,
  };
}

export async function listInstitutionPolicies() {
  return AssessmentPolicy.find({ scope: 'KURUM' })
    .sort({ effectiveOrder: -1, version: -1 })
    .populate('effectiveTerm', 'academicYear season')
    .populate('createdBy', 'name surname')
    .lean();
}

type InstitutionInput = Pick<IAssessmentPolicy, 'components' | 'makeupReplacesFinal' | 'passingScore' | 'minFinalScore' | 'letterGrades' | 'cancelPolicy'> & {
  effectiveTermId: string | null;
  note?: string;
};

/** New institution policy version (Dekanlık). Earlier versions remain for earlier terms. */
export async function saveInstitutionPolicy(actor: UserDocument, input: InstitutionInput) {
  validateComponents(input.components);
  validateLetterGrades(input.letterGrades);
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
    offering: null,
    effectiveTerm: input.effectiveTermId,
    effectiveOrder,
    version: (last?.version ?? 0) + 1,
    components: input.components,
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
    summary: `Kurum değerlendirme kuralı sürüm ${policy.version} (${termName}) kaydedildi.`,
    after: { components: policy.components, makeupReplacesFinal: policy.makeupReplacesFinal, passingScore: policy.passingScore, minFinalScore: policy.minFinalScore },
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
  input: { components: IPolicyComponent[]; makeupReplacesFinal: boolean; note?: string },
) {
  validateComponents(input.components);
  const last = await AssessmentPolicy.findOne({ scope: 'DERS', offering: course._id }).sort({ version: -1 }).select('version').lean();
  const policy = await AssessmentPolicy.create({
    scope: 'DERS',
    offering: course._id,
    effectiveTerm: course.term,
    effectiveOrder: await offeringOrder(course),
    version: (last?.version ?? 0) + 1,
    components: input.components,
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
    summary: `${course.courseCode} değerlendirme planı sürüm ${policy.version} kaydedildi: ${input.components
      .map((c) => `${EXAM_TYPE_LABELS[c.examType]} %${c.weight}`)
      .join(', ')}.`,
    after: { components: input.components, makeupReplacesFinal: input.makeupReplacesFinal },
    reason: input.note,
  });
  return policy;
}
