import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import { consumeUploads } from '../middleware/upload';
import { AiRequest, ReportArchive } from '../models/Phase4';
import { displayName } from '../services/auditService';
import { audit } from '../services/auditService';
import * as aiService from '../services/ai/aiService';
import { getAiStatus } from '../services/ai/aiService';
import * as opticalTemplates from '../services/opticalTemplateService';
import * as evaluation from '../services/ai/evaluationService';
import * as extraction from '../services/ai/questionExtractionService';
import * as scores from '../services/ai/scoreSuggestionService';
import * as outcomes from '../services/analysis/outcomeService';
import { METHODS } from '../services/analysis/analysisService';
import * as papers from '../services/analysis/paperService';
import * as submissions from '../services/reports/submissionService';
import * as history from '../services/academicHistoryService';
import * as bank from '../services/questionBankService';
import * as examService from '../services/exams/examService';
import * as omr from '../services/omr/omrService';
import { buildReport, REPORT_TYPES, withPaperImages, type ReportModel, type ReportScope, type ReportType } from '../services/reports/reportModel';
import { FORMAT_MIME, renderReport, reportFileName, type ReportFormat } from '../services/reports/reportRender';
import { AppError } from '../utils/AppError';
import { sendSuccess } from '../utils/apiResponse';
import { asyncHandler } from '../utils/asyncHandler';
import { ROLES, effectiveRole } from '../utils/constants';

const examOf = (req: Request) => req.exam!;
const userOf = (req: Request) => req.user!;
const courseOf = (req: Request) => req.course!;
const respondExam = (req: Request) => examService.serializeExam(req.exam!, req.course!, req.courseAccess);

// ------------------------------------------------------------------ AI status

export const aiStatus = asyncHandler(async (_req, res) => {
  // Never includes the key; only whether one is configured.
  sendSuccess(res, { status: await getAiStatus() });
});

export const aiRequests = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const [items, total] = await Promise.all([
    AiRequest.find().sort({ startedAt: -1 }).skip((page - 1) * 50).limit(50).populate('actor', 'name surname').lean(),
    AiRequest.countDocuments(),
  ]);
  sendSuccess(res, { items, total, page });
});

// ------------------------------------------------------------------ statistics

export const statistics = asyncHandler(async (req, res) => {
  const a = await outcomes.examStatistics(examOf(req), courseOf(req));
  sendSuccess(res, { analysis: a });
});

// ------------------------------------------------------------------ representative papers

const papersOf = (req: Request) => {
  const q = req.query as Record<string, string | undefined>;
  const count = (v: string | undefined) => (v === undefined ? undefined : Number(v));
  return papers.papersFor(examOf(req), courseOf(req), { high: count(q.high), middle: count(q.middle), low: count(q.low), students: q.students, anonymize: q.anonymize });
};
export const listPapers = asyncHandler(async (req, res) => {
  const r = papersOf(req);
  const withSvg = await Promise.all(r.papers.map(async (m) => {
    const d = await papers.drawPaper(examOf(req), m);
    return { ...m, source: d.source, svg: papers.shapesToSvg(d.shapes, d.background) };
  }));
  sendSuccess(res, { papers: withSvg, median: r.median, method: METHODS.representative });
});
export const downloadPapers = asyncHandler(async (req, res) => {
  const r = papersOf(req);
  const title = `${courseOf(req).courseCode} ${examService.examLabel(examOf(req))} sınav kâğıtları`;
  const pdf = await papers.papersPdf(examOf(req), r.papers, { title });
  await examService.auditExam(userOf(req), courseOf(req), examOf(req), 'REPORT_DOWNLOADED', `${r.papers.length} sınav kâğıdı PDF olarak indirildi`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="sinav-kagitlari.pdf"; filename*=UTF-8''${encodeURIComponent(`${title}.pdf`)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
});

// ------------------------------------------------------------------ question extraction

export const extract = asyncHandler(async (req, res) => {
  const ex = await extraction.extractQuestions(examOf(req), courseOf(req), userOf(req), !!req.body.useAi, !!req.body.useAi && !!req.body.allowInference);
  sendSuccess(res, { extraction: extraction.publicExtraction(ex) }, `${ex.items.length} soru okundu. Cevapları inceleyip onaylayın.`, 201);
});
export const listExtractions = asyncHandler(async (req, res) => sendSuccess(res, { extractions: await extraction.listExtractions(examOf(req)) }));
export const approveExtraction = asyncHandler(async (req, res) => {
  const r = await extraction.approveExtraction(examOf(req), courseOf(req), userOf(req), req.params.id, req.body);
  sendSuccess(res, { extraction: r.extraction && extraction.publicExtraction(r.extraction), keyVersion: r.keyVersion, exam: await respondExam(req) }, r.keyVersion ? `Cevap anahtarı onaylandı (sürüm ${r.keyVersion}).` : 'Sorular onaylandı.');
});
export const extractionAsset = asyncHandler(async (req, res) => {
  const a = await extraction.readAsset(examOf(req), req.params.id, req.params.assetId);
  res.setHeader('Content-Type', a.mime);
  res.setHeader('Cache-Control', 'private, no-store');
  if (!a.previewable) res.setHeader('Content-Disposition', `attachment; filename="gorsel-${req.params.assetId}.bin"`);
  res.send(a.data);
});
export const rejectExtraction = asyncHandler(async (req, res) => {
  sendSuccess(res, { extraction: extraction.publicExtraction(await extraction.rejectExtraction(examOf(req), courseOf(req), userOf(req), req.params.id, req.body.note)) }, 'Okuma sonucu reddedildi; cevap anahtarı değişmedi.');
});

// ------------------------------------------------------------------ OMR

export const omrBlankForm = asyncHandler(async (req, res) => {
  const exam = examOf(req);
  // The printed form of the exam's optical template (faculty default otherwise), with the exam's question count.
  const form = await opticalTemplates.scanFormFor(exam);
  const fill = { questions: Math.min(exam.questionCount ?? form.layout.answers.questions, form.layout.answers.questions), title: `${courseOf(req).courseCode} ${examService.examLabel(exam)} – Optik Cevap Formu` };
  res.setHeader('X-Optik-Form', encodeURIComponent(`${form.name}${form.version ? ` (sürüm ${form.version})` : ''}`));
  if (req.query.format === 'png') {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="optik-form.png"');
    return res.send(await omr.renderForm(form.layout, fill));
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="optik-form.pdf"');
  res.send(await omr.formPdf(form.layout, fill));
});
export const omrUpload = asyncHandler(async (req, res) => {
  const uploads = await consumeUploads(req.files as Express.Multer.File[] | undefined);
  const r = await omr.uploadScans(examOf(req), userOf(req), uploads);
  sendSuccess(res, { scans: await omr.listScans(examOf(req)), warnings: r.warnings }, `${r.scans.length} form okundu. Belirsiz okumaları "Optik Okuma Kontrolü" ekranında inceleyin.`, 201);
});
export const omrList = asyncHandler(async (req, res) => {
  const form = await opticalTemplates.scanFormFor(examOf(req));
  const l = form.layout;
  sendSuccess(res, {
    scans: await omr.listScans(examOf(req)),
    form: { name: form.name, version: form.version, source: form.source, studentNumberDigits: l.studentNumber.digits, booklets: l.booklet?.codes ?? [], examCodeDigits: l.examCode?.digits ?? 0, nameBox: !!l.nameBox, maxQuestions: l.answers.questions, options: l.answers.options },
  });
});
export const aiVerify = asyncHandler(async (_req, res) => {
  sendSuccess(res, await aiService.verifyConnection(), 'Yapay zekâ yapılandırması doğrulandı.');
});
export const omrImage = asyncHandler(async (req, res) => {
  const img = await omr.scanImage(examOf(req), req.params.id);
  res.setHeader('Content-Type', img.mime);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(img.data);
});
export const omrReview = asyncHandler(async (req, res) => {
  await omr.reviewScan(examOf(req), userOf(req), req.params.id, req.body);
  sendSuccess(res, { scans: await omr.listScans(examOf(req)) }, 'Form kontrol edildi.');
});
export const omrDelete = asyncHandler(async (req, res) => {
  await omr.deleteScan(examOf(req), req.params.id);
  sendSuccess(res, { scans: await omr.listScans(examOf(req)) }, 'Form silindi.');
});
export const omrImport = asyncHandler(async (req, res) => {
  const r = await omr.importScans(examOf(req), courseOf(req), userOf(req), req.query.replace === 'true');
  sendSuccess(res, { exam: await respondExam(req), warnings: r.warnings }, `${r.imported} form sınava aktarıldı; eşleştirme ve puanlama TXT dosyasıyla aynı şekilde yapılır.`);
});

// ------------------------------------------------------------------ outcomes

export const saveAllocations = asyncHandler(async (req, res) => {
  const r = await outcomes.saveAllocations(examOf(req), courseOf(req), userOf(req), req.body.allocations, { outcomeThreshold: req.body.outcomeThreshold });
  sendSuccess(res, { exam: await respondExam(req), version: r.version }, `Eşleştirme kaydedildi (sürüm ${r.version}).`);
});
export const outcomeRevisions = asyncHandler(async (req, res) => sendSuccess(res, { revisions: await outcomes.listRevisions(examOf(req)) }));
export const suggestOutcomes = asyncHandler(async (req, res) => {
  sendSuccess(res, { suggestion: await outcomes.suggestMapping(examOf(req), courseOf(req), userOf(req)) }, 'Yapay zekâ önerisi hazır; kabul etmeden önce inceleyin.', 201);
});
export const listOutcomeSuggestions = asyncHandler(async (req, res) => sendSuccess(res, { suggestions: await outcomes.listSuggestions(examOf(req)) }));
export const decideOutcomeSuggestion = asyncHandler(async (req, res) => {
  const r = await outcomes.decideSuggestion(examOf(req), courseOf(req), userOf(req), req.params.id, req.body);
  sendSuccess(res, { suggestion: r.suggestion, version: r.version, exam: await respondExam(req) }, req.body.action === 'RED' ? 'Öneri reddedildi.' : 'Eşleştirme kaydedildi.');
});

// ------------------------------------------------------------------ evaluation

export const generateEvaluation = asyncHandler(async (req, res) => {
  sendSuccess(res, { evaluation: await evaluation.generateEvaluation(examOf(req), courseOf(req), userOf(req)) }, 'Değerlendirme taslağı hazır; doğrulama sonuçlarını inceleyin.', 201);
});
export const listEvaluations = asyncHandler(async (req, res) => sendSuccess(res, { evaluations: await evaluation.listEvaluations(examOf(req)), sections: evaluation.SECTION_LABELS }));
export const decideEvaluation = asyncHandler(async (req, res) => {
  sendSuccess(res, { evaluation: await evaluation.decideEvaluation(examOf(req), courseOf(req), userOf(req), req.params.id, req.body) }, 'Karar kaydedildi.');
});
export const ownEvaluation = asyncHandler(async (req, res) => {
  sendSuccess(res, { evaluation: await evaluation.writeOwnEvaluation(examOf(req), courseOf(req), userOf(req), req.body.texts) }, 'Değerlendirmeniz kaydedildi.', 201);
});

// ------------------------------------------------------------------ open-ended / AI score

const qOf = (req: Request) => Number(req.params.question);
export const saveRubric = asyncHandler(async (req, res) => {
  await scores.saveRubric(examOf(req), courseOf(req), userOf(req), qOf(req), req.body.rubric, req.body.text);
  sendSuccess(res, { exam: await respondExam(req) }, 'Puanlama anahtarı kaydedildi.');
});
export const saveOpenAnswers = asyncHandler(async (req, res) => {
  await scores.saveAnswers(examOf(req), userOf(req), qOf(req), req.body.answers);
  sendSuccess(res, await scores.listAnswers(examOf(req), qOf(req)), 'Cevaplar kaydedildi.');
});
export const listOpenAnswers = asyncHandler(async (req, res) => sendSuccess(res, await scores.listAnswers(examOf(req), qOf(req))));
export const suggestScores = asyncHandler(async (req, res) => {
  const r = await scores.suggestScores(examOf(req), courseOf(req), userOf(req), qOf(req));
  sendSuccess(res, { ...r, ...(await scores.listAnswers(examOf(req), qOf(req))) }, `${r.created} puan önerisi hazır${r.invalid ? `, ${r.invalid} geçersiz öneri atıldı` : ''}. Öneriler onaylanmadan nota yansımaz.`, 201);
});
export const decideScore = asyncHandler(async (req, res) => {
  const s = await scores.decideScore(examOf(req), courseOf(req), userOf(req), req.params.id, req.body);
  sendSuccess(res, { suggestion: s, exam: await respondExam(req) }, s.status === 'REDDEDILDI' ? 'Öneri reddedildi.' : 'Puan uygulandı.');
});

// ------------------------------------------------------------------ reports

const scopeOf = (q: Record<string, unknown>): ReportScope => ({
  examId: q.examId as string | undefined,
  courseId: q.courseId as string | undefined,
  departmentId: q.departmentId as string | undefined,
  facultyId: q.facultyId as string | undefined,
  termId: q.termId as string | undefined,
  anonymize: q.anonymize === true || q.anonymize === 'true',
  ...((q.high !== undefined || q.middle !== undefined || q.low !== undefined) && { papers: { high: Number(q.high ?? 1), middle: Number(q.middle ?? 1), low: Number(q.low ?? 1) } }),
});

async function sendReport(res: Response, model: ReportModel, format: ReportFormat) {
  const buf = await renderReport(model, format);
  const name = reportFileName(model, format);
  res.setHeader('Content-Type', FORMAT_MIME[format]);
  const ascii = name.replace(/[çğıöşüÇĞİÖŞÜ]/g, (ch) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U' })[ch] ?? '_').replace(/[^ -~]/g, '_');
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(buf);
}

export const reportTypes = asyncHandler(async (_req, res) => sendSuccess(res, { types: REPORT_TYPES }));
export const reportModel = asyncHandler(async (req, res) => {
  const model = await buildReport(userOf(req), req.query.type as ReportType, scopeOf(req.query));
  sendSuccess(res, { report: withPaperImages(model) });
});
export const reportDownload = asyncHandler(async (req, res) => {
  const scope = scopeOf(req.query);
  const model = await buildReport(userOf(req), req.query.type as ReportType, scope);
  const format = (req.query.format as ReportFormat) ?? 'pdf';
  await logReport(req, scope, `${model.title} ${format.toUpperCase()} olarak indirildi${model.anonymized ? ' (anonim)' : ''}`);
  await sendReport(res, model, format);
});

async function logReport(req: Request, scope: ReportScope, what: string) {
  const { Exam } = await import('../models/Exam');
  const { Course } = await import('../models/Course');
  const courseId = scope.courseId ?? (scope.examId ? (await Exam.findById(scope.examId).select('course').lean())?.course?.toString() : undefined);
  const course = courseId ? await Course.findById(courseId).select('courseCode department').lean() : null;
  await audit(userOf(req), {
    action: 'REPORT_DOWNLOADED',
    entityType: 'Report',
    course: course?._id ?? null,
    department: course?.department ?? (scope.departmentId ? new Types.ObjectId(scope.departmentId) : null),
    summary: `${course ? `${course.courseCode}: ` : ''}${what}.`,
  });
}

// ------------------------------------------------------------------ reports sent to the department head

const submissionInput = (b: Record<string, unknown>) => b as unknown as submissions.SubmissionInput;
export const listSubmissions = asyncHandler(async (req, res) => {
  const q = req.query as { courseId?: string; departmentId?: string; termId?: string; status?: 'TASLAK' | 'GONDERILDI' | 'REVIZYON_ISTENDI' };
  const items = q.courseId ? await submissions.listForCourse(userOf(req), q.courseId) : await submissions.listForHead(userOf(req), q);
  sendSuccess(res, { items });
});
export const getSubmission = asyncHandler(async (req, res) => sendSuccess(res, { submission: await submissions.getSubmission(userOf(req), req.params.id) }));
export const submissionReport = asyncHandler(async (req, res) => {
  const model = await submissions.submissionModel(userOf(req), req.params.id, req.query.version ? Number(req.query.version) : undefined);
  const format = req.query.format as ReportFormat | 'json' | undefined;
  if (!format || format === 'json') return sendSuccess(res, { report: model });
  await sendReport(res, model, format);
});
export const saveSubmissionDraft = asyncHandler(async (req, res) => sendSuccess(res, { submission: await submissions.saveDraft(userOf(req), submissionInput(req.body)) }, 'Rapor taslağı kaydedildi. Taslağı yalnızca ders ekibi görür.'));
export const sendSubmission = asyncHandler(async (req, res) => {
  const s = await submissions.sendReport(userOf(req), submissionInput(req.body));
  sendSuccess(res, { submission: s }, `Rapor Bölüm Başkanlığına gönderildi (sürüm ${s.currentVersion}).`, 201);
});
export const requestRevision = asyncHandler(async (req, res) => sendSuccess(res, { submission: await submissions.requestRevision(userOf(req), req.params.id, req.body.reason) }, 'Revizyon isteği öğretim elemanına iletildi.'));

/** "Raporu Arşive Kaydet": the approved model is stored; later downloads reproduce exactly these values. */
export const archiveReport = asyncHandler(async (req, res) => {
  const user = userOf(req);
  const scope = scopeOf(req.body);
  const model = await buildReport(user, req.body.type, scope);
  const exam = scope.examId ? await (await import('../models/Exam')).Exam.findById(scope.examId).select('course').lean() : null;
  const courseId = scope.courseId ?? exam?.course?.toString();
  const course = courseId ? await (await import('../models/Course')).Course.findById(courseId).select('department courseCode').lean() : null;
  const doc = await ReportArchive.create({
    type: req.body.type,
    title: model.title,
    scope: {
      ...(scope.examId && { exam: new Types.ObjectId(scope.examId) }),
      ...(courseId && { course: new Types.ObjectId(courseId) }),
      ...((scope.departmentId || course?.department) && { department: new Types.ObjectId(String(scope.departmentId ?? course!.department)) }),
      ...(scope.facultyId && { faculty: new Types.ObjectId(scope.facultyId) }),
      ...(scope.termId && { term: new Types.ObjectId(scope.termId) }),
    },
    anonymized: model.anonymized,
    model: model as unknown as Record<string, unknown>,
    approvedBy: user._id,
    approvedByName: displayName(user),
    note: req.body.note,
  });
  await audit(user, { action: 'REPORT_ARCHIVED', entityType: 'ReportArchive', entityId: doc._id, ...(courseId && { course: new Types.ObjectId(courseId) }), summary: `${model.title}${course ? ` (${course.courseCode})` : ''} arşive kaydedildi.` });
  sendSuccess(res, { archive: { ...doc.toObject(), model: undefined } }, 'Rapor arşive kaydedildi.', 201);
});

async function assertArchiveAccess(req: Request, a: { scope: Record<string, unknown>; anonymized: boolean }) {
  const user = userOf(req);
  if (a.scope.course) {
    const { Course } = await import('../models/Course');
    const course = await Course.findById(a.scope.course);
    if (!course) throw AppError.notFound('Ders bulunamadı.');
    await history.assertAcademicAccess(user, course);
    return;
  }
  const scope = await import('../services/scopeService');
  if (effectiveRole(user.role) === ROLES.DEKANLIK) {
    const own = await scope.facultyIdOf(user);
    const faculty = a.scope.faculty ? String(a.scope.faculty) : String((await scope.facultyOfDepartment(a.scope.department as Types.ObjectId)) ?? '');
    if (own && faculty === String(own)) return;
  }
  if (a.scope.department && (await (await import('../services/scopeService')).isHeadOf(user._id, String(a.scope.department)))) return;
  throw AppError.forbidden('Bu arşiv kaydına erişim yetkiniz bulunmuyor.');
}

export const listArchivedReports = asyncHandler(async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (req.query.courseId) filter['scope.course'] = new Types.ObjectId(String(req.query.courseId));
  else if (req.query.departmentId) filter['scope.department'] = new Types.ObjectId(String(req.query.departmentId));
  else if (effectiveRole(userOf(req).role) === ROLES.DEKANLIK) {
    // Faculty and department level reports of the own faculty; course reports stay with the course team.
    const { facultyDepartmentIds, requireFaculty } = await import('../services/scopeService');
    const own = await requireFaculty(userOf(req));
    filter['scope.course'] = { $exists: false };
    filter.$or = [{ 'scope.faculty': own }, { 'scope.department': { $in: await facultyDepartmentIds(own) } }];
  } else throw AppError.badRequest('Ders veya bölüm seçilmelidir.');
  if (req.query.departmentId) filter['scope.course'] = { $exists: false };
  const items = await ReportArchive.find(filter).select('-model').sort({ createdAt: -1 }).limit(200).lean();
  if (items[0]) await assertArchiveAccess(req, { scope: items[0].scope as Record<string, unknown>, anonymized: true });
  sendSuccess(res, { items });
});

export const downloadArchivedReport = asyncHandler(async (req, res) => {
  const a = await ReportArchive.findById(req.params.id).lean();
  if (!a) throw AppError.notFound('Arşiv kaydı bulunamadı.');
  await assertArchiveAccess(req, { scope: a.scope as Record<string, unknown>, anonymized: a.anonymized });
  if (req.query.format === 'json') return sendSuccess(res, { report: withPaperImages(a.model as unknown as ReportModel) });
  await sendReport(res, a.model as unknown as ReportModel, (req.query.format as ReportFormat) ?? 'pdf');
});

// ------------------------------------------------------------------ archive, comparison, improvement

export const archiveTerms = asyncHandler(async (req, res) => sendSuccess(res, { terms: await history.archiveTerms(userOf(req)) }));
export const offeringArchive = asyncHandler(async (req, res) => sendSuccess(res, { archive: await history.offeringArchive(userOf(req), req.params.courseId) }));
export const termComparison = asyncHandler(async (req, res) => sendSuccess(res, await history.termComparison(userOf(req), req.params.courseId)));

export const listImprovements = asyncHandler(async (req, res) => sendSuccess(res, { items: await history.listImprovements(userOf(req), req.query as never) }));
export const createImprovement = asyncHandler(async (req, res) => sendSuccess(res, { item: await history.createImprovement(userOf(req), req.body) }, 'İyileştirme eylemi kaydedildi.', 201));
export const improvementStatus = asyncHandler(async (req, res) => sendSuccess(res, { item: await history.updateImprovementStatus(userOf(req), req.params.id, req.body.status, req.body.note) }, 'Durum güncellendi.'));
export const improvementFollowUp = asyncHandler(async (req, res) => sendSuccess(res, { item: await history.evaluateImprovement(userOf(req), req.params.id, req.body) }, 'İzleme sonucu kaydedildi.'));

// ------------------------------------------------------------------ question bank

export const bankList = asyncHandler(async (req, res) => sendSuccess(res, { items: await bank.listItems(userOf(req), req.query as never) }));
export const bankCreate = asyncHandler(async (req, res) => sendSuccess(res, { item: await bank.createItem(userOf(req), req.body) }, 'Soru bankasına eklendi.', 201));
export const bankUpdate = asyncHandler(async (req, res) => sendSuccess(res, { item: await bank.updateItem(userOf(req), req.params.id, req.body) }, 'Soru güncellendi.'));
export const bankDelete = asyncHandler(async (req, res) => {
  await bank.deleteItem(userOf(req), req.params.id);
  sendSuccess(res, null, 'Soru silindi.');
});
export const bankFromExam = asyncHandler(async (req, res) => {
  const items = await bank.addFromExam(userOf(req), req.body.examId, req.body.questions, req.body.visibility);
  sendSuccess(res, { items }, `${items.length} soru soru bankasına eklendi.`, 201);
});
export const bankUse = asyncHandler(async (req, res) => sendSuccess(res, { item: await bank.useInExam(userOf(req), req.params.id, req.body.examId, req.body.question) }, 'Soru sınavda kullanıldı olarak kaydedildi.'));
export const bankRefresh = asyncHandler(async (req, res) => sendSuccess(res, { item: await bank.refreshStats(userOf(req), req.params.id) }));
