import { ChevronDown, ChevronRight, Download, History, Search, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { UndoButton } from '../../components/UndoButton';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SelectField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { isDean } from '../../lib/roles';
import { useDepartments } from '../../services/adminService';
import { auditApi, useAuditLogs, useAuditOptions, type AuditFilters, type AuditRow } from '../../services/auditService';

const SCOPE_TEXT = {
  FAKULTE: 'Fakültenizdeki işlemler. Sınav içeriği, not ve öğrenci ayrıntısı ders ekibinde kalır.',
  BOLUM: 'Bölümünüzdeki işlemler. Sınav içeriği, not ve öğrenci ayrıntısı ders ekibinde kalır.',
  DERS: 'Sizin işlemleriniz ve sorumlu olduğunuz derslerde yapılan işlemler.',
  KENDI: 'Kendi işlemleriniz.',
  TEKNIK: 'Hesap, oturum ve sistem işlemleri.',
};

const FIELD_TR: Record<string, string> = {
  finalScore: 'Puan', manualScore: 'Elle puan', points: 'Puan', role: 'Rol', isActive: 'Aktif', status: 'Durum', offeringStatus: 'Ders durumu', questionCount: 'Soru sayısı', bookletCount: 'Kitapçık sayısı', maxScore: 'En yüksek puan', cancelledQuestions: 'İptal sorular',
  name: 'Ad', surname: 'Soyad', email: 'E-posta', personnelNumber: 'Personel no', department: 'Bölüm', code: 'Kod', version: 'Sürüm', passingScore: 'Geçme notu', instructors: 'Öğretim elemanları',
};
const show = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Evet' : 'Hayır';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};
/** Changed fields side by side instead of raw JSON. */
function Changes({ row }: { row: AuditRow }) {
  const before = (row.before && typeof row.before === 'object' && !Array.isArray(row.before) ? row.before : {}) as Record<string, unknown>;
  const after = (row.after && typeof row.after === 'object' && !Array.isArray(row.after) ? row.after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((k) => show(before[k]) !== show(after[k]));
  if (!keys.length) return null;
  return (
    <table className="mt-2 text-xs">
      <thead><tr className="text-left text-muted"><th className="pr-6 pb-1 font-medium">Alan</th><th className="pr-6 pb-1 font-medium">Önce</th><th className="pb-1 font-medium">Sonra</th></tr></thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k} className="align-top"><td className="py-0.5 pr-6 text-ink">{FIELD_TR[k] ?? k}</td><td className="max-w-xs py-0.5 pr-6 break-words">{show(before[k]).slice(0, 300)}</td><td className="max-w-xs py-0.5 break-words">{show(after[k]).slice(0, 300)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

const EMPTY: AuditFilters = { category: '', q: '', result: '', from: '', to: '', departmentId: '' };

/** "İşlem Kayıtları" for every role; the list, filters and export always stay inside the person's scope. */
export function AuditLogPage() {
  const { user } = useAuth();
  const toast = useToast();
  const teaching = useLocation().pathname.startsWith('/kayitlar');
  const options = useAuditOptions();
  const departments = useDepartments();
  const [f, setF] = useState<AuditFilters>(EMPTY);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const q = useDebouncedValue(f.q ?? '', 300);
  const filters: AuditFilters = { ...f, q, view: teaching ? 'ders' : 'yonetim' };
  const { data, isLoading, error, refetch } = useAuditLogs({ ...filters, page });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const set = (patch: Partial<AuditFilters>) => {
    setF({ ...f, ...patch });
    setPage(1);
  };
  const dirty = Object.values(f).some(Boolean);

  const download = async (format: 'csv' | 'xlsx') => {
    setBusy(format);
    try {
      await auditApi.export(filters, format);
    } catch (e) {
      toast.error('Kayıtlar indirilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="İşlem Kayıtları"
        description={data ? SCOPE_TEXT[data.view] : undefined}
        actions={
          <>
            <Button variant="secondary" icon={<Download className="size-4" />} loading={busy === 'xlsx'} disabled={!data?.total} onClick={() => download('xlsx')}>Excel</Button>
            <Button variant="secondary" icon={<Download className="size-4" />} loading={busy === 'csv'} disabled={!data?.total} onClick={() => download('csv')}>CSV</Button>
          </>
        }
      />
      <Card>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-2 xl:grid-cols-6">
          <TextField aria-label="Ara" placeholder="Kişi veya işlem ara" icon={<Search className="size-4" />} value={f.q} onChange={(e) => set({ q: e.target.value })} containerClassName="xl:col-span-2" />
          <SelectField aria-label="İşlem türü" value={f.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="">Tüm işlemler</option>
            {options.data?.categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </SelectField>
          <SelectField aria-label="Sonuç" value={f.result} onChange={(e) => set({ result: e.target.value as AuditFilters['result'] })}>
            <option value="">Tüm sonuçlar</option>
            <option value="BASARILI">Başarılı</option>
            <option value="BASARISIZ">Başarısız</option>
          </SelectField>
          <TextField icon={<span className="text-xs">İlk</span>} aria-label="Başlangıç tarihi" title="Başlangıç tarihi" type="date" value={f.from} max={f.to || undefined} onChange={(e) => set({ from: e.target.value })} />
          <TextField icon={<span className="text-xs">Son</span>} aria-label="Bitiş tarihi" title="Bitiş tarihi" type="date" value={f.to} min={f.from || undefined} onChange={(e) => set({ to: e.target.value })} />
          {isDean(user) && !teaching && (
            <SelectField aria-label="Bölüm" value={f.departmentId} onChange={(e) => set({ departmentId: e.target.value })} containerClassName="xl:col-span-2">
              <option value="">Tüm bölümler</option>
              {departments.data?.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </SelectField>
          )}
          {dirty && <Button variant="ghost" size="sm" icon={<X className="size-4" />} className="justify-self-start" onClick={() => { setF(EMPTY); setPage(1); }}>Filtreleri Temizle</Button>}
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.logs.length === 0 && <EmptyState icon={<History className="size-6" />} title="Kayıt bulunamadı" description={dirty ? 'Filtreleri değiştirip yeniden deneyin.' : undefined} />}
        {data && data.logs.length > 0 && (
          <>
            <Table>
              <THead><TR><TH>Zaman</TH><TH>Kişi</TH><TH>İşlem</TH><TH>Açıklama</TH><TH><span className="sr-only">Ayrıntı</span></TH></TR></THead>
              <TBody>
                {data.logs.map((l) => {
                  const expandable = !l.detailHidden && (!!l.reason || !!l.before || !!l.after);
                  const shown = open === l._id;
                  return (
                    <Fragment key={l._id}>
                      <TR>
                        <TD className="text-xs whitespace-nowrap">{formatDateTime(l.createdAt)}</TD>
                        <TD><span className="text-ink">{l.actorName}</span>{l.actorRoleLabel && <span className="block text-xs text-muted">{l.actorRoleLabel}</span>}</TD>
                        <TD className="text-sm">{l.actionLabel}{l.result === 'BASARISIZ' && <Badge tone="danger" className="ml-2">Başarısız</Badge>}</TD>
                        <TD className="max-w-xl text-sm">{l.summary}</TD>
                        <TD>
                          <div className="flex items-center justify-end gap-1">
                            {l.undoneAt ? <span className="text-xs text-muted">Geri alındı</span> : l.undo?.kind === 'OFFERING_STATUS' && <UndoButton auditId={l._id} summary={l.summary} />}
                            {expandable && (
                              <Button size="sm" variant="ghost" aria-expanded={shown} icon={shown ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />} onClick={() => setOpen(shown ? null : l._id)}>Ayrıntı</Button>
                            )}
                          </div>
                        </TD>
                      </TR>
                      {shown && (
                        <tr className="bg-page/60"><td colSpan={5} className="px-4 py-3 text-sm">{l.reason && <p><span className="text-muted">Gerekçe:</span> {l.reason}</p>}<Changes row={l} /></td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </TBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm text-muted">
              <span>{data.total} kayıt, sayfa {data.page} / {pages}</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Önceki</Button>
                <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sonraki</Button>
              </div>
            </div>
          </>
        )}
      </Card>
      {data && data.view !== 'TEKNIK' && <p className="mt-3 text-xs text-muted">Çıkış kaydı yalnızca “Çıkış Yap” kullanıldığında oluşur; tarayıcının kapatılması çıkış sayılmaz.</p>}
    </>
  );
}
