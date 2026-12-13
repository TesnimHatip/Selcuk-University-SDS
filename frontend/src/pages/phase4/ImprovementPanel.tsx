import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage, getFieldErrors } from '../../lib/api';
import { parseDecimal } from '../../lib/number';
import { formatDateTime } from '../../lib/format';
import { useTerms } from '../../services/adminService';
import { p4 } from '../../services/phase4Service';
import type { ActionStatus, ImprovementAction } from '../../types/phase4';
import { fmtCell } from './common';

const STATUS: Record<ActionStatus, { label: string; tone: 'neutral' | 'gold' | 'success' | 'danger' }> = {
  PLANLANDI: { label: 'Planlandı', tone: 'neutral' },
  UYGULANIYOR: { label: 'Uygulanıyor', tone: 'gold' },
  TAMAMLANDI: { label: 'Tamamlandı', tone: 'success' },
  IPTAL: { label: 'İptal', tone: 'danger' },
};
const termText = (t: { academicYear: string; season: 'GUZ' | 'BAHAR' } | null) => (t ? `${t.academicYear} ${t.season === 'GUZ' ? 'Güz' : 'Bahar'}` : '—');
const empty = { outcomeCode: '', issue: '', evidenceText: '', metric: '', value: '', plannedAction: '', responsible: '', targetTermId: '' };

/** Improvement actions of one course; they become part of the course's reports. */
export function ImprovementPanel({ courseId, canEdit }: { courseId: string; canEdit: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const terms = useTerms();
  const list = useQuery({ queryKey: ['improvements', courseId], queryFn: () => p4.improvements({ courseId }) });
  const [form, setForm] = useState(empty);
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [follow, setFollow] = useState<{ item: ImprovementAction; result: string; note: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['improvements'] });

  const create = async () => {
    setBusy('create');
    setErrors({});
    try {
      await p4.createImprovement({
        courseId,
        outcomeCode: form.outcomeCode || undefined,
        issue: form.issue,
        evidence: { text: form.evidenceText, metric: form.metric || undefined, value: parseDecimal(form.value) },
        plannedAction: form.plannedAction,
        responsible: form.responsible,
        targetTermId: form.targetTermId || null,
      });
      toast.success('İyileştirme eylemi kaydedildi.');
      setOpen(false);
      setForm(empty);
      refresh();
    } catch (e) {
      setErrors(getFieldErrors(e));
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const [statusChange, setStatusChange] = useState<{ item: ImprovementAction; status: ActionStatus; note: string } | null>(null);
  const needsReason = (s: ActionStatus) => s === 'TAMAMLANDI' || s === 'IPTAL';
  const setStatus = async (item: ImprovementAction, status: ActionStatus, note?: string) => {
    // Completing or cancelling needs a written justification (also enforced by the server).
    if (needsReason(status) && !note) {
      setStatusChange({ item, status, note: '' });
      return;
    }
    setBusy(item._id);
    try {
      await p4.improvementStatus(item._id, status, note ?? (needsReason(item.status) ? 'Kayıt yeniden açıldı' : undefined));
      setStatusChange(null);
      refresh();
    } catch (e) {
      toast.error('Durum değiştirilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const saveFollow = async () => {
    if (!follow) return;
    setBusy('follow');
    try {
      await p4.improvementFollowUp(follow.item._id, follow.result, follow.note || undefined);
      toast.success('İzleme sonucu kaydedildi.');
      setFollow(null);
      refresh();
    } catch (e) {
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Başarısı düşük bir konu için ne yapılacağını yazın. Öneriler sınav ve MÜDEK raporuna eklenir.</p>
        {canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Öneri Ekle</Button>}
      </div>
      <div className="space-y-3">
        {list.isLoading && <LoadingState />}
        {!!list.error && <Card><ErrorState error={list.error} /></Card>}
        {list.data?.length === 0 && <Card><EmptyState title="Henüz öneri yok" description="Gerekli değilse boş bırakabilirsiniz; rapor önerisiz de gönderilir." /></Card>}
        {list.data?.map((i) => (
          <Card key={i._id}>
            <CardHeader
              title={<span className="flex flex-wrap items-center gap-2">{i.courseCode} {i.outcomeCode && <Badge tone="dark">{i.outcomeCode}</Badge>} <Badge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</Badge></span>}
              description={`${termText(i.sourceTerm)} döneminden, hedef ${termText(i.targetTerm)}. Sorumlu: ${i.responsible}`}
              actions={canEdit && (
                <div className="flex flex-wrap gap-1">
                  <select aria-label="Durum" className="h-8 rounded-md border border-line px-2 text-sm" value={i.status} disabled={busy === i._id} onChange={(e) => setStatus(i, e.target.value as ActionStatus)}>
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  <Button size="sm" variant="secondary" onClick={() => setFollow({ item: i, result: i.followUp?.result ?? '', note: '' })}>İzleme Sonucu</Button>
                </div>
              )}
            />
            <CardBody className="grid gap-2 text-sm md:grid-cols-2">
              <p><strong>Sorun:</strong> {i.issue}</p>
              <p><strong>Kanıt:</strong> {i.evidence.text}{i.evidence.metric ? ` (${i.evidence.metric}: ${fmtCell(i.evidence.value ?? null)})` : ''}</p>
              <p className="md:col-span-2"><strong>Planlanan eylem:</strong> {i.plannedAction}</p>
              {i.followUp && (
                <p className="md:col-span-2 rounded-md bg-page px-3 py-2">
                  <strong>İzleme:</strong> {i.followUp.result} · {i.followUp.comparable ? `önce ${fmtCell(i.followUp.previousValue ?? null)} → sonra ${fmtCell(i.followUp.currentValue ?? null)}` : 'sayısal karşılaştırma yapılamadı'}{i.followUp.note ? ` · ${i.followUp.note}` : ''} · {formatDateTime(i.followUp.evaluatedAt)}
                </p>
              )}
              <details className="md:col-span-2 text-xs text-muted">
                <summary className="cursor-pointer">Geçmiş</summary>
                {i.history.map((h, k) => <p key={k}>{formatDateTime(h.at)} · {STATUS[h.status].label} · {h.byName}{h.note ? ` · ${h.note}` : ''}</p>)}
              </details>
            </CardBody>
          </Card>
        ))}
      </div>

      <Dialog open={open} onClose={() => setOpen(false)} title="Yeni iyileştirme önerisi" size="lg" busy={busy === 'create'} footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Vazgeç</Button><Button loading={busy === 'create'} onClick={create}>Kaydet</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Öğrenme çıktısı kodu" placeholder="ÖÇ3" value={form.outcomeCode} onChange={(e) => setForm({ ...form, outcomeCode: e.target.value })} />
          <SelectField label="Hedef dönem" value={form.targetTermId} onChange={(e) => setForm({ ...form, targetTermId: e.target.value })}>
            <option value="">Belirtilmedi</option>
            {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termText(t)}</option>)}
          </SelectField>
          <TextAreaField className="sm:col-span-2" label="Tespit edilen sorun" value={form.issue} onChange={(e) => setForm({ ...form, issue: e.target.value })} error={errors.issue} />
          <TextAreaField className="sm:col-span-2" label="Destekleyen istatistiksel kanıt" value={form.evidenceText} onChange={(e) => setForm({ ...form, evidenceText: e.target.value })} error={errors['evidence.text']} />
          <TextField label="Ölçüt (isteğe bağlı)" placeholder="ÖÇ3 başarı %" value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value })} />
          <NumberField label="Değer" rules={{ label: 'Değer', min: -1000, max: 1000 }} value={form.value} onTextChange={(value) => setForm({ ...form, value })} />
          <TextAreaField className="sm:col-span-2" label="Planlanan iyileştirme" value={form.plannedAction} onChange={(e) => setForm({ ...form, plannedAction: e.target.value })} error={errors.plannedAction} />
          <TextField label="Sorumlu kişi" value={form.responsible} onChange={(e) => setForm({ ...form, responsible: e.target.value })} error={errors.responsible} />
        </div>
      </Dialog>
      <Dialog
        open={!!statusChange}
        onClose={() => setStatusChange(null)}
        title={statusChange?.status === 'IPTAL' ? 'İptal gerekçesi' : 'Tamamlama gerekçesi'}
        busy={!!statusChange && busy === statusChange.item._id}
        footer={
          <>
            <Button variant="secondary" onClick={() => setStatusChange(null)}>Vazgeç</Button>
            <Button
              loading={!!statusChange && busy === statusChange.item._id}
              disabled={!statusChange || statusChange.note.trim().length < 5}
              onClick={() => statusChange && setStatus(statusChange.item, statusChange.status, statusChange.note.trim())}
            >
              Kaydet
            </Button>
          </>
        }
      >
        {statusChange && (
          <TextAreaField
            label="Gerekçe"
            required
            value={statusChange.note}
            onChange={(e) => setStatusChange({ ...statusChange, note: e.target.value })}
            hint="En az 5 karakter. Geçmişte saklanır."
          />
        )}
      </Dialog>
      <Dialog open={!!follow} onClose={() => setFollow(null)} title="İzleme sonucu" description="Çıktı ve hedef dönem belirtilmişse sistem iki dönemin ölçümlerini karşılaştırılabildiği ölçüde ekler." busy={busy === 'follow'} footer={<><Button variant="secondary" onClick={() => setFollow(null)}>Vazgeç</Button><Button loading={busy === 'follow'} onClick={saveFollow} disabled={!follow || follow.result.trim().length < 3}>Kaydet</Button></>}>
        {follow && (
          <div className="grid gap-3">
            <TextAreaField label="Sonuç" value={follow.result} onChange={(e) => setFollow({ ...follow, result: e.target.value })} />
            <TextAreaField label="Not" value={follow.note} onChange={(e) => setFollow({ ...follow, note: e.target.value })} />
          </div>
        )}
      </Dialog>
    </>
  );
}
