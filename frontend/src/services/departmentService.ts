import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import type {
  BolognaImport,
  BolognaProvider,
  BolognaProviderId,
  CompletionRow,
  CourseAssignment,
  CourseDefinition,
  DefinitionVersion,
  OfferingPolicyVersion,
  OfferingRow,
  OfferingStatus,
  PolicyComponent,
  ResolvedPolicy,
  User,
} from '../types';

const base = (departmentId: string) => `/department/${departmentId}`;

export const departmentKeys = {
  all: ['department'] as const,
  definitions: (d: string) => ['department', d, 'definitions'] as const,
  history: (d: string, id: string) => ['department', d, 'history', id] as const,
  providers: (d: string) => ['department', d, 'providers'] as const,
  imports: (d: string) => ['department', d, 'imports'] as const,
  import: (d: string, id: string) => ['department', d, 'import', id] as const,
  offerings: (d: string, t: string) => ['department', d, 'offerings', t] as const,
  instructors: (d: string) => ['department', d, 'instructors'] as const,
  assignments: (d: string, c: string) => ['department', d, 'assignments', c] as const,
  completion: (d: string, t: string) => ['department', d, 'completion', t] as const,
  policy: (d: string, c: string) => ['department', d, 'policy', c] as const,
};

export const departmentService = {
  definitions: (d: string) => unwrap<{ definitions: CourseDefinition[] }>(api.get(`${base(d)}/definitions`)).then((r) => r.definitions),
  history: (d: string, id: string) =>
    unwrap<{ definition: CourseDefinition; versions: DefinitionVersion[] }>(api.get(`${base(d)}/definitions/${id}/history`)),
  providers: (d: string) => unwrap<{ providers: BolognaProvider[] }>(api.get(`${base(d)}/bologna/providers`)).then((r) => r.providers),
  fetch: (d: string, provider: BolognaProviderId, programUrl?: string) =>
    unwrap<{ import: BolognaImport }>(api.post(`${base(d)}/bologna/fetch`, { provider, ...(programUrl ? { programUrl } : {}) }, { timeout: 180000 })),
  importFile: (d: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return unwrap<{ import: BolognaImport }>(api.post(`${base(d)}/bologna/import-file`, form));
  },
  imports: (d: string) => unwrap<{ imports: BolognaImport[] }>(api.get(`${base(d)}/bologna/imports`)).then((r) => r.imports),
  getImport: (d: string, id: string) => unwrap<{ import: BolognaImport }>(api.get(`${base(d)}/bologna/imports/${id}`)).then((r) => r.import),
  applyImport: (d: string, id: string, selectedCodes: string[], note?: string) =>
    unwrap<{ import: BolognaImport }>(api.post(`${base(d)}/bologna/imports/${id}/apply`, { selectedCodes, note })),
  rejectImport: (d: string, id: string, note?: string) => unwrap(api.post(`${base(d)}/bologna/imports/${id}/reject`, { note })),
  offerings: (d: string, termId: string) =>
    unwrap<{ rows: OfferingRow[] }>(api.get(`${base(d)}/offerings`, { params: { termId } })).then((r) => r.rows),
  setStatus: (d: string, body: { termId: string; definitionId: string; status: OfferingStatus; reason?: string }) =>
    unwrap(api.post(`${base(d)}/offerings/status`, body)),
  instructors: (d: string) => unwrap<{ users: User[] }>(api.get(`${base(d)}/instructors`)).then((r) => r.users),
  assignments: (d: string, courseId: string) =>
    unwrap<{ assignments: CourseAssignment[] }>(api.get(`${base(d)}/offerings/${courseId}/assignments`)).then((r) => r.assignments),
  setInstructors: (d: string, courseId: string, instructorIds: string[]) => unwrap(api.put(`${base(d)}/offerings/${courseId}/instructors`, { instructorIds })),
  policy: (d: string, courseId: string) =>
    unwrap<{ policy: ResolvedPolicy; history: OfferingPolicyVersion[] }>(api.get(`${base(d)}/offerings/${courseId}/assessment-policy`)),
  savePolicy: (d: string, courseId: string, body: { components: PolicyComponent[]; makeupReplacesFinal: boolean; note?: string }) =>
    unwrap(api.put(`${base(d)}/offerings/${courseId}/assessment-policy`, body)),
  completion: (d: string, termId: string) =>
    unwrap<{ offerings: CompletionRow[] }>(api.get(`${base(d)}/completion`, { params: { termId } })).then((r) => r.offerings),
};

export const useDefinitions = (d: string) => useQuery({ queryKey: departmentKeys.definitions(d), queryFn: () => departmentService.definitions(d), enabled: !!d });
export const useDefinitionHistory = (d: string, id: string | null) =>
  useQuery({ queryKey: departmentKeys.history(d, id ?? ''), queryFn: () => departmentService.history(d, id!), enabled: !!d && !!id });
export const useProviders = (d: string) => useQuery({ queryKey: departmentKeys.providers(d), queryFn: () => departmentService.providers(d), enabled: !!d });
export const useImports = (d: string) => useQuery({ queryKey: departmentKeys.imports(d), queryFn: () => departmentService.imports(d), enabled: !!d });
export const useImport = (d: string, id: string) => useQuery({ queryKey: departmentKeys.import(d, id), queryFn: () => departmentService.getImport(d, id), enabled: !!d && !!id });
export const useOfferings = (d: string, t: string) =>
  useQuery({ queryKey: departmentKeys.offerings(d, t), queryFn: () => departmentService.offerings(d, t), enabled: !!d && !!t });
export const useDepartmentInstructors = (d: string, enabled = true) =>
  useQuery({ queryKey: departmentKeys.instructors(d), queryFn: () => departmentService.instructors(d), enabled: !!d && enabled });
export const useOfferingAssignments = (d: string, c: string | null) =>
  useQuery({ queryKey: departmentKeys.assignments(d, c ?? ''), queryFn: () => departmentService.assignments(d, c!), enabled: !!d && !!c });
export const useCompletion = (d: string, t: string) =>
  useQuery({ queryKey: departmentKeys.completion(d, t), queryFn: () => departmentService.completion(d, t), enabled: !!d && !!t });
export const useOfferingPolicy = (d: string, c: string | null) =>
  useQuery({ queryKey: departmentKeys.policy(d, c ?? ''), queryFn: () => departmentService.policy(d, c!), enabled: !!d && !!c });

export function useDepartmentMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: departmentKeys.all });
      queryClient.invalidateQueries({ queryKey: ['courses'] });
      queryClient.invalidateQueries({ queryKey: ['admin'] });
    },
  });
}
