import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../lib/api';
import { downloadFrom } from './phase4Service';

export interface AuditRow {
  _id: string;
  actor: string | null;
  actorName: string;
  actorRoleLabel: string | null;
  action: string;
  actionLabel: string;
  courseCode: string | null;
  summary: string;
  reason?: string;
  before?: unknown;
  after?: unknown;
  result: 'BASARILI' | 'BASARISIZ';
  detailHidden: boolean;
  undo?: { kind: string } | null;
  undoneAt?: string;
  createdAt: string;
}
export interface AuditFilters {
  view?: 'yonetim' | 'ders';
  category?: string;
  action?: string;
  departmentId?: string;
  q?: string;
  result?: '' | 'BASARILI' | 'BASARISIZ';
  from?: string;
  to?: string;
  page?: number;
}
export interface AuditOptions {
  actions: Record<string, string>;
  categories: { id: string; label: string; actions: string[] }[];
}

const clean = (f: AuditFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, String(v)]));

/** Audit trail within the signed-in person's scope (the backend decides the scope). */
export const auditApi = {
  logs: (f: AuditFilters) => unwrap<{ view: 'FAKULTE' | 'BOLUM' | 'DERS' | 'KENDI' | 'TEKNIK'; logs: AuditRow[]; total: number; page: number; pageSize: number }>(api.get('/audit/logs', { params: clean(f) })),
  options: () => unwrap<AuditOptions>(api.get('/audit/options')),
  export: (f: AuditFilters, format: 'csv' | 'xlsx') => downloadFrom('/audit/export', { ...clean({ ...f, page: undefined }), format }, `islem-kayitlari.${format}`),
};
export const useAuditLogs = (f: AuditFilters) => useQuery({ queryKey: ['audit', 'logs', f], queryFn: () => auditApi.logs(f), placeholderData: (p) => p, staleTime: 5_000 });
export const useAuditOptions = () => useQuery({ queryKey: ['audit', 'options'], queryFn: auditApi.options, staleTime: Infinity });
