import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, TextAreaField } from '../../components/ui/FormControls';
import { Notice } from '../../components/ui/Notice';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { p4 } from '../../services/phase4Service';
import type { PaperCounts, ReportSubmission, ReportType, SubmissionStatus } from '../../types/phase4';
import { ReportButtons, ReportPreview } from '../phase4/common';

export const SUBMISSION_TONE: Record<SubmissionStatus, 'neutral' | 'success' | 'danger'> = { TASLAK: 'neutral', GONDERILDI: 'success', REVIZYON_ISTENDI: 'danger' };
export const submissionKeys = { course: (id: string) => ['reports', 'submissions', 'course', id] as const };
export const useCourseSubmissions = (courseId: string) => useQuery({ queryKey: submissionKeys.course(courseId), queryFn: () => p4.submissions({ courseId }), enabled: !!courseId });

export function PaperCountFields({ value, onChange, disabled }: { value: PaperCounts; onChange: (v: PaperCounts) => void; disabled?: boolean }) {
  const rules = { label: 'Kâğıt sayısı', required: true, integer: true, min: 0, max: 20 };
  return (
    <div className="grid grid-cols-3 gap-3">
      <NumberField label="En yüksek" disabled={disabled} rules={rules} value={value.high} onValueChange={(v) => onChange({ ...value, high: v ?? Number.NaN })} />
      <NumberField label="Orta" disabled={disabled} rules={rules} value={value.middle} onValueChange={(v) => onChange({ ...value, middle: v ?? Number.NaN })} />
      <NumberField label="En düşük" disabled={disabled} rules={rules} value={value.low} onValueChange={(v) => onChange({ ...value, low: v ?? Number.NaN })} />
    </div>
  );
}
export const validCounts = (c: PaperCounts) => [c.high, c.middle, c.low].every((n) => Number.isInteger(n) && n >= 0 && n <= 20);

/**
 * Prepares one report and sends it: options, preview, then "Bölüm Başkanlığına Gönder". Until it is
 * sent nobody outside the course team can open it.
 */
export function SubmitReportCard({ type, examId, courseId, title, canSend, blocked }: { type: ReportType; examId?: string; courseId: string; title: string; canSend: boolean; blocked?: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const submissions = useCourseSubmissions(courseId);
  const current: ReportSubmission | undefined = submissions.data?.find((s) => s.type === type && (examId ? s.exam === examId : !s.exam));
  const [papers, setPapers] = useState<PaperCounts>({ high: 1, middle: 1, low: 1 });
  const [identities, setIdentities] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null);
  const [preview, setPreview] = useState(false);
  const [confirm, setConfirm] = useState(false);

  useEffect(() => {
    if (!current?.draft) return;
    setPapers(current.draft.papers);
    setIdentities(current.draft.includeIdentities);
    setNote(current.status === 'TASLAK' ? current.draft.note ?? '' : '');
  }, [current?._id, current?.currentVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const withPapers = type === 'SINAV_DEGERLENDIRME';
  const scope = { ...(examId ? { examId } : { courseId }), anonymize: !identities, ...(withPapers && papers) };
  const model = useQuery({ queryKey: ['reports', 'preview', type, scope], queryFn: () => p4.reportModel(type, scope), enabled: preview && validCounts(papers), staleTime: 0 });
  const body = { type, ...(examId ? { examId } : { courseId }), papers, includeIdentities: identities, note: note.trim() || undefined };
  const noteRequired = current?.status === 'GONDERILDI';

  const run = async (kind: 'draft' | 'send') => {
    setBusy(kind);
    try {
      if (kind === 'draft') {
        await p4.saveSubmissionDraft(body);
        toast.success('Taslak kaydedildi.');
      } else {
        const s = await p4.sendSubmission(body);
        toast.success('Rapor Bölüm Başkanlığına gönderildi.', `Sürüm ${s.currentVersion}`);
        setConfirm(false);
        setNote('');
      }
      await queryClient.invalidateQueries({ queryKey: submissionKeys.course(courseId) });
    } catch (e) {
      toast.error(kind === 'draft' ? 'Taslak kaydedilemedi.' : 'Rapor gönderilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title={title}
        description={current?.currentVersion ? `Son gönderim: ${formatDateTime(current.versions[0]?.submittedAt)}, sürüm ${current.currentVersion}` : 'Henüz gönderilmedi'}
        actions={<Badge tone={current ? SUBMISSION_TONE[current.status] : 'neutral'}>{current?.statusLabel ?? 'Taslak'}</Badge>}
      />
      <CardBody className="space-y-5">
        {current?.revision && (
          <Notice tone="danger" title={`${current.revision.byName} revizyon istedi`}>{current.revision.reason}</Notice>
        )}
        {blocked && <Notice tone="warning">{blocked}</Notice>}
        {withPapers && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-ink">Rapora eklenecek sınav kâğıdı sayısı</legend>
            <PaperCountFields value={papers} onChange={setPapers} />
          </fieldset>
        )}
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={identities} onChange={(e) => setIdentities(e.target.checked)} />
          <span className="text-ink">Öğrenci adı ve numarası raporda görünsün<span className="block text-muted">İşaretlenmezse öğrenciler “Öğrenci 1, 2…” olarak yazılır.</span></span>
        </label>
        <TextAreaField label={noteRequired ? 'Güncelleme açıklaması (zorunlu)' : 'Bölüm Başkanlığına not (isteğe bağlı)'} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="min-h-16" />
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
          <Button variant="secondary" icon={<Eye className="size-4" />} disabled={!validCounts(papers)} onClick={() => setPreview(true)}>Önizle</Button>
          {canSend && <Button variant="ghost" icon={<Save className="size-4" />} loading={busy === 'draft'} disabled={!validCounts(papers) || !!busy} onClick={() => run('draft')}>Taslağı Kaydet</Button>}
          {canSend ? (
            <Button className="ml-auto" icon={<Send className="size-4" />} disabled={!!blocked || !validCounts(papers) || !!busy || (noteRequired && !note.trim())} onClick={() => setConfirm(true)}>Bölüm Başkanlığına Gönder</Button>
          ) : (
            <span className="ml-auto text-sm text-muted">Raporu dersin sorumlu öğretim elemanı gönderir.</span>
          )}
        </div>
      </CardBody>

      <Dialog open={preview} onClose={() => setPreview(false)} size="xl" title={title} description="Dosyalar bu önizlemeyle aynı değerleri içerir." footer={<><Button variant="secondary" onClick={() => setPreview(false)}>Kapat</Button><ReportButtons type={type} scope={scope} compact /></>}>
        {model.isLoading && <LoadingState label="Rapor hazırlanıyor..." />}
        {model.error && <ErrorState error={model.error} />}
        {model.data && <ReportPreview model={model.data} />}
      </Dialog>
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        busy={busy === 'send'}
        size="sm"
        title="Raporu gönder"
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)} disabled={busy === 'send'}>Vazgeç</Button><Button loading={busy === 'send'} onClick={() => run('send')}>Gönder</Button></>}
      >
        <p className="text-sm text-ink-700">Raporun bugünkü değerleri sürüm {(current?.currentVersion ?? 0) + 1} olarak Bölüm Başkanlığına iletilir. Sonradan yapılan not değişiklikleri bu sürümü değiştirmez.</p>
        <p className="mt-3 text-sm font-medium text-ink">{identities ? 'Öğrenci adları ve numaraları raporda yer alacak.' : 'Öğrenci kimlikleri gizli olacak.'}</p>
      </Dialog>
    </Card>
  );
}
