import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import type {
  Course,
  CourseAssignment,
  CourseDetail,
  OfferingPolicyVersion,
  PeriodsResponse,
  BonusRule,
  PolicyComponent,
  PolicyGroup,
  ResolvedPolicy,
  TermEvaluationResponse,
  User,
} from '../types';

/** Assessment plan of a course: groups or flat components. */
export interface PlanPayload {
  components?: PolicyComponent[];
  groups?: PolicyGroup[];
  bonusRule?: BonusRule | null;
  makeupReplacesFinal: boolean;
  note?: string;
}

export interface CourseListFilter {
  termId?: string;
  academicYear?: string;
  scope?: 'active' | 'all';
}

export const courseKeys = {
  all: ['courses'] as const,
  periods: ['courses', 'periods'] as const,
  list: (f: CourseListFilter) => ['courses', 'list', f.termId ?? '', f.academicYear ?? '', f.scope ?? 'active'] as const,
  detail: (id: string) => ['courses', 'detail', id] as const,
  assignments: (id: string) => ['courses', 'assignments', id] as const,
  eligible: (id: string) => ['courses', 'eligible-assistants', id] as const,
  policy: (id: string) => ['courses', 'policy', id] as const,
  termEvaluation: (id: string) => ['courses', 'term-evaluation', id] as const,
};

export const courseService = {
  periods: () => unwrap<PeriodsResponse>(api.get('/courses/periods')),
  list: (f: CourseListFilter) => unwrap<{ courses: Course[] }>(api.get('/courses', { params: f })).then((d) => d.courses),
  get: (id: string) => unwrap<CourseDetail>(api.get(`/courses/${encodeURIComponent(id)}`)),
  assignments: (id: string) => unwrap<{ assignments: CourseAssignment[] }>(api.get(`/courses/${id}/assignments`)).then((d) => d.assignments),
  eligibleAssistants: (id: string) => unwrap<{ users: User[] }>(api.get(`/courses/${id}/assistants/eligible`)).then((d) => d.users),
  assignAssistant: (id: string, userId: string) => unwrap(api.post(`/courses/${id}/assistants`, { userId })),
  revokeAssistant: (id: string, userId: string, reason?: string) => unwrap(api.delete(`/courses/${id}/assistants/${userId}`, { data: { reason } })),
  policy: (id: string) => unwrap<{ policy: ResolvedPolicy; history: OfferingPolicyVersion[] }>(api.get(`/courses/${id}/assessment-policy`)),
  savePolicy: (id: string, body: PlanPayload) =>
    unwrap<{ policy: ResolvedPolicy; history: OfferingPolicyVersion[] }>(api.put(`/courses/${id}/assessment-policy`, body)),
  setTermBonus: (id: string, body: { studentNumber: string; points: number; reason: string }) => unwrap<TermEvaluationResponse>(api.put(`/courses/${id}/term-bonus`, body)),
  termEvaluation: (id: string) => unwrap<TermEvaluationResponse>(api.get(`/courses/${id}/term-evaluation`)),
  finalizeTermEvaluation: (id: string, reason?: string) => unwrap<TermEvaluationResponse>(api.post(`/courses/${id}/term-evaluation/finalize`, { reason })),
};

// Assignments change in other sessions (the department head assigns a course): refresh on return to the window.
export const usePeriods = (enabled = true) => useQuery({ queryKey: courseKeys.periods, queryFn: courseService.periods, enabled, refetchOnWindowFocus: true });

export const useMyCourses = (f: CourseListFilter, enabled = true) =>
  useQuery({ queryKey: courseKeys.list(f), queryFn: () => courseService.list(f), enabled, refetchOnWindowFocus: true, refetchOnMount: 'always' });

export const useCourseDetail = (id: string) =>
  useQuery({ queryKey: courseKeys.detail(id), queryFn: () => courseService.get(id), enabled: !!id, retry: false });

export const useCourseAssignments = (id: string) =>
  useQuery({ queryKey: courseKeys.assignments(id), queryFn: () => courseService.assignments(id) });

export const useEligibleAssistants = (id: string, enabled: boolean) =>
  useQuery({ queryKey: courseKeys.eligible(id), queryFn: () => courseService.eligibleAssistants(id), enabled });

export const useCoursePolicy = (id: string) => useQuery({ queryKey: courseKeys.policy(id), queryFn: () => courseService.policy(id) });

export const useTermEvaluation = (id: string) =>
  useQuery({ queryKey: courseKeys.termEvaluation(id), queryFn: () => courseService.termEvaluation(id), retry: false });

/** Mutation that refreshes every course query on success. */
export function useCourseMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => queryClient.invalidateQueries({ queryKey: courseKeys.all }) });
}
