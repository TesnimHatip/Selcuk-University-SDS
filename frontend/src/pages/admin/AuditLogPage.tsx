import { History } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { formatDateTime } from '../../lib/format';
import { useAuditLogs, useDepartments } from '../../services/adminService';
import { UndoButton } from '../../components/UndoButton';
import { adminCrumbs } from './AdminLayout';

/** Action codes written by the backend (services/auditService.ts) with their Turkish names. */
const ACTIONS: Record<string, string> = {
  USER_CREATED: 'Kullanıcı oluşturuldu',
  USER_UPDATED: 'Kullanıcı güncellendi',
  USER_ROLE_CHANGED: 'Rol değişikliği',
  USER_STATUS_CHANGED: 'Hesap durumu',
  USER_PASSWORD_RESET: 'Geçici şifre',
  FACULTY_SAVED: 'Fakülte',
  DEPARTMENT_SAVED: 'Bölüm',
  DEPARTMENT_HEAD_ASSIGNED: 'Bölüm başkanı ataması',
  DEPARTMENT_HEAD_ENDED: 'Bölüm başkanlığı sonlandı',
  TERM_CREATED: 'Dönem oluşturuldu',
  TERM_STATUS_CHANGED: 'Dönem durumu',
  LEGACY_COURSE_MAPPED: 'Eski kayıt eşleştirme',
  BOLOGNA_IMPORT_CREATED: 'Bologna içe aktarma',
  BOLOGNA_IMPORT_APPLIED: 'Bologna onayı',
  BOLOGNA_IMPORT_REJECTED: 'Bologna reddi',
  OFFERING_STATUS_CHANGED: 'Ders açma/kapatma',
  INSTRUCTORS_ASSIGNED: 'Öğretim elemanı ataması',
  ASSISTANT_ASSIGNED: 'Yardımcı ataması',
  ASSISTANT_REVOKED: 'Yardımcı yetkisi kaldırıldı',
  OPTICAL_TEMPLATE_SAVED: 'Optik şablon',
  ANSWER_KEY_SAVED: 'Cevap anahtarı',
  CANONICAL_MAP_SAVED: 'Kitapçık soru eşlemesi',
  GRADE_CHANGED: 'Not değişikliği',
  BONUS_ADDED: 'Bonus puan',
  POLICY_SAVED: 'Değerlendirme kuralı',
  TERM_EVALUATION_FINALIZED: 'Dönem sonu kesinleştirme',
  EXAM_DELETED: 'Sınav silindi',
  SETTINGS_SAVED: 'Sistem ayarları',
  UNDO: 'Geri alma',
};

export function AuditLogPage() {
  const [action, setAction] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [page, setPage] = useState(1);
  const departments = useDepartments();
  const { data, isLoading, error, refetch } = useAuditLogs({ action: action || undefined, departmentId: departmentId || undefined, page });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="İşlem Kayıtları"
        description="Sistemdeki değişikliklerin denetim kaydı."
        breadcrumbs={adminCrumbs('İşlem Kayıtları')}
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <SelectField aria-label="İşlem türü" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} containerClassName="w-64">
            <option value="">Tüm işlemler</option>
            {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <SelectField aria-label="Bölüm" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }} containerClassName="w-64">
            <option value="">Tüm bölümler</option>
            {departments.data?.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
          </SelectField>
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.logs.length === 0 && <EmptyState icon={<History className="size-6" />} title="Kayıt bulunamadı" />}
        {data && data.logs.length > 0 && (
          <>
            <Table>
              <THead><TR><TH>Tarih</TH><TH>Kullanıcı</TH><TH>İşlem</TH><TH>Açıklama</TH><TH>Gerekçe</TH><TH /></TR></THead>
              <TBody>
                {data.logs.map((l) => (
                  <TR key={l._id}>
                    <TD className="text-xs whitespace-nowrap">{formatDateTime(l.createdAt)}</TD>
                    <TD className="whitespace-nowrap">{l.actorName}</TD>
                    <TD className="text-xs">{ACTIONS[l.action] ?? l.action}</TD>
                    <TD className="text-sm">{l.summary}</TD>
                    <TD className="text-xs text-muted">{l.reason ?? '—'}</TD>
                    <TD className="text-right">
                      {l.undoneAt ? (
                        <span className="text-xs text-muted">Geri alındı</span>
                      ) : l.undo?.kind === 'OFFERING_STATUS' ? (
                        <UndoButton auditId={l._id} summary={l.summary} />
                      ) : null}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm text-muted">
              <span>Toplam {data.total} kayıt · Sayfa {data.page} / {pages}</span>
              <div className="space-x-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</Button>
                <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sonraki</Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </>
  );
}
