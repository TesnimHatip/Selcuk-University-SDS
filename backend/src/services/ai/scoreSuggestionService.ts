import { Types } from 'mongoose';
import { z } from 'zod';
import type { CourseDocument } from '../../models/Course';
import type { ExamDocument } from '../../models/Exam';
import { OpenAnswer, ScoreSuggestion } from '../../models/Phase4';
import type { UserDocument } from '../../models/User';
import { AppError } from '../../utils/AppError';
import { round2 } from '../../utils/text';
import { audit, displayName } from '../auditService';
import * as examService from '../exams/examService';
import { anonymize, asUntrustedData, runStructured, UNTRUSTED_DATA_RULE } from './aiService';

/**
 * "AI Puan Önerisi" for open-ended questions. Requirements:
 *  - a rubric saved (approved) by the instructor for the question;
 *  - Bilgi İşlem allowed sending student answers to the external service;
 *  - answers are sent without names/numbers (only "Cevap 1..n"), personal
 *    identifiers inside the answer text are removed;
 *  - a suggestion never changes a grade; "Kabul Et"/"Düzenle" applies the
 *    score through the normal open-score path (audited), "Reddet" discards it.
 */

function openQuestion(exam: ExamDocument, question: number) {
  const q = exam.openQuestions.find((x) => x.question === question);
  if (!q) throw AppError.badRequest(`${question} numaralı açık uçlu soru tanımlı değil.`);
  return q;
}

export async function saveRubric(exam: ExamDocument, course: CourseDocument, user: UserDocument, question: number, rubric: string, text?: string) {
  const q = openQuestion(exam, question);
  q.rubric = rubric.trim().slice(0, 20000);
  q.rubricApproved = q.rubric.length > 0;
  if (text !== undefined) q.text = text.trim().slice(0, 20000);
  exam.markModified('openQuestions');
  exam.updatedBy = user._id;
  await exam.save();
  await audit(user, {
    action: 'RUBRIC_SAVED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examService.examLabel(exam)}: soru ${question} için puanlama anahtarı kaydedildi ve onaylandı.`,
  });
  return q;
}

export async function saveAnswers(exam: ExamDocument, user: UserDocument, question: number, answers: { studentId: string; text: string }[]) {
  openQuestion(exam, question);
  const ids = new Set(exam.studentResults.map((s) => s._id.toString()));
  for (const a of answers) {
    if (!ids.has(a.studentId)) throw AppError.badRequest('Öğrenci bu sınavda bulunamadı.');
    if (a.text.trim()) {
      await OpenAnswer.updateOne(
        { exam: exam._id, student: new Types.ObjectId(a.studentId), question },
        { $set: { text: a.text.trim().slice(0, 20000), updatedBy: user._id } },
        { upsert: true },
      );
    } else {
      await OpenAnswer.deleteOne({ exam: exam._id, student: new Types.ObjectId(a.studentId), question });
    }
  }
}

export async function listAnswers(exam: ExamDocument, question: number) {
  const [answers, suggestions] = await Promise.all([
    OpenAnswer.find({ exam: exam._id, question }).lean(),
    ScoreSuggestion.find({ exam: exam._id, question }).sort({ createdAt: -1 }).lean(),
  ]);
  return { answers, suggestions };
}

export const suggestionSchema = z.object({
  scores: z.array(z.object({ ref: z.number().int(), score: z.number(), explanation: z.string(), needsReview: z.boolean() })),
});

export async function suggestScores(exam: ExamDocument, course: CourseDocument, user: UserDocument, question: number) {
  const q = openQuestion(exam, question);
  if (!q.rubric || !q.rubricApproved) throw AppError.badRequest('Puan önerisi için önce bu sorunun puanlama anahtarını (rubrik) yazıp kaydetmelisiniz.');
  const answers = await OpenAnswer.find({ exam: exam._id, question }).lean();
  if (!answers.length) throw AppError.badRequest('Bu soru için kayıtlı öğrenci cevabı yok.');
  if (answers.length > 60) throw AppError.badRequest('Tek seferde en fazla 60 cevap için öneri alınabilir.');
  const students = new Map(exam.studentResults.map((s) => [s._id.toString(), s]));
  const names = [...students.values()].flatMap((s) => [s.fullName, s.studentNumber]).filter(Boolean) as string[];
  const refs = answers.map((a, i) => ({ ref: i + 1, answer: a }));
  const payload = refs.map((r) => `<cevap no="${r.ref}">\n${anonymize(r.answer.text, names).replace(/<\/?cevap[^>]*>/g, '')}\n</cevap>`).join('\n');

  const result = await runStructured({
    task: 'PUAN_ONERISI',
    system: [
      'Sen bir üniversite sınavında açık uçlu cevaplar için öğretim elemanına puan ÖNERİSİ hazırlayan bir yardımcısın.',
      `Her cevabı verilen puanlama anahtarına göre 0 ile ${q.maxScore} arasında puanla. Kısa ve somut bir gerekçe yaz.`,
      'Cevap okunaksız, konu dışı veya anahtarın kapsamadığı bir yaklaşım içeriyorsa needsReview=true işaretle.',
      'Öneri resmi not değildir; son kararı öğretim elemanı verir.',
      UNTRUSTED_DATA_RULE,
    ].join('\n'),
    content: [
      { type: 'text', text: asUntrustedData('soru', q.text ?? `Soru ${question}`) },
      { type: 'text', text: asUntrustedData('puanlama_anahtari', q.rubric) },
      { type: 'text', text: asUntrustedData('ogrenci_cevaplari', payload) },
    ],
    schema: suggestionSchema,
    inputSummary: `${course.courseCode} ${examService.examLabel(exam)} soru ${question}: ${answers.length} anonim cevap (ad/numara gönderilmedi)`,
    actor: user,
    course: course._id,
    exam: exam._id,
    requireStudentAnswerPermission: true,
  });

  let invalid = 0;
  const created = [];
  for (const s of result.data.scores) {
    const r = refs.find((x) => x.ref === s.ref);
    if (!r || !(s.score >= 0 && s.score <= q.maxScore)) {
      invalid++;
      continue;
    }
    await ScoreSuggestion.updateMany({ exam: exam._id, student: r.answer.student, question, status: 'BEKLIYOR' }, { $set: { status: 'REDDEDILDI' } });
    created.push(
      await ScoreSuggestion.create({
        exam: exam._id,
        student: r.answer.student,
        question,
        aiRequest: result.requestId,
        provider: result.provider,
        model: result.model,
        suggestedScore: round2(s.score),
        maxScore: q.maxScore,
        explanation: s.explanation.slice(0, 3000),
        needsReview: s.needsReview,
        createdBy: user._id,
      }),
    );
  }
  return { created: created.length, invalid, missing: refs.length - created.length - invalid, testFixture: result.testFixture };
}

/** Applies one approved score through the regular open-score path. */
async function applyScore(exam: ExamDocument, user: UserDocument, studentId: string, question: number, score: number) {
  const student = exam.studentResults.find((s) => s._id.toString() === studentId);
  if (!student) throw AppError.notFound('Öğrenci bulunamadı.');
  if (!student.attended && exam.evaluationType === 'MIXED') throw AppError.badRequest('Sınava girmemiş öğrenciye puan verilemez.');
  const scores = exam.openQuestions.map((oq) => {
    if (oq.question === question) return score;
    return student.questionResults.find((r) => r.question === oq.question && r.status === 'SCORED')?.earned ?? null;
  });
  return examService.saveOpenScores(exam, [{ studentId, attended: true, scores }], false, user);
}

export async function decideScore(
  exam: ExamDocument,
  course: CourseDocument,
  user: UserDocument,
  id: string,
  d: { action: 'KABUL' | 'DUZENLE' | 'RED'; score?: number; note?: string },
) {
  const s = await ScoreSuggestion.findOne({ _id: id, exam: exam._id });
  if (!s) throw AppError.notFound('Puan önerisi bulunamadı.');
  if (s.status !== 'BEKLIYOR') throw AppError.conflict('Bu öneri zaten karara bağlanmış.');
  const student = exam.studentResults.find((x) => x._id.equals(s.student));
  if (d.action === 'RED') {
    s.status = 'REDDEDILDI';
  } else {
    const score = d.action === 'KABUL' ? s.suggestedScore : d.score;
    if (score === undefined || score === null || !(score >= 0 && score <= s.maxScore)) throw AppError.badRequest(`Puan 0 ile ${s.maxScore} arasında olmalıdır.`);
    await applyScore(exam, user, s.student.toString(), s.question, round2(score));
    s.status = d.action === 'KABUL' ? 'ONAYLANDI' : 'DUZENLENDI';
    s.finalScore = round2(score);
  }
  s.decisions.push({ action: s.status, by: user._id, byName: displayName(user), at: new Date(), note: d.note });
  await s.save();
  await audit(user, {
    action: 'SCORE_SUGGESTION_DECIDED',
    entityType: 'Exam',
    entityId: exam._id,
    course: course._id,
    department: course.department,
    summary: `${course.courseCode} ${examService.examLabel(exam)} soru ${s.question}, ${student?.studentNumber ?? 'öğrenci'}: puan önerisi (${s.suggestedScore}) ${s.status === 'REDDEDILDI' ? 'reddedildi' : `uygulandı, verilen puan ${s.finalScore}`}.`,
    before: { suggestedScore: s.suggestedScore },
    after: { status: s.status, finalScore: s.finalScore ?? null },
  });
  return s;
}
