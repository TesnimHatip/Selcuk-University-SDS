import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { api, getErrorMessage, unwrap } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import { adminCrumbs } from './AdminLayout';

interface ErrorLogEntry {
  _id: string;
  level: 'HATA' | 'GUVENLIK';
  statusCode: number;
  code?: string;
  message: string;
  method: string;
  path: string;
  user?: { name: string; surname: string; email: string } | null;
  resolved: boolean;
  resolvedBy?: { name: string; surname: string };
  resolvedAt?: string;
  createdAt: string;
}

/** E1 — "Hata Kayıtları": server errors and refused access attempts (Dekanlık). */
export function ErrorLogsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [level, setLevel] = useState('');
  const [resolved, setResolved] = useState('false');
  const [page, setPage] = useState(1);
  const params = { ...(level && { level }), ...(resolved && { resolved }), page: String(page) };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin', 'error-logs', params],
    queryFn: () => unwrap<{ logs: ErrorLogEntry[]; total: number; page: number; pageSize: number; openErrors: number }>(api.get('/admin/error-logs', { params })),
    placeholderData: (p) => p,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const resolve = async (id: string) => {
    try {
      await unwrap(api.post(`/admin/error-logs/${id}/resolve`, {}));
      toast.success('Kayıt çözüldü olarak işaretlendi.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'error-logs'] });
    } catch (e) {
      toast.error('İşlem yapılamadı.', getErrorMessage(e));
    }
  };

  return (
    <>
      <PageHeader
        title="Hata Kayıtları"
        description="Sunucu hataları ve reddedilen erişim denemeleri (365 gün saklanır)."
        breadcrumbs={adminCrumbs('Hata Kayıtları')}
        actions={data && <Badge tone={data.openErrors ? 'danger' : 'success'}>{data.openErrors} çözülmemiş sunucu hatası</Badge>}
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <SelectField aria-label="Tür" value={level} onChange={(e) => { setLevel(e.target.value); setPage(1); }} containerClassName="w-56">
            <option value="">Tüm kayıtlar</option>
            <option value="HATA">Sunucu hataları</option>
            <option value="GUVENLIK">Erişim/güvenlik olayları</option>
          </SelectField>
          <SelectField aria-label="Durum" value={resolved} onChange={(e) => { setResolved(e.target.value); setPage(1); }} containerClassName="w-48">
            <option value="false">Çözülmemiş</option>
            <option value="true">Çözülmüş</option>
            <option value="">Tümü</option>
          </SelectField>
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.logs.length === 0 && <EmptyState icon={<ShieldAlert className="size-6" />} title="Kayıt yok" />}
        {data && data.logs.length > 0 && (
          <>
            <Table>
              <THead><TR><TH>Tarih</TH><TH>Tür</TH><TH>Kod</TH><TH>İstek</TH><TH>Mesaj</TH><TH>Kullanıcı</TH><TH /></TR></THead>
              <TBody>
                {data.logs.map((l) => (
                  <TR key={l._id}>
                    <TD className="text-xs whitespace-nowrap">{formatDateTime(l.createdAt)}</TD>
                    <TD><Badge tone={l.level === 'HATA' ? 'danger' : 'gold'}>{l.level === 'HATA' ? 'Sunucu hatası' : 'Güvenlik'}</Badge></TD>
                    <TD className="text-xs">{l.statusCode}{l.code ? ` · ${l.code}` : ''}</TD>
                    <TD className="font-mono text-xs">{l.method} {l.path}</TD>
                    <TD className="text-sm">{l.message}</TD>
                    <TD className="text-xs">{l.user ? fullName(l.user) : '—'}</TD>
                    <TD className="text-right">
                      {l.resolved ? (
                        <span className="text-xs text-muted">Çözüldü{l.resolvedBy ? ` · ${fullName(l.resolvedBy)}` : ''}</span>
                      ) : (
                        <Button size="sm" variant="ghost" icon={<CheckCircle2 className="size-4" />} onClick={() => resolve(l._id)}>Çözüldü</Button>
                      )}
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
