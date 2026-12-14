import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import type { Exam } from '../types';
import type {
  AdvancedAnalysis,
  AiEvaluation,
  AiStatus,
  Allocation,
  ArchivedReport,
  ArchiveTerm,
  BankItem,
  ComparisonRow,
  EvaluationSection,
  GeneratedBooklets,
  ImprovementAction,
  MappingSuggestion,
  OmrFormInfo, OmrScan,
  OpenAnswer,
  OutcomeRevision,
  OutcomeSuggestion,
  PaperCounts,
  PaperView,
  QuestionExtraction,
  ReportModel,
  ReportScope,
  ReportSubmission,
  ReportType,
  ScoreSuggestion,
  SubmissionInput,
  AiVerification,
} from '../types/phase4';

export const p4Keys = {
  aiStatus: ['ai', 'status'] as const,
  stats: (examId: string) => ['exams', examId, 'statistics'] as const,
  extractions: (examId: string) => ['exams', examId, 'extractions'] as const,
  omr: (examId: string) => ['exams', examId, 'omr'] as const,
  revisions: (examId: string) => ['exams', examId, 'outcome-revisions'] as const,
  suggestions: (examId: string) => ['exams', examId, 'outcome-suggestions'] as const,
  evaluations: (examId: string) => ['exams', examId, 'evaluations'] as const,
  answers: (examId: string, q: number) => ['exams', examId, 'open', q] as const,
};

const scopeParams = (s: ReportScope) => ({ ...s, anonymize: s.anonymize ? 'true' : undefined });

const paperParams = (q: PaperCounts & { students?: string; anonymize?: boolean }) => ({ high: q.high, middle: q.middle, low: q.low, ...(q.students && { students: q.students }), ...(q.anonymize && { anonymize: 'true' }) });

/** Downloads a binary response with the server-provided name. */
export async function downloadFrom(url: string, params: Record<string, unknown>, fallbackName: string) {
  const response = await api.get(url, { params, responseType: 'blob', timeout: 120_000 });
  const cd = (response.headers['content-disposition'] as string | undefined) ?? '';
  const m = /filename\*=UTF-8''([^;]+)/.exec(cd);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const href = URL.createObjectURL(response.data as Blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

export const p4 = {
  aiStatus: () => unwrap<{ status: AiStatus }>(api.get('/ai/status')).then((d) => d.status),
  aiVerify: () => unwrap<AiVerification>(api.post('/ai/verify')),
  aiRequests: (page = 1) => unwrap<{ items: Record<string, unknown>[]; total: number }>(api.get('/ai/requests', { params: { page } })),
  statistics: (examId: string) => unwrap<{ analysis: AdvancedAnalysis }>(api.get(`/exams/${examId}/statistics`)).then((d) => d.analysis),

  extract: (examId: string, useAi: boolean, allowInference = false) =>
    unwrap<{ extraction: QuestionExtraction }>(api.post(`/exams/${examId}/question-extractions`, { useAi, allowInference }, { timeout: 180_000 })).then((d) => d.extraction),
  extractions: (examId: string) => unwrap<{ extractions: QuestionExtraction[] }>(api.get(`/exams/${examId}/question-extractions`)).then((d) => d.extractions),
  approveExtraction: (examId: string, id: string, body: { items: (Omit<QuestionExtraction['items'][number], 'answerSource' | 'pointsSource' | 'status' | 'notes' | 'contentFlags'> & { confirmed: boolean })[]; maxScore?: number; reason?: string }) =>
    unwrap<{ exam: Exam; keyVersion: number | null }>(api.post(`/exams/${examId}/question-extractions/${id}/approve`, body)),
  rejectExtraction: (examId: string, id: string, note?: string) => unwrap(api.post(`/exams/${examId}/question-extractions/${id}/reject`, { note })),

  omrScans: (examId: string) => unwrap<{ scans: OmrScan[] }>(api.get(`/exams/${examId}/omr/scans`)).then((d) => d.scans),
  omrFormInfo: (examId: string) => unwrap<{ form: OmrFormInfo }>(api.get(`/exams/${examId}/omr/scans`)).then((d) => d.form),
  omrUpload: async (examId: string, files: File[], onProgress?: (p: number) => void) => {
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    const r = await api.post(`/exams/${examId}/omr/scans`, form, { timeout: 300_000, onUploadProgress: (e) => onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0) });
    return r.data as { message: string; data: { scans: OmrScan[]; warnings: string[] } };
  },
  omrImage: async (examId: string, id: string) => URL.createObjectURL((await api.get(`/exams/${examId}/omr/scans/${id}/image`, { responseType: 'blob' })).data as Blob),
  omrReview: (examId: string, id: string, body: { studentNumber?: string | null; bookletType?: string | null; answers?: { question: number; value: string }[] }) =>
    unwrap<{ scans: OmrScan[] }>(api.put(`/exams/${examId}/omr/scans/${id}`, body)).then((d) => d.scans),
  omrDelete: (examId: string, id: string) => unwrap<{ scans: OmrScan[] }>(api.delete(`/exams/${examId}/omr/scans/${id}`)).then((d) => d.scans),
  omrImport: (examId: string, replace: boolean) => api.post(`/exams/${examId}/omr/import`, null, { params: replace ? { replace: 'true' } : {} }).then((r) => r.data as { message: string; data: { exam: Exam; warnings: string[] } }),
  omrForm: (examId: string, format: 'pdf' | 'png') => downloadFrom(`/exams/${examId}/omr/form`, { format }, `optik-form.${format}`),

  saveAllocations: (examId: string, allocations: Allocation[], outcomeThreshold?: number | null) =>
    unwrap<{ exam: Exam; version: number }>(api.put(`/exams/${examId}/outcome-allocations`, { allocations, outcomeThreshold })),
  revisions: (examId: string) => unwrap<{ revisions: OutcomeRevision[] }>(api.get(`/exams/${examId}/outcome-revisions`)).then((d) => d.revisions),
  suggestOutcomes: (examId: string) => unwrap<{ suggestion: OutcomeSuggestion }>(api.post(`/exams/${examId}/outcome-suggestions`, null, { timeout: 180_000 })).then((d) => d.suggestion),
  outcomeSuggestions: (examId: string) => unwrap<{ suggestions: OutcomeSuggestion[] }>(api.get(`/exams/${examId}/outcome-suggestions`)).then((d) => d.suggestions),
  decideOutcomeSuggestion: (examId: string, id: string, body: { action: 'KABUL' | 'RED'; allocations?: Allocation[]; note?: string }) =>
    unwrap<{ exam: Exam }>(api.post(`/exams/${examId}/outcome-suggestions/${id}/decide`, body)),

  generateEvaluation: (examId: string) => unwrap<{ evaluation: AiEvaluation }>(api.post(`/exams/${examId}/evaluations`, null, { timeout: 180_000 })).then((d) => d.evaluation),
  evaluations: (examId: string) => unwrap<{ evaluations: AiEvaluation[]; sections: Record<EvaluationSection, string> }>(api.get(`/exams/${examId}/evaluations`)),
  decideEvaluation: (examId: string, id: string, body: { action: 'KABUL' | 'DUZENLE' | 'RED'; texts?: Partial<Record<EvaluationSection, string>>; note?: string }) =>
    unwrap(api.post(`/exams/${examId}/evaluations/${id}/decide`, body)),
  ownEvaluation: (examId: string, texts: Partial<Record<EvaluationSection, string>>) => unwrap(api.post(`/exams/${examId}/evaluations/own`, { texts })),

  saveRubric: (examId: string, q: number, rubric: string, text?: string) => unwrap<{ exam: Exam }>(api.put(`/exams/${examId}/open-questions/${q}/rubric`, { rubric, text })),
  answers: (examId: string, q: number) => unwrap<{ answers: OpenAnswer[]; suggestions: ScoreSuggestion[] }>(api.get(`/exams/${examId}/open-questions/${q}/answers`)),
  saveAnswers: (examId: string, q: number, answers: { studentId: string; text: string }[]) => unwrap<{ answers: OpenAnswer[]; suggestions: ScoreSuggestion[] }>(api.put(`/exams/${examId}/open-questions/${q}/answers`, { answers })),
  suggestScores: (examId: string, q: number) => api.post(`/exams/${examId}/open-questions/${q}/score-suggestions`, null, { timeout: 300_000 }).then((r) => r.data as { message: string; data: { answers: OpenAnswer[]; suggestions: ScoreSuggestion[]; testFixture: boolean } }),
  decideScore: (examId: string, id: string, body: { action: 'KABUL' | 'DUZENLE' | 'RED'; score?: number; note?: string }) => unwrap<{ exam: Exam }>(api.post(`/exams/${examId}/score-suggestions/${id}/decide`, body)),

  papers: (examId: string, q: PaperCounts & { students?: string; anonymize?: boolean }) =>
    unwrap<{ papers: PaperView[]; median: number | null; method: string }>(api.get(`/exams/${examId}/papers`, { params: paperParams(q), timeout: 120_000 })),
  papersPdf: (examId: string, q: PaperCounts & { students?: string; anonymize?: boolean }) => downloadFrom(`/exams/${examId}/papers/pdf`, paperParams(q), 'sinav-kagitlari.pdf'),

  submissions: (params: { courseId?: string; departmentId?: string; termId?: string; status?: string }) => unwrap<{ items: ReportSubmission[] }>(api.get('/reports/submissions', { params: Object.fromEntries(Object.entries(params).filter(([, v]) => v)) })).then((d) => d.items),
  submission: (id: string) => unwrap<{ submission: ReportSubmission }>(api.get(`/reports/submissions/${id}`)).then((d) => d.submission),
  submissionReport: (id: string, version?: number) => unwrap<{ report: ReportModel }>(api.get(`/reports/submissions/${id}/report`, { params: version ? { version } : {}, timeout: 120_000 })).then((d) => d.report),
  submissionDownload: (id: string, format: 'pdf' | 'xlsx' | 'docx', version?: number) => downloadFrom(`/reports/submissions/${id}/report`, { format, ...(version && { version }) }, `rapor.${format}`),
  saveSubmissionDraft: (body: SubmissionInput) => unwrap<{ submission: ReportSubmission }>(api.post('/reports/submissions/draft', body)).then((d) => d.submission),
  sendSubmission: (body: SubmissionInput) => unwrap<{ submission: ReportSubmission }>(api.post('/reports/submissions', body, { timeout: 120_000 })).then((d) => d.submission),
  requestRevision: (id: string, reason: string) => unwrap<{ submission: ReportSubmission }>(api.post(`/reports/submissions/${id}/revision`, { reason })),

  suggestMapping: (examId: string, code: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap<{ suggestion: MappingSuggestion }>(api.post(`/exams/${examId}/booklets/${code}/suggest-mapping`, form, { timeout: 120_000 })).then((d) => d.suggestion);
  },
  previewBooklets: (examId: string, body: { bookletCount: number; shuffleQuestions: boolean; shuffleOptions: boolean; seed?: string }) => unwrap<{ generated: GeneratedBooklets }>(api.post(`/exams/${examId}/booklets/preview`, body)).then((d) => d.generated),
  applyBooklets: (examId: string, body: { bookletCount: number; shuffleQuestions: boolean; shuffleOptions: boolean; seed: string; reason?: string }) => unwrap<{ exam: Exam; generated: GeneratedBooklets }>(api.post(`/exams/${examId}/booklets/generate`, body)),
  bookletDocument: (examId: string, code: string) => downloadFrom(`/exams/${examId}/booklets/${code}/document`, {}, `kitapcik-${code}.docx`),

  reportTypes: () => unwrap<{ types: Record<ReportType, string> }>(api.get('/reports/types')).then((d) => d.types),
  reportModel: (type: ReportType, scope: ReportScope) => unwrap<{ report: ReportModel }>(api.get('/reports/model', { params: { type, ...scopeParams(scope) }, timeout: 120_000 })).then((d) => d.report),
  reportDownload: (type: ReportType, scope: ReportScope, format: 'pdf' | 'xlsx' | 'docx') => downloadFrom('/reports/download', { type, format, ...scopeParams(scope) }, `rapor.${format}`),
  archiveReport: (type: ReportType, scope: ReportScope, note?: string) => unwrap(api.post('/reports/archive', { type, ...scope, note })),
  archivedReports: (params: { courseId?: string; departmentId?: string }) => unwrap<{ items: ArchivedReport[] }>(api.get('/reports/archive', { params })).then((d) => d.items),
  archivedDownload: (id: string, format: 'pdf' | 'xlsx' | 'docx') => downloadFrom(`/reports/archive/${id}/download`, { format }, `rapor.${format}`),

  archiveTerms: () => unwrap<{ terms: ArchiveTerm[] }>(api.get('/history/terms')).then((d) => d.terms),
  offeringArchive: (courseId: string) => unwrap<{ archive: Record<string, unknown> }>(api.get(`/history/offerings/${courseId}`)).then((d) => d.archive),
  comparison: (courseId: string) => unwrap<{ course: { code: string; name: string }; rows: ComparisonRow[] }>(api.get(`/history/comparison/${courseId}`, { timeout: 120_000 })),

  improvements: (params: { courseId?: string; departmentId?: string; status?: string }) => unwrap<{ items: ImprovementAction[] }>(api.get('/improvements', { params })).then((d) => d.items),
  createImprovement: (body: Record<string, unknown>) => unwrap<{ item: ImprovementAction }>(api.post('/improvements', body)),
  improvementStatus: (id: string, status: string, note?: string) => unwrap(api.put(`/improvements/${id}/status`, { status, note })),
  improvementFollowUp: (id: string, result: string, note?: string) => unwrap(api.post(`/improvements/${id}/follow-up`, { result, note })),

  bank: (params: Record<string, string | undefined>) => unwrap<{ items: BankItem[] }>(api.get('/question-bank', { params })).then((d) => d.items),
  bankCreate: (body: Record<string, unknown>) => unwrap(api.post('/question-bank', body)),
  bankUpdate: (id: string, body: Record<string, unknown>) => unwrap(api.put(`/question-bank/${id}`, body)),
  bankDelete: (id: string) => unwrap(api.delete(`/question-bank/${id}`)),
  bankFromExam: (examId: string, questions: number[], visibility: string) => unwrap(api.post('/question-bank/from-exam', { examId, questions, visibility })),
  bankUse: (id: string, examId: string, question: number) => unwrap(api.post(`/question-bank/${id}/use`, { examId, question })),
  bankRefresh: (id: string) => unwrap(api.post(`/question-bank/${id}/refresh`)),
};

export const useAiStatus = () => useQuery({ queryKey: p4Keys.aiStatus, queryFn: p4.aiStatus, staleTime: 60_000 });
export const useStatistics = (examId: string) => useQuery({ queryKey: p4Keys.stats(examId), queryFn: () => p4.statistics(examId), enabled: !!examId });
