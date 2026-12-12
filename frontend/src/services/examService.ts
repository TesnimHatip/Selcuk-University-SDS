import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import type { CancelPolicy, CanonicalMapping, EvaluationType, Exam, ExamAnalysis, ExamType, MatchingView, OpticalTemplate } from '../types';
import { courseKeys } from './courseService';

export const examKeys = {
  detail: (id: string) => ['exams', id] as const,
  matching: (id: string) => ['exams', id, 'matching'] as const,
  analysis: (id: string) => ['exams', id, 'analysis'] as const,
};

export interface AnswerKeyPayload {
  maxScore: number;
  questionCount: number;
  bookletCount: number;
  distributeEvenly: boolean;
  allowMultipleAnswers: boolean;
  booklets: { code: string; answerKey: { question: number; accepted: string[]; points: number }[] }[];
  cancelledQuestions?: number[];
  cancelPolicy?: CancelPolicy;
  source?: string;
  sourceType?: 'MANUEL' | 'OPTIK_ADAY' | 'BELGE_ONAYLI' | 'AI_ONAYLI';
  reason?: string;
  draft?: boolean;
}

export interface OutcomePayload {
  _id?: string;
  code: string;
  description: string;
  questions: number[];
  externalRef?: string;
}

type ExamResponse = { exam: Exam };
type MatchingResponse = { exam: Exam; matching: MatchingView };

export const examService = {
  create: (courseId: string, examType: ExamType, evaluationType: EvaluationType, title?: string) =>
    unwrap<ExamResponse>(api.post(`/courses/${courseId}/exams`, { examType, evaluationType, title })).then((d) => d.exam),
  templates: () => unwrap<{ templates: OpticalTemplate[] }>(api.get('/org/optical-templates')).then((d) => d.templates),
  get: (id: string) => unwrap<ExamResponse>(api.get(`/exams/${id}`)).then((d) => d.exam),
  remove: (id: string) => api.delete(`/exams/${id}`),

  uploadFile: async (
    id: string,
    kind: 'optical' | 'class-list' | 'project-scores' | 'question',
    file: File,
    options: { replace?: boolean; templateId?: string; onProgress?: (percent: number) => void } = {},
  ) => {
    const form = new FormData();
    form.append('file', file);
    const response = await api.post(`/exams/${id}/files/${kind}`, form, {
      params: { ...(options.replace && { replace: 'true' }), ...(options.templateId && { templateId: options.templateId }) },
      timeout: 120_000,
      onUploadProgress: (e) => options.onProgress?.(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
    });
    return response.data as {
      message: string;
      data: { exam: Exam; warnings?: string[]; updated?: number; errors?: string[] };
    };
  },

  completeStep: (id: string, step: 'upload' | 'class-list' | 'matching' | 'grades') =>
    unwrap<ExamResponse>(api.post(`/exams/${id}/steps/${step}/complete`)).then((d) => d.exam),
  saveAnswerKey: (id: string, payload: AnswerKeyPayload) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/answer-key`, payload)).then((d) => d.exam),
  saveCanonicalMap: (id: string, mappings: CanonicalMapping[], reason?: string) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/canonical-map`, { mappings, ...(reason ? { reason } : {}) })).then((d) => d.exam),
  downloadQuestionFile: async (id: string, fileName: string) => {
    const response = await api.get(`/exams/${id}/files/question`, { responseType: 'blob' });
    const url = URL.createObjectURL(response.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  },

  matching: (id: string) => unwrap<MatchingView>(api.get(`/exams/${id}/matching`)),
  autoMatch: (id: string) => unwrap<MatchingResponse>(api.post(`/exams/${id}/matching/auto`)),
  assign: (id: string, studentId: string, opticalRecordId: string | null, confirmSuggestion = false) =>
    unwrap<MatchingResponse>(api.put(`/exams/${id}/matching/students/${studentId}`, { opticalRecordId, confirmSuggestion })),
  dismiss: (id: string, studentId: string, opticalRecordIds: string[]) =>
    unwrap<MatchingResponse>(api.post(`/exams/${id}/matching/students/${studentId}/dismiss`, { opticalRecordIds })),
  setBooklet: (id: string, studentId: string, bookletType: string | null) =>
    unwrap<MatchingResponse>(api.put(`/exams/${id}/matching/students/${studentId}/booklet`, { bookletType })),

  setManualScore: (id: string, studentId: string, newValue: number | null, reason: string) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/results/${studentId}/score`, { newValue, reason })).then((d) => d.exam),
  addBonus: async (id: string, studentIds: 'all' | string[], points: number, reason: string) => {
    const response = await api.post(`/exams/${id}/results/bonus`, { studentIds, points, reason });
    return { exam: response.data.data.exam as Exam, message: response.data.message as string };
  },

  saveOutcomes: (id: string, outcomes: OutcomePayload[], complete: boolean, definitionVersion?: number) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/learning-outcomes`, { outcomes, complete, definitionVersion })).then((d) => d.exam),
  externalOutcomes: async (id: string) => {
    const response = await api.get(`/exams/${id}/learning-outcomes/external`);
    return {
      ...(response.data.data as { available: boolean; outcomes: OutcomePayload[]; definitionVersion?: number; provider?: string }),
      message: response.data.message as string,
    };
  },

  saveOpenQuestions: (id: string, maxScores: number[], complete: boolean) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/open-questions`, { questions: maxScores.map((maxScore) => ({ maxScore })), complete })).then((d) => d.exam),
  saveOpenScores: (id: string, entries: { studentId: string; attended: boolean; scores: (number | null)[] }[], complete: boolean) =>
    unwrap<ExamResponse>(api.put(`/exams/${id}/open-scores`, { entries, complete })).then((d) => d.exam),

  analysis: (id: string) => unwrap<{ exam: Exam; analysis: ExamAnalysis }>(api.get(`/exams/${id}/analysis`)),
};

export const useExam = (id: string) =>
  useQuery({ queryKey: examKeys.detail(id), queryFn: () => examService.get(id), retry: false });

export const useMatching = (id: string, enabled: boolean) =>
  useQuery({ queryKey: examKeys.matching(id), queryFn: () => examService.matching(id), enabled });

export const useExamAnalysis = (id: string) =>
  useQuery({ queryKey: examKeys.analysis(id), queryFn: () => examService.analysis(id), retry: false });

/** Keeps the cached exam in sync after a mutation and refreshes course summaries. */
export function useExamCache(id: string) {
  const queryClient = useQueryClient();
  return {
    setExam: (exam: Exam) => {
      queryClient.setQueryData(examKeys.detail(id), exam);
      queryClient.invalidateQueries({ queryKey: examKeys.analysis(id) });
      queryClient.invalidateQueries({ queryKey: courseKeys.detail(exam.course._id) });
    },
    setMatching: (matching: MatchingView) => queryClient.setQueryData(examKeys.matching(id), matching),
    invalidateMatching: () => queryClient.invalidateQueries({ queryKey: examKeys.matching(id) }),
  };
}

export function useCreateExam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { courseId: string; examType: ExamType; evaluationType: EvaluationType; title?: string }) =>
      examService.create(vars.courseId, vars.examType, vars.evaluationType, vars.title),
    onSuccess: (exam) => {
      queryClient.setQueryData(examKeys.detail(exam._id), exam);
      queryClient.invalidateQueries({ queryKey: courseKeys.detail(exam.course._id) });
    },
  });
}

export const useOpticalTemplateOptions = () => useQuery({ queryKey: ['optical-templates', 'active'], queryFn: examService.templates });
