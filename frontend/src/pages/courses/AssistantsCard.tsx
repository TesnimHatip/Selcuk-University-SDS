import { UserMinus, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField } from '../../components/ui/FormControls';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ROLE_LABELS, fullName } from '../../lib/roles';
import { courseService, useCourseAssignments, useCourseMutation, useEligibleAssistants } from '../../services/courseService';
import type { CourseAssignment } from '../../types';

/** People on the course; the responsible instructor assigns and revokes assistants ("Yardımcı Öğretim Elemanı Ata"). */
export function AssistantsCard({ courseId, canManage }: { courseId: string; canManage: boolean }) {
  const toast = useToast();
  const { data } = useCourseAssignments(courseId);
  const [assignOpen, setAssignOpen] = useState(false);
  const [userId, setUserId] = useState('');
  const [revoking, setRevoking] = useState<CourseAssignment | null>(null);
  const [reason, setReason] = useState('');
  const eligible = useEligibleAssistants(courseId, assignOpen);
  const assign = useCourseMutation(() => courseService.assignAssistant(courseId, userId));
  const revoke = useCourseMutation(() => courseService.revokeAssistant(courseId, revoking!.instructor._id, reason.trim() || undefined));

  const active = data?.filter((a) => a.status === 'AKTIF') ?? [];
  const revoked = data?.filter((a) => a.status === 'KALDIRILDI' && a.assignmentRole === 'YARDIMCI') ?? [];

  return (
    <Card>
      <CardHeader
        title="Ders Ekibi"
        actions={canManage ? <Button size="sm" variant="secondary" icon={<UserPlus className="size-4" />} onClick={() => { setUserId(''); setAssignOpen(true); }}>Yardımcı Öğretim Elemanı Ata</Button> : undefined}
      />
      <CardBody className="space-y-2">
        {active.map((a) => (
          <div key={a._id} className="flex items-center gap-2 text-sm">
            <span className="flex-1 text-ink">{fullName(a.instructor)}</span>
            <Badge tone={a.assignmentRole === 'SORUMLU' ? 'gold' : 'neutral'}>{a.assignmentRole === 'SORUMLU' ? 'Sorumlu' : 'Yardımcı'}</Badge>
            {canManage && a.assignmentRole === 'YARDIMCI' && (
              <Button size="sm" variant="ghost" icon={<UserMinus className="size-4" />} onClick={() => { setRevoking(a); setReason(''); }}>Yardımcı Yetkisini Kaldır</Button>
            )}
          </div>
        ))}
        {revoked.length > 0 && (
          <p className="pt-2 text-xs text-muted">
            Yetkisi kaldırılanlar: {revoked.map((a) => `${fullName(a.instructor)} (${formatDateTime(a.revokedAt)})`).join(', ')}
          </p>
        )}
      </CardBody>

      <Dialog
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="Yardımcı Öğretim Elemanı Ata"
        description="Yardımcı; sınav, puanlama, eşleştirme ve rapor işlemlerini yapabilir, başka yardımcı atayamaz."
        busy={assign.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)}>Vazgeç</Button>
            <Button
              disabled={!userId}
              loading={assign.isPending}
              onClick={async () => {
                try {
                  await assign.mutateAsync(undefined);
                  toast.success('Yardımcı öğretim elemanı atandı.');
                  setAssignOpen(false);
                } catch (err) {
                  toast.error('Atama yapılamadı.', getErrorMessage(err));
                }
              }}
            >
              Ata
            </Button>
          </>
        }
      >
        <SelectField label="Kişi" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">{eligible.isLoading ? 'Yükleniyor...' : 'Seçiniz'}</option>
          {eligible.data?.map((u) => <option key={u._id} value={u._id}>{fullName(u)} — {ROLE_LABELS[u.role]}</option>)}
        </SelectField>
      </Dialog>

      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Yardımcı Yetkisini Kaldır"
        description={revoking ? `${fullName(revoking.instructor)} bu derse artık erişemeyecek. İşlem kaydı saklanır.` : undefined}
        busy={revoke.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRevoking(null)}>Vazgeç</Button>
            <Button
              variant="danger"
              loading={revoke.isPending}
              onClick={async () => {
                try {
                  await revoke.mutateAsync(undefined);
                  toast.success('Yardımcı yetkisi kaldırıldı.');
                  setRevoking(null);
                } catch (err) {
                  toast.error('Yetki kaldırılamadı.', getErrorMessage(err));
                }
              }}
            >
              Yetkiyi Kaldır
            </Button>
          </>
        }
      >
        <TextAreaField label="Gerekçe (isteğe bağlı)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
      </Dialog>
    </Card>
  );
}
