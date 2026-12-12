import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Inbox, MessageSquareWarning } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField } from '../../components/ui/FormControls';
import { Notice } from '../../components/ui/Notice';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { termName } from '../../lib/roles';
import { useTerms } from '../../services/adminService';
import { p4 } from '../../services/phase4Service';
import type { ReportScope } from '../../types/phase4';
import { fmtPct, ReportButtons, ReportPreview } from '../phase4/common';
import { SUBMISSION_TONE } from '../reports/SubmitReportCard';
import { useDepartmentContext } from './DepartmentLayout';

export const headSubmissionKey = (departmentId: string, f: object = {}) => ['reports', 'submissions', 'head', departmentId, f] as const;
export const useHeadSubmissions = (departmentId: string, f: { termId?: string; status?: string } = {}) =>
  useQuery({ queryKey: headSubmissionKey(departmentId, f), queryFn: () => p4.submissions({ departmentId, ...f }), enabled: !!departmentId });

/** "Gelen Raporlar": only what instructors sent; drafts and unsent courses do not appear. */
export function SubmittedReportsPage() {
  const { department } = useDepartmentContext();
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  const [status, setStatus] = useState('');
  const { data, isLoading, error, refetch } = useHeadSubmissions(department._id, { termId, status });
  const [summary, setSummary] = useState(false);
  const scope: ReportScope = { departmentId: department._id, termId: termId || undefined };
  const report = useQuery({ queryKey: ['reports', 'department', scope], queryFn: () => p4.reportModel('BOLUM', scope), enabled: summary, staleTime: 0 });

  return (
    <>
      <PageHeader title="Gelen Raporlar" description="Öğretim elemanlarının Bölüm Başkanlığına gönderdiği raporlar." actions={<Button variant="secondary" onClick={() => setSummary(true)}>Bölüm Özeti</Button>} />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <SelectField aria-label="Dönem" value={termId} onChange={(e) => setTermId(e.target.value)} containerClassName="w-52"><option value="">Tüm dönemler</option>{terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)}</option>)}</SelectField>
          <SelectField aria-label="Durum" value={status} onChange={(e) => setStatus(e.target.value)} containerClassName="w-52"><option value="">Tüm durumlar</option><option value="GONDERILDI">Gönderildi</option><option value="REVIZYON_ISTENDI">Revizyon istendi</option></SelectField>
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Inbox className="size-6" />} title="Henüz gönderilmiş rapor yok" description="Öğretim elemanı “Bölüm Başkanlığına Gönder” dediğinde rapor burada görünür." />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Ders</TH><TH>Rapor</TH><TH>Gönderen</TH><TH>Öğrenci</TH><TH>Geçme oranı</TH><TH>Durum</TH><TH><span className="sr-only">İşlem</span></TH></TR></THead>
            <TBody>
              {data.map((s) => {
                const v = s.versions[0];
                return (
                  <TR key={s._id}>
                    <TD><span className="font-semibold text-ink">{s.course.courseCode}</span><span className="block text-xs text-muted">{s.course.courseName}{s.term ? `, ${termName(s.term)}` : ''}</span></TD>
                    <TD>{s.title}{s.examLabel && <span className="block text-xs text-muted">{s.examLabel}</span>}</TD>
                    <TD>{v.submittedByName}<span className="block text-xs text-muted">{formatDateTime(v.submittedAt)}</span></TD>
                    <TD className="tabular-nums">{v.summary.students}</TD>
                    <TD className="tabular-nums">{fmtPct(v.summary.passingRate)}</TD>
                    <TD><Badge tone={SUBMISSION_TONE[s.status]}>{s.statusLabel}</Badge>{!v.viewedAt && <Badge tone="gold" className="ml-1">Yeni</Badge>}</TD>
                    <TD className="text-right"><ButtonLink size="sm" variant={v.viewedAt ? 'secondary' : 'primary'} to={`/bolum/raporlar/${s._id}`}>İncele</ButtonLink></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog open={summary} onClose={() => setSummary(false)} size="xl" title={`${department.name} özeti`} description="Yalnızca gönderilen raporlardaki değerlerden oluşur." footer={<><Button variant="secondary" onClick={() => setSummary(false)}>Kapat</Button><ReportButtons type="BOLUM" scope={scope} compact /></>}>
        {report.isLoading && <LoadingState />}
        {report.error && <ErrorState error={report.error} />}
        {report.data && <ReportPreview model={report.data} />}
      </Dialog>
    </>
  );
}

/** One submitted report: preview of the frozen version, files, history and the revision request. */
export function SubmittedReportPage() {
  const { submissionId = '' } = useParams();
  const toast = useToast();
  const queryClient = useQueryClient();
  const detail = useQuery({ queryKey: ['reports', 'submission', submissionId], queryFn: () => p4.submission(submissionId) });
  const [version, setVersion] = useState<number | null>(null);
  const shown = version ?? detail.data?.currentVersion ?? 0;
  const report = useQuery({ queryKey: ['reports', 'submission', submissionId, 'model', shown], queryFn: () => p4.submissionReport(submissionId, shown), enabled: shown > 0 });
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const revise = useMutation({ mutationFn: () => p4.requestRevision(submissionId, reason.trim()), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['reports'] }) });

  if (detail.isLoading) return <LoadingState />;
  if (detail.error || !detail.data) return <Card><ErrorState error={detail.error} action={<ButtonLink to="/bolum/raporlar" variant="dark">Gelen Raporlara Dön</ButtonLink>} /></Card>;
  const s = detail.data;
  const download = async (f: 'pdf' | 'docx' | 'xlsx') => {
    setBusy(f);
    try {
      await p4.submissionDownload(submissionId, f, shown);
    } catch (e) {
      toast.error('Rapor indirilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Gelen Raporlar', to: '/bolum/raporlar' }, { label: s.course.courseCode }]}
        title={`${s.course.courseCode} ${s.course.courseName}`}
        description={<span className="flex flex-wrap items-center gap-2">{s.title}{s.examLabel ? `, ${s.examLabel}` : ''} <Badge tone={SUBMISSION_TONE[s.status]}>{s.statusLabel}</Badge></span>}
        actions={s.status === 'GONDERILDI' && <Button variant="secondary" icon={<MessageSquareWarning className="size-4" />} onClick={() => { setReason(''); setOpen(true); }}>Revizyon İste</Button>}
      />
      {s.revision && <Notice tone="warning" title="Revizyon bekleniyor" className="mb-4">{s.revision.reason}</Notice>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0">
          {report.isLoading && <LoadingState label="Rapor açılıyor..." />}
          {report.error && <Card><ErrorState error={report.error} /></Card>}
          {report.data && <ReportPreview model={report.data} />}
        </div>
        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <Card>
            <CardBody className="space-y-3">
              {s.versions.length > 1 && <SelectField label="Sürüm" value={shown} onChange={(e) => setVersion(Number(e.target.value))}>{s.versions.map((v) => <option key={v.version} value={v.version}>Sürüm {v.version}, {formatDateTime(v.submittedAt)}</option>)}</SelectField>}
              {(['pdf', 'docx', 'xlsx'] as const).map((f) => <Button key={f} variant="secondary" className="w-full" icon={<Download className="size-4" />} loading={busy === f} onClick={() => download(f)}>{{ pdf: 'PDF', docx: 'Word', xlsx: 'Excel' }[f]}</Button>)}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Geçmiş" />
            <ol className="space-y-4 p-5 text-sm">
              {s.history.slice().reverse().map((h, i) => (
                <li key={i} className="border-l-2 border-gold-500 pl-3"><p className="font-medium text-ink">{h.label}, sürüm {h.version}</p><p className="text-xs text-muted">{h.byName}, {formatDateTime(h.at)}</p>{h.note && <p className="mt-1 text-ink-700">{h.note}</p>}</li>
              ))}
            </ol>
          </Card>
        </aside>
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Revizyon iste"
        description="Neden, öğretim elemanına gösterilir ve rapor geçmişinde saklanır."
        busy={revise.isPending}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Vazgeç</Button><Button loading={revise.isPending} disabled={reason.trim().length < 5} onClick={async () => {
          try {
            await revise.mutateAsync();
            toast.success('Revizyon isteği iletildi.');
            setOpen(false);
          } catch (e) {
            toast.error('İstek iletilemedi.', getErrorMessage(e));
          }
        }}>Revizyon İste</Button></>}
      >
        <TextAreaField label="Nedeni" required value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Örneğin: 5. ve 8. sorular için açıklama ekleyin." />
      </Dialog>
    </>
  );
}
