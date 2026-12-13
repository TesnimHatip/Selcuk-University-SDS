import { BarChart3, FilePen, GitCompareArrows, Plus } from 'lucide-react';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Notice } from '../../components/ui/Notice';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Tabs } from '../../components/ui/Tabs';
import { getErrorStatus } from '../../lib/api';
import { EVALUATION_LABELS, EXAM_LABELS, EXAM_TYPE_ORDER, analysisPath, examLabel, examPath, stepLabel } from '../../lib/exams';
import { fullName, termName } from '../../lib/roles';
import { useCourseDetail } from '../../services/courseService';
import type { CourseDetail, ExamSummary, ExamType } from '../../types';
import { ImprovementPanel } from '../phase4/ImprovementPanel';
import { SubmitReportCard, useCourseSubmissions } from '../reports/SubmitReportCard';
import { AssistantsCard } from './AssistantsCard';
import { CourseHistoryCard } from './CourseHistoryCard';
import { ExamTypeDialog } from './ExamTypeDialog';
import { TermEvaluationPanel } from './TermEvaluationPanel';

const STEPS: Record<string, string[]> = {
  MULTIPLE_CHOICE: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'GRADES', 'LEARNING_OUTCOMES'],
  OPEN_ENDED: ['CLASS_LIST', 'QUESTIONS', 'SCORES', 'LEARNING_OUTCOMES'],
  MIXED: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'SCORES', 'GRADES', 'LEARNING_OUTCOMES'],
};

type TabId = 'sinavlar' | 'donem' | 'raporlar' | 'ekip';

function ExamRow({ exam }: { exam: ExamSummary }) {
  const steps = STEPS[exam.evaluationType];
  const done = exam.status === 'COMPLETED';
  const next = Math.min(exam.completedStep + 1, steps.length);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-60">
        <p className="font-medium text-ink">{examLabel(exam)}</p>
        <p className="text-sm text-muted">{EVALUATION_LABELS[exam.evaluationType]}</p>
      </div>
      <div className="w-56">
        {done ? (
          <Badge tone="success">Tamamlandı</Badge>
        ) : (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={exam.completedStep} aria-label="Sınav ilerlemesi"><div className="h-full bg-gold-500" style={{ width: `${(exam.completedStep / steps.length) * 100}%` }} /></div>
            <p className="mt-1 text-xs text-muted">Sıradaki adım: {stepLabel(steps[next - 1], exam.evaluationType)}</p>
          </>
        )}
      </div>
      <div className="flex gap-2 sm:w-60 sm:justify-end">
        {done ? (
          <>
            <ButtonLink size="sm" icon={<BarChart3 className="size-4" />} to={analysisPath(exam._id)}>Sonuçlar</ButtonLink>
            <ButtonLink size="sm" variant="ghost" icon={<FilePen className="size-4" />} to={examPath(exam._id)}>Düzenle</ButtonLink>
          </>
        ) : (
          <ButtonLink size="sm" icon={<FilePen className="size-4" />} to={examPath(exam._id, next)}>Devam Et</ButtonLink>
        )}
      </div>
    </li>
  );
}

function ExamsTab({ data, writable }: { data: CourseDetail; writable: boolean }) {
  const [choosing, setChoosing] = useState(false);
  const [type, setType] = useState<ExamType | null>(null);
  const exams = data.exams.slice().sort((a, b) => EXAM_TYPE_ORDER.indexOf(a.examType) - EXAM_TYPE_ORDER.indexOf(b.examType) || a.sequence - b.sequence);
  const missing = data.components.filter((c) => c.weight !== null && c.exams.length === 0);
  const add = <Button icon={<Plus className="size-4" />} disabled={!writable} onClick={() => setChoosing(true)}>Yeni Sınav</Button>;
  return (
    <>
      <Card>
        <CardHeader title="Sınavlar" description={missing.length && exams.length ? `Planda olup henüz girilmeyen: ${missing.map((c) => c.label).join(', ')}` : undefined} actions={add} />
        {exams.length ? <ul className="divide-y divide-line">{exams.map((e) => <ExamRow key={e._id} exam={e} />)}</ul> : <EmptyState title="Henüz sınav yok" description="Ara sınav, final, proje veya kısa sınav ekleyerek başlayın." action={add} />}
      </Card>
      <Dialog open={choosing} onClose={() => setChoosing(false)} title="Hangi sınavı ekliyorsunuz?">
        <ul className="grid gap-2 sm:grid-cols-2">
          {EXAM_TYPE_ORDER.map((t) => data.components.find((c) => c.examType === t)!).filter(Boolean).map((c) => {
            const taken = !c.repeatable && c.exams.length > 0;
            return (
              <li key={c.examType}>
                <button type="button" disabled={taken} onClick={() => { setChoosing(false); setType(c.examType); }} className="flex w-full items-center justify-between gap-3 rounded-lg border border-line px-4 py-3 text-left text-sm hover:border-gold-500 hover:bg-gold-50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:bg-white">
                  <span className="font-medium text-ink">{EXAM_LABELS[c.examType]}</span>
                  <span className="text-xs text-muted">{taken ? 'Eklendi' : c.weight !== null ? `Ağırlık %${Math.round(c.weight * 100) / 100}` : c.repeatable ? 'Birden fazla olabilir' : ''}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Dialog>
      <ExamTypeDialog courseId={data.course._id} examType={type} onClose={() => setType(null)} />
    </>
  );
}

function ReportsTab({ data, responsible }: { data: CourseDetail; responsible: boolean }) {
  const done = data.exams.filter((e) => e.status === 'COMPLETED').sort((a, b) => EXAM_TYPE_ORDER.indexOf(a.examType) - EXAM_TYPE_ORDER.indexOf(b.examType) || a.sequence - b.sequence);
  const missing = data.components.filter((c) => c.weight !== null && !c.exams.some((e) => e.status === 'COMPLETED')).map((c) => c.label);
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {done.map((e) => <SubmitReportCard key={e._id} type="SINAV_DEGERLENDIRME" examId={e._id} courseId={data.course._id} title={`${examLabel(e)} raporu`} canSend={responsible} />)}
      <SubmitReportCard type="DONEM_DEGERLENDIRME" courseId={data.course._id} title="Dönem raporu" canSend={responsible} blocked={missing.length ? `Önce şu bileşenler tamamlanmalı: ${missing.join(', ')}.` : undefined} />
      {done.length === 0 && <Card className="flex items-center"><CardBody className="text-sm text-muted">Tamamlanan her sınavın raporu burada ayrıca hazırlanır.</CardBody></Card>}
      <section aria-labelledby="oneriler" className="lg:col-span-2">
        <h2 id="oneriler" className="mb-1 text-lg font-semibold text-ink">İyileştirme önerileri</h2>
        <ImprovementPanel courseId={data.course._id} canEdit={responsible} />
      </section>
    </div>
  );
}

export function CourseDetailPage() {
  const { courseId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { data, isLoading, error, refetch } = useCourseDetail(courseId);
  const submissions = useCourseSubmissions(data ? courseId : '');
  const asked = params.get('sekme');
  // Earlier links to the improvement records open the reports, where they are kept now.
  const tab = (asked === 'iyilestirme' ? 'raporlar' : (['donem', 'raporlar', 'ekip'].find((x) => x === asked) ?? 'sinavlar')) as TabId;

  if (isLoading) return <LoadingState label="Ders yükleniyor..." />;
  if (error || !data) {
    const status = getErrorStatus(error);
    return (
      <Card>
        <ErrorState title={status === 403 ? 'Bu derse erişim yetkiniz yok' : status === 404 ? 'Ders bulunamadı' : 'Ders yüklenemedi'} error={error} onRetry={status && status < 500 ? undefined : () => refetch()} action={<ButtonLink to="/dersler" variant="dark">Derslerime Dön</ButtonLink>} />
      </Card>
    );
  }
  const { course, access } = data;
  const writable = access?.writable !== false;
  const responsible = access?.assignmentRole === 'SORUMLU';
  const revisions = submissions.data?.filter((s) => s.status === 'REVIZYON_ISTENDI').length ?? 0;

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: course.term ? `/dersler?donem=${course.term._id}` : '/dersler' }, { label: course.courseCode }]}
        title={`${course.courseCode} ${course.courseName}`}
        description={<>{course.term ? termName(course.term) : `${course.academicYear} (dönemi belirlenmemiş)`}{course.instructors.length ? `, ${course.instructors.map(fullName).join(', ')}` : ''}{!responsible && <Badge className="ml-2">Yardımcı öğretim elemanısınız</Badge>}</>}
        actions={<ButtonLink size="sm" variant="ghost" icon={<GitCompareArrows className="size-4" />} to={`/dersler/${course._id}/donem-karsilastirmasi`}>Önceki Dönemlerle Karşılaştır</ButtonLink>}
      />
      {!writable && <Notice tone="warning" className="mb-5">{access?.readOnlyReason}</Notice>}
      <Tabs<TabId>
        className="mb-6"
        label="Ders bölümleri"
        value={tab}
        onChange={(id) => setParams(id === 'sinavlar' ? {} : { sekme: id }, { replace: true })}
        items={[
          { id: 'sinavlar', label: 'Sınavlar' },
          { id: 'donem', label: 'Dönem Notu' },
          { id: 'raporlar', label: 'Raporlar', count: revisions },
          { id: 'ekip', label: 'Ders Ekibi ve Geçmiş' },
        ]}
      />
      {tab === 'sinavlar' && <ExamsTab data={data} writable={writable} />}
      {tab === 'donem' && <TermEvaluationPanel courseId={course._id} responsible={responsible} writable={writable} />}
      {tab === 'raporlar' && <ReportsTab data={data} responsible={responsible} />}
      {tab === 'ekip' && (
        <div className="grid gap-6 *:min-w-0 lg:grid-cols-2">
          <AssistantsCard courseId={course._id} canManage={responsible && writable} />
          <CourseHistoryCard courseId={course._id} writable={writable} />
        </div>
      )}
    </>
  );
}
