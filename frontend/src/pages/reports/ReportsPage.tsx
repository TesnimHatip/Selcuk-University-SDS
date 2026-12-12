import { useQueries, useQuery } from '@tanstack/react-query';
import { Eye, FileBarChart } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { Tabs } from '../../components/ui/Tabs';
import { examLabel } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { termName } from '../../lib/roles';
import { useTerms } from '../../services/adminService';
import { courseService, useCourseDetail } from '../../services/courseService';
import { p4 } from '../../services/phase4Service';
import type { ReportScope, ReportType } from '../../types/phase4';
import { ReportButtons, ReportPreview } from '../phase4/common';
import { SUBMISSION_TONE, submissionKeys } from './SubmitReportCard';

const TYPES: { type: ReportType; label: string; about: string; scope: 'exam' | 'course' }[] = [
  { type: 'SINAV_DEGERLENDIRME', label: 'Sınav Değerlendirme Raporu', about: 'Katılım, başarı, soru ve çıktı analizi, değerlendirme metni ve temsili kâğıtlar.', scope: 'exam' },
  { type: 'SINAV_BASARI', label: 'Sınav Başarı Raporu', about: 'Kısa başarı özeti ve dağılımlar.', scope: 'exam' },
  { type: 'SORU_ANALIZ', label: 'Soru Analizi', about: 'Her sorunun doğru oranı, güçlüğü ve şık dağılımı.', scope: 'exam' },
  { type: 'OGRENME_CIKTISI', label: 'Öğrenme Çıktısı Raporu', about: 'Çıktı başarısı ve katkı veren sorular.', scope: 'exam' },
  { type: 'OGRENCI_PERFORMANS', label: 'Öğrenci Sonuçları', about: 'Öğrenci bazında puan ve çıktı başarısı.', scope: 'exam' },
  { type: 'DONEM_DEGERLENDIRME', label: 'Dönem Raporu', about: 'Ağırlıklı dönem notları ve harf dağılımı.', scope: 'course' },
  { type: 'MUDEK', label: 'MÜDEK Raporu', about: 'Çıktıların ölçülmesi ve iyileştirme kayıtları.', scope: 'course' },
];

const useAllCourses = () => useQuery({ queryKey: ['courses', 'list', 'all-reports'], queryFn: () => courseService.list({ scope: 'all' }) });

/** Every report of the person's courses that was prepared or sent. */
function SentReports() {
  const courses = useAllCourses();
  const lists = useQueries({ queries: (courses.data ?? []).map((c) => ({ queryKey: submissionKeys.course(c._id), queryFn: () => p4.submissions({ courseId: c._id }) })) });
  const loading = courses.isLoading || lists.some((l) => l.isLoading);
  const items = lists.flatMap((l) => l.data ?? []).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (loading) return <LoadingState />;
  if (courses.error) return <Card><ErrorState error={courses.error} /></Card>;
  if (!items.length) return <Card><EmptyState icon={<FileBarChart className="size-6" />} title="Henüz rapor hazırlanmadı" description="Bir dersi açıp “Raporlar” sekmesinden raporu hazırlayın ve Bölüm Başkanlığına gönderin." action={<ButtonLink to="/dersler">Derslerime Git</ButtonLink>} /></Card>;
  return (
    <Card>
      <Table>
        <THead><TR><TH>Ders</TH><TH>Rapor</TH><TH>Durum</TH><TH>Son gönderim</TH><TH><span className="sr-only">İşlem</span></TH></TR></THead>
        <TBody>
          {items.map((s) => (
            <TR key={s._id}>
              <TD><span className="font-semibold text-ink">{s.course.courseCode}</span><span className="block text-xs text-muted">{s.term ? termName(s.term) : ''}</span></TD>
              <TD>{s.title}{s.examLabel && <span className="block text-xs text-muted">{s.examLabel}</span>}</TD>
              <TD><Badge tone={SUBMISSION_TONE[s.status]}>{s.statusLabel}</Badge>{s.revision && <span className="mt-1 block max-w-sm text-xs text-danger">{s.revision.reason}</span>}</TD>
              <TD className="text-sm">{s.currentVersion ? <>{formatDateTime(s.versions[0].submittedAt)}<span className="block text-xs text-muted">Sürüm {s.currentVersion}{s.versions[0].viewedAt ? ', görüntülendi' : ''}</span></> : '—'}</TD>
              <TD className="text-right"><ButtonLink size="sm" variant={s.status === 'REVIZYON_ISTENDI' ? 'primary' : 'secondary'} to={`/dersler/${s.course._id}?sekme=raporlar`}>{s.status === 'REVIZYON_ISTENDI' ? 'Düzelt ve Gönder' : 'Aç'}</ButtonLink></TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

/** Any report type: preview and download, without sending it anywhere. */
function DownloadReports() {
  const [params] = useSearchParams();
  const courses = useAllCourses();
  const [courseId, setCourseId] = useState(params.get('courseId') ?? '');
  const [examId, setExamId] = useState(params.get('examId') ?? '');
  const [type, setType] = useState<ReportType>('SINAV_DEGERLENDIRME');
  const [anonymize, setAnonymize] = useState(false);
  const [shown, setShown] = useState(false);
  const detail = useCourseDetail(courseId);
  const def = TYPES.find((t) => t.type === type)!;
  const ready = def.scope === 'exam' ? !!examId : !!courseId;
  const scope: ReportScope = { ...(def.scope === 'exam' ? { examId } : { courseId }), anonymize };
  const model = useQuery({ queryKey: ['reports', 'preview', type, scope], queryFn: () => p4.reportModel(type, scope), enabled: shown && ready, staleTime: 0 });
  const change = (f: () => void) => {
    f();
    setShown(false);
  };
  return (
    <>
      <Card>
        <CardBody className="grid gap-4 md:grid-cols-3">
          <SelectField label="Ders" value={courseId} onChange={(e) => change(() => { setCourseId(e.target.value); setExamId(''); })}>
            <option value="">Seçin</option>
            {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.courseCode} {c.courseName} ({c.term ? termName(c.term) : c.academicYear})</option>)}
          </SelectField>
          <SelectField label="Rapor" value={type} onChange={(e) => change(() => setType(e.target.value as ReportType))} hint={def.about}>
            {TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
          </SelectField>
          {def.scope === 'exam' && (
            <SelectField label="Sınav" value={examId} disabled={!courseId} onChange={(e) => change(() => setExamId(e.target.value))}>
              <option value="">Seçin</option>
              {detail.data?.exams.map((x) => <option key={x._id} value={x._id}>{examLabel(x)}{x.status === 'COMPLETED' ? '' : ' (tamamlanmadı)'}</option>)}
            </SelectField>
          )}
          <label className="flex items-center gap-2 text-sm text-ink md:col-span-3"><input type="checkbox" className="size-4 accent-ink" checked={anonymize} onChange={(e) => change(() => setAnonymize(e.target.checked))} /> Öğrenci kimliklerini gizle</label>
        </CardBody>
        <CardBody className="flex flex-wrap items-center justify-between gap-3 border-t border-line">
          <Button icon={<Eye className="size-4" />} disabled={!ready} loading={model.isFetching} onClick={() => setShown(true)}>Önizle</Button>
          {ready && <ReportButtons type={type} scope={scope} />}
        </CardBody>
      </Card>
      <div className="mt-6">
        {shown && model.isLoading && <LoadingState label="Rapor hazırlanıyor..." />}
        {shown && model.error && <Card><ErrorState title="Rapor hazırlanamadı" error={model.error} /></Card>}
        {shown && model.data && <ReportPreview model={model.data} />}
      </div>
    </>
  );
}

export function ReportsPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('sekme') === 'indir' || params.get('examId') ? 'indir' : 'gonderim';
  return (
    <>
      <PageHeader title="Raporlar" description="Bölüm Başkanlığı yalnızca gönderdiğiniz raporları görür." />
      <Tabs className="mb-6" label="Rapor bölümleri" value={tab} onChange={(id) => setParams(id === 'indir' ? { sekme: 'indir' } : {}, { replace: true })} items={[{ id: 'gonderim', label: 'Gönderim Durumu' }, { id: 'indir', label: 'Önizle ve İndir' }]} />
      {tab === 'gonderim' ? <SentReports /> : <DownloadReports />}
    </>
  );
}

/** Dekanlık: department totals of the submitted reports. */
export function FacultyReportPage() {
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  const scope: ReportScope = { termId: termId || undefined };
  const model = useQuery({ queryKey: ['reports', 'faculty', termId], queryFn: () => p4.reportModel('FAKULTE', scope) });
  return (
    <>
      <PageHeader title="Fakülte Raporu" description="Bölüm başkanlıklarına gönderilen raporların toplamı. Ders ve öğrenci ayrıntısı içermez." actions={<><SelectField aria-label="Dönem" containerClassName="w-52" value={termId} onChange={(e) => setTermId(e.target.value)}><option value="">Tüm dönemler</option>{terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)}</option>)}</SelectField><ReportButtons type="FAKULTE" scope={scope} compact /></>} />
      {model.isLoading && <LoadingState />}
      {model.error && <Card><ErrorState error={model.error} onRetry={() => model.refetch()} /></Card>}
      {model.data && <ReportPreview model={model.data} />}
    </>
  );
}
