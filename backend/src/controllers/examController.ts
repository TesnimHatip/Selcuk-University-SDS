import type { Request } from 'express';
import { CourseDefinition, CourseDefinitionVersion } from '../models/Bologna';
import { consumeUpload } from '../middleware/upload';
import * as examService from '../services/exams/examService';
import * as matching from '../services/exams/matching';
import { afterOutcomesSaved } from '../services/analysis/outcomeService';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';

const examOf = (req: Request) => req.exam!;
const userOf = (req: Request) => req.user!;
const courseOf = (req: Request) => req.course!;
const respondExam = (req: Request) => examService.serializeExam(req.exam!, req.course!, req.courseAccess);

// ------------------------------------------------------------------ course-scoped

export const listCourseExams = asyncHandler(async (req, res) => {
  sendSuccess(res, { exams: await examService.listCourseExams(courseOf(req)._id) });
});

export const createExam = asyncHandler(async (req, res) => {
  const exam = await examService.createExam(courseOf(req), req.body, userOf(req));
  sendSuccess(res, { exam: await examService.serializeExam(exam, courseOf(req), req.courseAccess) }, 'Sınav oluşturuldu.', 201);
});

// ------------------------------------------------------------------ exam

export const getExam = asyncHandler(async (req, res) => {
  sendSuccess(res, { exam: await respondExam(req) });
});

export const deleteExam = asyncHandler(async (req, res) => {
  await examService.deleteExam(examOf(req), courseOf(req), userOf(req));
  sendSuccess(res, null, 'Sınav silindi.');
});

// Step 1 -------------------------------------------------------------

export const uploadOptical = asyncHandler(async (req, res) => {
  const upload = await consumeUpload(req.file);
  const parsed = await examService.uploadOpticalFile(
    examOf(req),
    upload,
    userOf(req),
    req.query.replace === 'true',
    typeof req.query.templateId === 'string' ? req.query.templateId : undefined,
  );
  const keys = parsed.answerKeyCandidates.length;
  sendSuccess(
    res,
    { exam: await respondExam(req), warnings: parsed.warnings },
    `Optik okuyucu dosyası yüklendi: ${parsed.records.length} öğrenci kaydı okundu${keys ? `, ${keys} cevap anahtarı adayı satır ayrıldı` : ''}.`,
  );
});

export const uploadClassList = asyncHandler(async (req, res) => {
  const upload = await consumeUpload(req.file);
  const parsed = await examService.uploadClassListFile(examOf(req), upload, userOf(req), req.query.replace === 'true');
  sendSuccess(
    res,
    { exam: await respondExam(req), warnings: parsed.warnings },
    `Sınıf listesi yüklendi: ${parsed.students.length} öğrenci okundu.`,
  );
});

export const uploadQuestionFile = asyncHandler(async (req, res) => {
  const upload = await consumeUpload(req.file);
  await examService.uploadQuestionFile(examOf(req), upload, userOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, 'Soru dosyası yüklendi.');
});

export const downloadQuestionFile = asyncHandler(async (req, res) => {
  const { data, meta } = await examService.readQuestionFile(examOf(req));
  res.setHeader('Content-Type', meta.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(meta.originalName)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(data);
});

export const completeUpload = asyncHandler(async (req, res) => {
  await examService.completeUploadStep(examOf(req), userOf(req));
  sendSuccess(res, { exam: await respondExam(req) });
});

export const completeClassList = asyncHandler(async (req, res) => {
  await examService.completeClassListStep(examOf(req), userOf(req));
  sendSuccess(res, { exam: await respondExam(req) });
});

// Step 2 -------------------------------------------------------------

export const saveAnswerKey = asyncHandler(async (req, res) => {
  const { mappingReset } = await examService.saveAnswerKey(examOf(req), req.body, userOf(req), courseOf(req));
  const message = req.body.draft
    ? 'Taslak kaydedildi.'
    : mappingReset
      ? 'Cevap anahtarı kaydedildi. Soru sayısı değiştiği için kitapçık soru eşlemesini yeniden yapmalısınız.'
      : 'Cevap anahtarı kaydedildi.';
  sendSuccess(res, { exam: await respondExam(req) }, message);
});

export const saveCanonicalMap = asyncHandler(async (req, res) => {
  await examService.saveCanonicalMap(examOf(req), req.body.mappings, userOf(req), courseOf(req), req.body.reason);
  sendSuccess(res, { exam: await respondExam(req) }, 'Kitapçık soru eşlemesi kaydedildi.');
});

export const answerKeyVersions = asyncHandler(async (req, res) => {
  sendSuccess(res, { versions: await examService.listAnswerKeyVersions(examOf(req)) });
});

// Step 3 -------------------------------------------------------------

export const getMatching = asyncHandler(async (req, res) => {
  examService.requireMatchingStep(examOf(req));
  sendSuccess(res, matching.buildMatchingView(examOf(req)));
});

const matchingResponse = async (req: Request) => {
  await examService.afterMatchingChange(examOf(req), userOf(req));
  return { exam: await respondExam(req), matching: matching.buildMatchingView(examOf(req)) };
};

export const runAutoMatch = asyncHandler(async (req, res) => {
  examService.requireMatchingStep(examOf(req));
  const count = matching.autoMatch(examOf(req));
  sendSuccess(res, await matchingResponse(req), `${count} öğrenci otomatik eşleştirildi.`);
});

export const assignMatch = asyncHandler(async (req, res) => {
  examService.requireMatchingStep(examOf(req));
  const { opticalRecordId, confirmSuggestion } = req.body as { opticalRecordId: string | null; confirmSuggestion?: boolean };
  matching.assignRecord(examOf(req), req.params.studentId, opticalRecordId, !!confirmSuggestion, userOf(req));
  sendSuccess(res, await matchingResponse(req), opticalRecordId ? 'Eşleştirme kaydedildi.' : 'Eşleşme kaldırıldı.');
});

export const dismissSuggestions = asyncHandler(async (req, res) => {
  examService.requireMatchingStep(examOf(req));
  matching.dismissSuggestions(examOf(req), req.params.studentId, req.body.opticalRecordIds);
  sendSuccess(res, await matchingResponse(req), 'Öneri reddedildi.');
});

export const setBooklet = asyncHandler(async (req, res) => {
  examService.requireMatchingStep(examOf(req));
  matching.setBookletOverride(examOf(req), req.params.studentId, req.body.bookletType);
  sendSuccess(res, await matchingResponse(req), 'Kitapçık bilgisi güncellendi.');
});

export const completeMatching = asyncHandler(async (req, res) => {
  await examService.completeMatchingStep(examOf(req), userOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, 'Eşleştirme tamamlandı ve puanlar hesaplandı.');
});

// Grades -------------------------------------------------------------

export const setManualScore = asyncHandler(async (req, res) => {
  await examService.setManualScore(examOf(req), req.params.studentId, req.body.newValue, req.body.reason, userOf(req), courseOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, req.body.newValue === null ? 'Otomatik puana dönüldü.' : 'Puan güncellendi.');
});

export const addBonus = asyncHandler(async (req, res) => {
  const count = await examService.addBonus(examOf(req), req.body.studentIds, req.body.points, req.body.reason, userOf(req), courseOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, `${count} öğrenciye bonus eklendi.`);
});

export const uploadProjectScores = asyncHandler(async (req, res) => {
  const upload = await consumeUpload(req.file);
  const result = await examService.uploadProjectScoresFile(examOf(req), upload, userOf(req));
  sendSuccess(
    res,
    { exam: await respondExam(req), updated: result.updated, errors: result.errors },
    `${result.updated} öğrencinin proje notu kaydedildi.`,
  );
});

export const completeGrades = asyncHandler(async (req, res) => {
  await examService.completeGradesStep(examOf(req), userOf(req));
  sendSuccess(res, { exam: await respondExam(req) });
});

// Learning outcomes ---------------------------------------------------

export const saveLearningOutcomes = asyncHandler(async (req, res) => {
  await examService.saveLearningOutcomes(
    examOf(req),
    req.body.outcomes,
    !!req.body.complete,
    userOf(req),
    courseOf(req),
    req.body.definitionVersion,
  );
  // Phase 4: keep the outcome shares consistent and record a revision.
  await afterOutcomesSaved(examOf(req), userOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, req.body.complete ? 'Sınav değerlendirmesi tamamlandı.' : 'Öğrenme çıktıları kaydedildi.');
});

/** Learning outcomes of the course's Bologna definition (current approved version). */
export const externalLearningOutcomes = asyncHandler(async (req, res) => {
  const course = courseOf(req);
  if (!course.courseDefinition) {
    return sendSuccess(
      res,
      { available: false, outcomes: [] },
      'Bu ders bir Bologna ders tanımına bağlı değil. Öğrenme çıktılarını manuel olarak ekleyebilirsiniz.',
    );
  }
  const definition = await CourseDefinition.findById(course.courseDefinition).select('version code').lean();
  const version = definition && (await CourseDefinitionVersion.findOne({ definition: definition._id, version: definition.version }).lean());
  if (!version || version.snapshot.outcomes.length === 0) {
    return sendSuccess(res, { available: false, outcomes: [] }, 'Bologna ders tanımında öğrenme çıktısı bulunmuyor.');
  }
  sendSuccess(res, {
    available: true,
    provider: 'Bologna (onaylı ders tanımı)',
    definitionVersion: version.version,
    outcomes: version.snapshot.outcomes.map((o) => ({ code: o.code, description: o.description, externalRef: o.code })),
  });
});

// Open-ended ----------------------------------------------------------

export const saveOpenQuestions = asyncHandler(async (req, res) => {
  const maxScores = (req.body.questions as { maxScore: number }[]).map((q) => q.maxScore);
  await examService.saveOpenQuestions(examOf(req), maxScores, !!req.body.complete, userOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, 'Sorular kaydedildi.');
});

export const saveOpenScores = asyncHandler(async (req, res) => {
  await examService.saveOpenScores(examOf(req), req.body.entries, !!req.body.complete, userOf(req));
  sendSuccess(res, { exam: await respondExam(req) }, 'Puanlar kaydedildi.');
});

// Analysis ------------------------------------------------------------

export const getAnalysis = asyncHandler(async (req, res) => {
  sendSuccess(res, { exam: await respondExam(req), analysis: examService.buildAnalysis(examOf(req)) });
});
