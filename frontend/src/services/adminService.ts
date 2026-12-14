import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { downloadFrom } from './phase4Service';
import type {
  AcademicTerm,
  AdminOverview,
  CancelPolicy,
  Course,
  Department,
  Faculty,
  InstitutionPolicy,
  LetterGrade,
  OpticalTemplate,
  OpticalTemplateVersion,
  PasswordResetRequest,
  BonusRule,
  PolicyComponent,
  PolicyGroup,
  ResetRequestStatus,
  Role,
  SystemSettings,
  TermSeason,
  TermStatus,
  User,
} from '../types';

export interface UserFilters {
  search?: string;
  role?: Role | '';
  status?: 'aktif' | 'pasif' | '';
  departmentId?: string;
}

export interface UserInput {
  name: string;
  surname: string;
  email: string;
  personnelNumber: string;
  role?: Role;
  department?: string | null;
  faculty?: string | null;
}

export interface TemplateInput {
  name: string;
  description?: string;
  encoding: OpticalTemplateVersion['encoding'];
  fields: OpticalTemplateVersion['fields'];
  answerKeyRule: OpticalTemplateVersion['answerKeyRule'];
  form?: OpticalTemplateVersion['form'];
  isDefault?: boolean;
  isActive?: boolean;
  note?: string;
}

export interface InstitutionPolicyInput {
  effectiveTermId: string | null;
  components?: PolicyComponent[];
  groups?: PolicyGroup[];
  bonusRule?: BonusRule | null;
  makeupReplacesFinal: boolean;
  passingScore: number;
  minFinalScore: number | null;
  letterGrades: LetterGrade[];
  cancelPolicy: CancelPolicy;
  note?: string;
}

const clean = <T extends object>(params: T) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined));

export const adminKeys = {
  all: ['admin'] as const,
  overview: ['admin', 'overview'] as const,
  users: (filters: UserFilters = {}) => ['admin', 'users', filters] as const,
  resetRequests: (status?: string) => ['admin', 'reset-requests', status ?? 'all'] as const,
  courses: (termId?: string, search?: string) => ['admin', 'courses', termId ?? 'all', search ?? ''] as const,
  settings: ['admin', 'settings'] as const,
  templates: ['admin', 'optical-templates'] as const,
  policies: ['admin', 'policies'] as const,
  legacy: ['admin', 'legacy-courses'] as const,
  faculties: ['admin', 'org', 'faculties'] as const,
  departments: (all: boolean) => ['admin', 'org', 'departments', all] as const,
  terms: ['admin', 'org', 'terms'] as const,
};

export const adminService = {
  overview: () => unwrap<AdminOverview>(api.get('/admin/overview')),

  users: (filters: UserFilters) =>
    unwrap<{ users: User[] }>(api.get('/admin/users', { params: clean(filters) })).then((d) => d.users),
  createUser: (input: UserInput) =>
    unwrap<{ user: User; temporaryPassword: string }>(api.post('/admin/users', input)),
  updateUser: (id: string, input: Partial<UserInput>) =>
    unwrap<{ user: User }>(api.patch(`/admin/users/${id}`, input)),
  setUserStatus: (id: string, isActive: boolean) =>
    unwrap<{ user: User }>(api.patch(`/admin/users/${id}/status`, { isActive })),
  setUserRole: (id: string, role: Role) => unwrap<{ user: User }>(api.patch(`/admin/users/${id}/role`, { role })),
  resetUserPassword: (id: string) =>
    unwrap<{ user: User; temporaryPassword: string }>(api.post(`/admin/users/${id}/reset-password`)),

  resetRequests: (status?: ResetRequestStatus) =>
    unwrap<{ requests: PasswordResetRequest[] }>(
      api.get('/admin/password-reset-requests', { params: clean({ status }) }),
    ).then((d) => d.requests),
  approveResetRequest: (id: string) =>
    unwrap<{ request: PasswordResetRequest; temporaryPassword: string }>(
      api.post(`/admin/password-reset-requests/${id}/approve`),
    ),
  rejectResetRequest: (id: string, note?: string) =>
    unwrap<{ request: PasswordResetRequest }>(api.post(`/admin/password-reset-requests/${id}/reject`, { note })),

  courses: (termId?: string, search?: string) =>
    unwrap<{ courses: Course[] }>(api.get('/admin/courses', { params: clean({ termId, search }) })).then((d) => d.courses),

  settings: () => unwrap<{ settings: SystemSettings }>(api.get('/admin/settings')).then((d) => d.settings),
  updateSettings: (changes: Partial<SystemSettings>) =>
    unwrap<{ settings: SystemSettings }>(api.put('/admin/settings', changes)).then((d) => d.settings),

  templates: () => unwrap<{ templates: OpticalTemplate[] }>(api.get('/admin/optical-templates')).then((d) => d.templates),
  saveTemplate: (input: TemplateInput, id?: string) =>
    unwrap<{ template: OpticalTemplate; versionCreated?: boolean }>(id ? api.put(`/admin/optical-templates/${id}`, input) : api.post('/admin/optical-templates', input)),
  previewTemplate: (file: File, layout: Pick<TemplateInput, 'encoding' | 'fields' | 'answerKeyRule'>) => {
    const form = new FormData();
    form.append('layout', JSON.stringify(layout));
    form.append('file', file);
    return unwrap<{ preview: TemplatePreview }>(api.post('/admin/optical-templates/preview', form)).then((d) => d.preview);
  },

  /** Drawing and checks of an unsaved layout. */
  illustrateTemplate: (body: { name: string; fields: TemplateInput['fields']; form: TemplateInput['form'] }) => unwrap<TemplateDrawing>(api.post('/admin/optical-templates/illustration', body)),
  templateForm: (id: string, version: number) => unwrap<TemplateDrawing>(api.get(`/admin/optical-templates/${id}/form`, { params: { format: 'svg', version } })),
  templateFormPdf: (id: string, version: number) => downloadFrom(`/admin/optical-templates/${id}/form`, { format: 'pdf', version }, `optik-form-v${version}.pdf`),
  /** Scannable A4 form (what is printed and read by "Optik Form Tarama") as an image URL for the preview. */
  templateScanFormImage: async (id: string, version: number) => URL.createObjectURL((await api.get(`/admin/optical-templates/${id}/scan-form`, { params: { format: 'png', version }, responseType: 'blob' })).data as Blob),
  templateScanFormPdf: (id: string, version: number) => downloadFrom(`/admin/optical-templates/${id}/scan-form`, { format: 'pdf', version }, `optik-cevap-formu-v${version}.pdf`),
  /** "Hazır Şablon Ekle": the official faculty form as a new versioned template. */
  addPresetTemplate: (key: 'teknoloji-fakultesi', isDefault: boolean) => unwrap<{ template: OpticalTemplate }>(api.post(`/admin/optical-templates/presets/${key}`, { isDefault })),

  policies: () => unwrap<{ policies: InstitutionPolicy[] }>(api.get('/admin/assessment-policies')).then((d) => d.policies),
  savePolicy: (input: InstitutionPolicyInput) => unwrap<{ policy: InstitutionPolicy }>(api.post('/admin/assessment-policies', input)),

  // organisation (reads are under /org, writes under /admin)
  faculties: () => unwrap<{ faculties: Faculty[] }>(api.get('/org/faculties')).then((d) => d.faculties),
  departments: (all = false) =>
    unwrap<{ departments: Department[] }>(api.get('/org/departments', { params: all ? { all: 'true' } : {} })).then((d) => d.departments),
  terms: () => unwrap<{ terms: AcademicTerm[]; academicYears: { code: string }[] }>(api.get('/org/terms')),
  saveFaculty: (input: { code: string; name: string; isActive?: boolean }, id?: string) =>
    unwrap(id ? api.put(`/admin/faculties/${id}`, input) : api.post('/admin/faculties', input)),
  saveDepartment: (input: { faculty: string; code: string; name: string; isActive?: boolean }, id?: string) =>
    unwrap(id ? api.put(`/admin/departments/${id}`, input) : api.post('/admin/departments', input)),
  assignHead: (departmentId: string, userId: string, note?: string) => unwrap(api.post(`/admin/departments/${departmentId}/head`, { userId, note })),
  endHead: (departmentId: string, note?: string) => unwrap(api.post(`/admin/departments/${departmentId}/head/end`, { note })),
  createTerm: (academicYear: string, season: TermSeason) => unwrap(api.post('/admin/terms', { academicYear, season })),
  setTermStatus: (id: string, status: TermStatus, note?: string) =>
    unwrap<{ term: AcademicTerm; snapshot?: { offerings: number; finalized: number } }>(api.post(`/admin/terms/${id}/status`, { status, note })),
  legacyCourses: () => unwrap<{ courses: Course[] }>(api.get('/admin/legacy-courses')).then((d) => d.courses),
  mapLegacyCourse: (id: string, termId: string, departmentId: string) => unwrap(api.post(`/admin/legacy-courses/${id}/map`, { termId, departmentId })),
};

export interface TemplateDrawing {
  svg: string;
  errors: string[];
  warnings: string[];
}

export interface TemplatePreview {
  ok: boolean;
  message?: string;
  encoding?: string;
  configuredEncoding?: string;
  encodingNote?: string;
  lineCount: number;
  maxLineLength: number;
  recordCount?: number;
  maxAnswerCount?: number;
  answerKeyCandidates?: { lineNumber: number; studentNumber: string; bookletType: string; answers: string[] }[];
  sample?: { lineNumber: number; studentNumber: string; studentName: string; bookletType: string; examTypeCode: string; answers: string[] }[];
  warnings?: string[];
}

export const useAdminOverview = () => useQuery({ queryKey: adminKeys.overview, queryFn: adminService.overview });

export const useUsers = (filters: UserFilters) =>
  useQuery({ queryKey: adminKeys.users(filters), queryFn: () => adminService.users(filters), placeholderData: (p) => p });

export const useResetRequests = (status?: ResetRequestStatus) =>
  useQuery({ queryKey: adminKeys.resetRequests(status), queryFn: () => adminService.resetRequests(status) });

export const useAdminCourses = (termId?: string, search?: string) =>
  useQuery({ queryKey: adminKeys.courses(termId, search), queryFn: () => adminService.courses(termId, search), placeholderData: (p) => p });

export const useSystemSettings = () => useQuery({ queryKey: adminKeys.settings, queryFn: adminService.settings });
export const useOpticalTemplates = () => useQuery({ queryKey: adminKeys.templates, queryFn: adminService.templates });
export const usePolicies = () => useQuery({ queryKey: adminKeys.policies, queryFn: adminService.policies });
export const useLegacyCourses = () => useQuery({ queryKey: adminKeys.legacy, queryFn: adminService.legacyCourses });
export const useFaculties = () => useQuery({ queryKey: adminKeys.faculties, queryFn: adminService.faculties });
export const useDepartments = (all = false) => useQuery({ queryKey: adminKeys.departments(all), queryFn: () => adminService.departments(all) });
export const useTerms = () => useQuery({ queryKey: adminKeys.terms, queryFn: adminService.terms });

/** Mutation that refreshes every admin query (and course lists) on success. */
export function useAdminMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminKeys.all });
      queryClient.invalidateQueries({ queryKey: ['courses'] });
      queryClient.invalidateQueries({ queryKey: ['department'] });
    },
  });
}
