import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema } from '../validators/common';
import * as exams from '../controllers/examController';
import * as p4 from '../controllers/phase4Controller';
import { authenticate, requirePasswordChanged } from '../middleware/auth';
import { requireResponsible } from '../middleware/courseAccess';
import { requireExamAccess } from '../middleware/examAccess';
import { uploadOmr, uploadOptical, uploadQuestion, uploadSpreadsheet } from '../middleware/upload';
import { validate } from '../middleware/validate';
import {
  answerKeySchema,
  applyBookletsSchema,
  bookletParamSchema,
  generateBookletsSchema,
  assignMatchSchema,
  bonusSchema,
  bookletOverrideSchema,
  canonicalMapSchema,
  dismissSuggestionsSchema,
  examIdParamSchema,
  learningOutcomesSchema,
  manualScoreSchema,
  openQuestionsSchema,
  openScoresSchema,
  papersQuerySchema,
  replaceQuerySchema,
  studentParamSchema,
} from '../validators/examValidators';
import {
  allocationsSchema,
  approveExtractionSchema,
  evaluationDecisionSchema,
  examQuestionParamSchema,
  examSubIdSchema,
  extractSchema,
  omrReviewSchema,
  openAnswersSchema,
  ownEvaluationSchema,
  rejectSchema,
  replaceQuery,
  rubricSchema,
  scoreDecisionSchema,
  suggestionDecisionSchema,
} from '../validators/phase4Validators';

const router = Router();

// Every exam route: signed in, password changed, and an ACTIVE assignment (SORUMLU or YARDIMCI)
// to the exam's course offering. Changes additionally need an active offering in an open term.
router.use(authenticate, requirePasswordChanged);

const exam = [validate({ params: examIdParamSchema }), requireExamAccess];
const student = [validate({ params: studentParamSchema }), requireExamAccess];

router.get('/:examId', ...exam, exams.getExam);
router.delete('/:examId', ...exam, requireResponsible, exams.deleteExam);
router.get('/:examId/analysis', ...exam, exams.getAnalysis);

// Stage 1 — access is checked before the file is accepted.
router.post('/:examId/files/optical', ...exam, validate({ query: replaceQuerySchema }), uploadOptical.single('file'), exams.uploadOptical);
router.post('/:examId/files/class-list', ...exam, validate({ query: replaceQuerySchema }), uploadSpreadsheet.single('file'), exams.uploadClassList);
router.post('/:examId/files/question', ...exam, uploadQuestion.single('file'), exams.uploadQuestionFile);
router.get('/:examId/files/question', ...exam, exams.downloadQuestionFile);
router.post('/:examId/steps/upload/complete', ...exam, exams.completeUpload);
router.post('/:examId/steps/class-list/complete', ...exam, exams.completeClassList);

// Stage 2
router.put('/:examId/answer-key', ...exam, validate({ body: answerKeySchema }), exams.saveAnswerKey);
router.put('/:examId/canonical-map', ...exam, validate({ body: canonicalMapSchema }), exams.saveCanonicalMap);
// Booklets B, C, D…: mapping suggestion from a document, automatic generation and the printable booklet
const booklet = [validate({ params: bookletParamSchema }), requireExamAccess];
router.post('/:examId/booklets/:code/suggest-mapping', ...booklet, uploadQuestion.single('file'), exams.suggestMapping);
router.post('/:examId/booklets/preview', ...exam, validate({ body: generateBookletsSchema }), exams.previewBooklets);
router.post('/:examId/booklets/generate', ...exam, validate({ body: applyBookletsSchema }), exams.applyBooklets);
router.get('/:examId/booklets/:code/document', ...booklet, exams.bookletDocument);
router.get('/:examId/answer-key-versions', ...exam, exams.answerKeyVersions);

// Stage 3
router.get('/:examId/matching', ...exam, exams.getMatching);
router.post('/:examId/matching/auto', ...exam, exams.runAutoMatch);
router.put('/:examId/matching/students/:studentId', ...student, validate({ body: assignMatchSchema }), exams.assignMatch);
router.post('/:examId/matching/students/:studentId/dismiss', ...student, validate({ body: dismissSuggestionsSchema }), exams.dismissSuggestions);
router.put('/:examId/matching/students/:studentId/booklet', ...student, validate({ body: bookletOverrideSchema }), exams.setBooklet);
router.post('/:examId/steps/matching/complete', ...exam, exams.completeMatching);

// Stage 4
router.put('/:examId/results/:studentId/score', ...student, validate({ body: manualScoreSchema }), exams.setManualScore);
router.post('/:examId/results/bonus', ...exam, validate({ body: bonusSchema }), exams.addBonus);
router.post('/:examId/files/project-scores', ...exam, uploadSpreadsheet.single('file'), exams.uploadProjectScores);
router.post('/:examId/steps/grades/complete', ...exam, exams.completeGrades);

// Stage 5 — learning outcomes
router.put('/:examId/learning-outcomes', ...exam, validate({ body: learningOutcomesSchema }), exams.saveLearningOutcomes);
router.get('/:examId/learning-outcomes/external', ...exam, exams.externalLearningOutcomes);

// Open-ended part (open-ended and mixed exams)
router.put('/:examId/open-questions', ...exam, validate({ body: openQuestionsSchema }), exams.saveOpenQuestions);
router.put('/:examId/open-scores', ...exam, validate({ body: openScoresSchema }), exams.saveOpenScores);

// ------------------------------------------------------------------ Phase 4
const sub = [validate({ params: examSubIdSchema }), requireExamAccess];
const oq = [validate({ params: examQuestionParamSchema }), requireExamAccess];

// Advanced statistics (shared with reports and AI evidence)
router.get('/:examId/statistics', ...exam, p4.statistics);

// Best / middle / weakest papers with the result drawn on the optical sheet
router.get('/:examId/papers', ...exam, validate({ query: papersQuerySchema }), p4.listPapers);
router.get('/:examId/papers/pdf', ...exam, validate({ query: papersQuerySchema }), p4.downloadPapers);

// "AI ile Cevap Anahtarı Oluştur" + "AI Cevap Anahtarı Kontrolü"
router.post('/:examId/question-extractions', ...exam, validate({ body: extractSchema }), p4.extract);
router.get('/:examId/question-extractions', ...exam, p4.listExtractions);
router.post('/:examId/question-extractions/:id/approve', ...sub, validate({ body: approveExtractionSchema }), p4.approveExtraction);
router.post('/:examId/question-extractions/:id/reject', ...sub, validate({ body: rejectSchema }), p4.rejectExtraction);
router.get(
  '/:examId/question-extractions/:id/assets/:assetId',
  validate({ params: z.object({ examId: objectIdSchema, id: objectIdSchema, assetId: z.string().regex(/^g\d{1,3}$/, 'Geçersiz görsel.') }) }),
  requireExamAccess,
  p4.extractionAsset,
);

// "AI ile Optik Tara" + "Optik Okuma Kontrolü"
router.get('/:examId/omr/form', ...exam, p4.omrBlankForm);
router.post('/:examId/omr/scans', ...exam, uploadOmr.array('files', 50), p4.omrUpload);
router.get('/:examId/omr/scans', ...exam, p4.omrList);
router.get('/:examId/omr/scans/:id/image', ...sub, p4.omrImage);
router.put('/:examId/omr/scans/:id', ...sub, validate({ body: omrReviewSchema }), p4.omrReview);
router.delete('/:examId/omr/scans/:id', ...sub, p4.omrDelete);
router.post('/:examId/omr/import', ...exam, validate({ query: replaceQuery }), p4.omrImport);

// Question–outcome mapping ("AI ile Öğrenme Çıktısı Eşleştir")
router.put('/:examId/outcome-allocations', ...exam, validate({ body: allocationsSchema }), p4.saveAllocations);
router.get('/:examId/outcome-revisions', ...exam, p4.outcomeRevisions);
router.post('/:examId/outcome-suggestions', ...exam, p4.suggestOutcomes);
router.get('/:examId/outcome-suggestions', ...exam, p4.listOutcomeSuggestions);
router.post('/:examId/outcome-suggestions/:id/decide', ...sub, validate({ body: suggestionDecisionSchema }), p4.decideOutcomeSuggestion);

// "AI ile Değerlendir"
router.post('/:examId/evaluations', ...exam, p4.generateEvaluation);
router.get('/:examId/evaluations', ...exam, p4.listEvaluations);
router.post('/:examId/evaluations/own', ...exam, validate({ body: ownEvaluationSchema }), p4.ownEvaluation);
router.post('/:examId/evaluations/:id/decide', ...sub, validate({ body: evaluationDecisionSchema }), p4.decideEvaluation);

// Open-ended answers, rubric and "AI Puan Önerisi"
router.put('/:examId/open-questions/:question/rubric', ...oq, validate({ body: rubricSchema }), p4.saveRubric);
router.get('/:examId/open-questions/:question/answers', ...oq, p4.listOpenAnswers);
router.put('/:examId/open-questions/:question/answers', ...oq, validate({ body: openAnswersSchema }), p4.saveOpenAnswers);
router.post('/:examId/open-questions/:question/score-suggestions', ...oq, p4.suggestScores);
router.post('/:examId/score-suggestions/:id/decide', ...sub, validate({ body: scoreDecisionSchema }), p4.decideScore);

export default router;
