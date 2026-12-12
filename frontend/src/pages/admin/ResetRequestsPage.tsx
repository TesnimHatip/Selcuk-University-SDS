import { Check, KeyRound, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { TextAreaField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { cn } from '../../lib/cn';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import { adminService, useAdminMutation, useResetRequests } from '../../services/adminService';
import type { PasswordResetRequest, ResetRequestStatus } from '../../types';
import { adminCrumbs } from './AdminLayout';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';

const TABS: { value: ResetRequestStatus; label: string }[] = [
  { value: 'BEKLEYEN', label: 'Bekleyen' },
  { value: 'ONAYLANAN', label: 'Onaylanan' },
  { value: 'REDDEDILEN', label: 'Reddedilen' },
];

const STATUS_BADGE: Record<ResetRequestStatus, { tone: 'gold' | 'success' | 'danger'; label: string }> = {
  BEKLEYEN: { tone: 'gold', label: 'Bekliyor' },
  ONAYLANAN: { tone: 'success', label: 'Onaylandı' },
  REDDEDILEN: { tone: 'danger', label: 'Reddedildi' },
};

const requestOwner = (r: PasswordResetRequest) => (r.user ? fullName(r.user) : 'Silinmiş kullanıcı');

export function ResetRequestsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<ResetRequestStatus>('BEKLEYEN');
  const { data, isLoading, error, refetch } = useResetRequests(tab);

  const [approveTarget, setApproveTarget] = useState<PasswordResetRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PasswordResetRequest | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [tempPassword, setTempPassword] = useState<{ label: string; password: string } | null>(null);

  const approveMutation = useAdminMutation((r: PasswordResetRequest) => adminService.approveResetRequest(r._id));
  const rejectMutation = useAdminMutation((vars: { id: string; note?: string }) =>
    adminService.rejectResetRequest(vars.id, vars.note),
  );

  const approve = async () => {
    if (!approveTarget) return;
    try {
      const result = await approveMutation.mutateAsync(approveTarget);
      setTempPassword({ label: `${requestOwner(approveTarget)} · ${approveTarget.email}`, password: result.temporaryPassword });
      toast.success('Talep onaylandı.');
    } catch (e) {
      toast.error('Talep onaylanamadı.', getErrorMessage(e));
    } finally {
      setApproveTarget(null);
    }
  };

  const reject = async () => {
    if (!rejectTarget) return;
    try {
      await rejectMutation.mutateAsync({ id: rejectTarget._id, note: rejectNote.trim() || undefined });
      toast.success('Talep reddedildi.');
      setRejectTarget(null);
    } catch (e) {
      toast.error('Talep reddedilemedi.', getErrorMessage(e));
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={adminCrumbs('Şifre Talepleri')}
        title="Şifre Sıfırlama Talepleri"
        description="Öğretim üyelerinin “Şifremi Unuttum” talepleri. Onaylanan taleplerde kullanıcıya geçici şifre oluşturulur."
      />

      <Card>
        <div role="tablist" aria-label="Talep durumu" className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3">
          {TABS.map(({ value, label }) => (
            <button
              key={value}
              role="tab"
              type="button"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn(
                '-mb-px border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                tab === value ? 'border-gold-500 text-ink' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && (
          <EmptyState
            icon={<KeyRound className="size-6" />}
            title={tab === 'BEKLEYEN' ? 'Bekleyen talep yok' : 'Bu durumda talep yok'}
            description={tab === 'BEKLEYEN' ? 'Yeni şifre sıfırlama talepleri burada listelenecek.' : undefined}
          />
        )}
        {data && data.length > 0 && (
          <Table>
            <THead>
              <tr>
                <TH>Kullanıcı</TH>
                <TH>Talep Tarihi</TH>
                <TH>Durum</TH>
                {tab !== 'BEKLEYEN' && <TH>İşlem Yapan</TH>}
                {tab === 'BEKLEYEN' && <TH className="text-right">İşlemler</TH>}
              </tr>
            </THead>
            <TBody>
              {data.map((r) => (
                <TR key={r._id}>
                  <TD>
                    <div className="font-medium text-ink">{requestOwner(r)}</div>
                    <div className="text-xs text-muted">{r.email}</div>
                  </TD>
                  <TD className="text-xs whitespace-nowrap">{formatDateTime(r.createdAt)}</TD>
                  <TD>
                    <Badge tone={STATUS_BADGE[r.status].tone}>{STATUS_BADGE[r.status].label}</Badge>
                    {r.note && <div className="mt-1 max-w-xs text-xs text-muted">{r.note}</div>}
                  </TD>
                  {tab !== 'BEKLEYEN' && (
                    <TD className="text-xs">
                      <div>{r.handledBy ? fullName(r.handledBy) : '—'}</div>
                      <div className="text-muted">{formatDateTime(r.handledAt)}</div>
                    </TD>
                  )}
                  {tab === 'BEKLEYEN' && (
                    <TD>
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<X className="size-4 text-danger" />}
                          onClick={() => {
                            setRejectNote('');
                            setRejectTarget(r);
                          }}
                        >
                          Reddet
                        </Button>
                        <Button size="sm" variant="dark" icon={<Check className="size-4" />} onClick={() => setApproveTarget(r)}>
                          Onayla
                        </Button>
                      </div>
                    </TD>
                  )}
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <ConfirmDialog
        open={!!approveTarget}
        onClose={() => setApproveTarget(null)}
        title="Talebi onayla"
        description={`${approveTarget ? requestOwner(approveTarget) : ''} için geçici bir şifre oluşturulacak. Kullanıcı ilk girişte şifresini değiştirmek zorunda kalacak.`}
        confirmLabel="Onayla ve Şifre Oluştur"
        loading={approveMutation.isPending}
        onConfirm={approve}
      />

      <Dialog
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        busy={rejectMutation.isPending}
        size="sm"
        title="Talebi reddet"
        description={rejectTarget ? requestOwner(rejectTarget) : undefined}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectTarget(null)} disabled={rejectMutation.isPending}>
              Vazgeç
            </Button>
            <Button variant="danger" onClick={reject} loading={rejectMutation.isPending}>
              Reddet
            </Button>
          </>
        }
      >
        <TextAreaField
          label="Açıklama (isteğe bağlı)"
          maxLength={300}
          value={rejectNote}
          onChange={(e) => setRejectNote(e.target.value)}
          placeholder="Örneğin: Talep kullanıcı tarafından doğrulanamadı."
        />
      </Dialog>

      <TemporaryPasswordDialog
        open={!!tempPassword}
        onClose={() => setTempPassword(null)}
        userLabel={tempPassword?.label ?? ''}
        password={tempPassword?.password ?? ''}
      />
    </>
  );
}
