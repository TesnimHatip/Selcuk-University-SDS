import { BarChart3, ClipboardList, FilePen, FilePlus2, Lock, NotebookPen, Scale, ShieldAlert, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { TextAreaField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage, getErrorStatus } from '../../lib/api';
import { cn } from '../../lib/cn';
import { EVALUATION_LABELS, EXAM_LABELS, analysisPath, examLabel, examPath, stepLabel } from '../../lib/exams';
import { fullName, termName } from '../../lib/roles';
import { courseService, useCourseDetail, useCourseMutation, useCoursePolicy } from '../../services/courseService';
import type { CourseComponentSummary, ExamSummary, ExamType, PolicyComponent } from '../../types';
import { ComponentsEditor } from '../admin/PoliciesPage';
import { AssistantsCard } from './AssistantsCard';
import { CourseHistoryCard } from './CourseHistoryCard';
import { ExamTypeDialog } from './ExamTypeDialog';

const STEPS: Record<string, string[]> = {
  MULTIPLE_CHOICE: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'GRADES', 'LEARNING_OUTCOMES'],
  OPEN_ENDED: ['CLASS_LIST', 'QUESTIONS', 'SCORES', 'LEARNING_OUTCOMES'],
  MIXED: ['UPLOAD', 'ANSWER_KEY', 'MATCHING', 'SCORES', 'GRADES', 'LEARNING_OUTCOMES'],
};

function ExamRow({ exam }: { exam: ExamSummary }) {
  const steps = STEPS[exam.evaluationType];
  const nextStep = Math.min(exam.completedStep + 1, steps.length);
  return (
    <div className="flex flex-wrap items-center gap-3 px-5 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-ink">{examLabel(exam)}</span>
          <Badge>{EVALUATION_LABELS[exam.evaluationType]}</Badge>
          {exam.status === 'COMPLETED' ? <Badge tone="success">Tamamlandı</Badge> : <Badge tone="gold">Aşama {nextStep}/{steps.length + 1}</Badge>}
        </div>
        {exam.status !== 'COMPLETED' && <p className="mt-0.5 text-xs text-muted">Sıradaki: {stepLabel(steps[nextStep - 1], exam.evaluationType)}</p>}
      </div>
      <ButtonLink size="sm" variant="secondary" to={examPath(exam._id, nextStep)} icon={<FilePen className="size-4" />}>
        {exam.status === 'IN_PROGRESS' ? 'Devam Et' : 'Düzenle'}
      </ButtonLink>
      {exam.status === 'COMPLETED' && (
        <ButtonLink size="sm" variant="ghost" to={analysisPath(exam._id)} icon={<BarChart3 className="size-4" />}>Analiz</ButtonLink>
      )}
    </div>
  );
}

function ComponentCard({ component, onNew, writable }: { component: CourseComponentSummary; onNew: () => void; writable: boolean }) {
  const canAdd = writable && (component.repeatable || component.exams.length === 0);
  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-4 border-b border-line p-5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-ink text-gold-400">
          <ClipboardList className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-ink">{component.label}</h2>
            {component.weight !== null && <Badge tone="gold">Ağırlık %{component.weight}</Badge>}
            {component.examType === 'MAKEUP' && <Badge>Finalin yerine geçebilir</Badge>}
            {component.exams.length === 0 && <Badge>Henüz girilmedi</Badge>}
          </div>
          <p className="mt-1 text-xs text-muted">{component.repeatable ? 'Birden fazla kez girilebilir (ör. Ödev 1, Ödev 2).' : 'Bu derste bir kez girilir.'}</p>
        </div>
        <Button size="sm" icon={<FilePlus2 className="size-4" />} disabled={!canAdd} onClick={onNew} title={!canAdd && writable ? 'Bu bileşen zaten oluşturuldu.' : undefined}>
          Yeni Giriş
        </Button>
      </div>
      <div className="divide-y divide-line">
        {component.exams.map((e) => <ExamRow key={e._id} exam={e} />)}
      </div>
    </Card>
  );
}

function PolicyCard({ courseId, responsible, writable }: { courseId: string; responsible: boolean; writable: boolean }) {
  const toast = useToast();
  const { data } = useCoursePolicy(courseId);
  const [open, setOpen] = useState(false);
  const [components, setComponents] = useState<PolicyComponent[]>([]);
  const [makeup, setMakeup] = useState(true);
  const [note, setNote] = useState('');
  const save = useCourseMutation(() => courseService.savePolicy(courseId, { components, makeupReplacesFinal: makeup, note: note.trim() || undefined }));
  if (!data) return null;
  const p = data.policy;
  return (
    <Card>
      <CardHeader
        title="Değerlendirme Planı"
        description={p.ders ? `Derse özel plan, sürüm ${p.ders.version}` : `Kurum varsayılanı${p.kurum.version ? `, sürüm ${p.kurum.version}` : ''}`}
        actions={
          responsible && writable ? (
            <Button size="sm" variant="secondary" icon={<Scale className="size-4" />} onClick={() => { setComponents(p.components.map((c) => ({ ...c }))); setMakeup(p.makeupReplacesFinal); setNote(''); setOpen(true); }}>
              Planı Düzenle
            </Button>
          ) : undefined
        }
      />
      <CardBody className="space-y-1 text-sm text-ink-700">
        <p>{p.components.map((c) => `${EXAM_LABELS[c.examType as ExamType]} %${c.weight}`).join(' · ')}</p>
        <p className="text-xs text-muted">
          Bütünleme {p.makeupReplacesFinal ? 'finalin yerine geçer' : 'finalin yerine geçmez'} · Geçme notu {p.passingScore}
          {p.minFinalScore !== null ? ` · Final/Bütünleme alt sınırı ${p.minFinalScore}` : ''}
        </p>
      </CardBody>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Değerlendirme Planını Düzenle"
        description="Yeni plan yeni sürüm olarak kaydedilir; daha önce kesinleşmiş dönem sonu notlarını değiştirmez."
        busy={save.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Vazgeç</Button>
            <Button
              loading={save.isPending}
              onClick={async () => {
                try {
                  await save.mutateAsync(undefined);
                  toast.success('Değerlendirme planı kaydedildi.');
                  setOpen(false);
                } catch (err) {
                  toast.error('Plan kaydedilemedi.', getErrorMessage(err));
                }
              }}
            >
              Kaydet
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <ComponentsEditor value={components} onChange={setComponents} />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={makeup} onChange={(e) => setMakeup(e.target.checked)} /> Bütünleme notu finalin yerine geçer
          </label>
          <TextAreaField label="Not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>
      </Dialog>
    </Card>
  );
}

export function CourseDetailPage() {
  const { courseId = '' } = useParams();
  const { data, isLoading, error, refetch } = useCourseDetail(courseId);
  const [newExamType, setNewExamType] = useState<ExamType | null>(null);

  if (isLoading) return <LoadingState label="Ders bilgileri yükleniyor..." />;
  if (error || !data) {
    const status = getErrorStatus(error);
    return (
      <Card>
        <ErrorState
          title={status === 403 ? 'Bu derse erişim yetkiniz yok' : status === 404 ? 'Ders bulunamadı' : 'Ders yüklenemedi'}
          error={error}
          onRetry={status && status < 500 ? undefined : () => refetch()}
          action={<ButtonLink to="/dersler" variant="dark">Derslerime Dön</ButtonLink>}
        />
      </Card>
    );
  }

  const { course, components, termEvaluation, access } = data;
  const writable = access?.writable !== false;
  const responsible = access?.assignmentRole === 'SORUMLU';
  const period = course.term ? termName(course.term) : `${course.academicYear} (dönemi belirlenmemiş)`;

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Dönemler', to: '/akademik-yil' },
          { label: `Derslerim (${period})`, to: course.term ? `/dersler?donem=${course.term._id}` : `/dersler?yil=${course.academicYear}` },
          { label: course.courseCode },
        ]}
        eyebrow={`${course.courseCode} · ${period}${course.department ? ` · ${course.department.name}` : ''}`}
        title={course.courseName}
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink size="sm" variant="secondary" to={`/dersler/${course._id}/donem-karsilastirmasi`}>Dönem Karşılaştırması</ButtonLink>
            <ButtonLink size="sm" variant="ghost" to={`/arsiv/${course._id}`}>Arşiv Kaydı</ButtonLink>
          </div>
        }
        description={
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Users className="size-4" />
            {course.instructors.map(fullName).join(', ')}
            {access && <Badge tone={responsible ? 'gold' : 'neutral'}>{responsible ? 'Sorumlu öğretim elemanı' : 'Yardımcı öğretim elemanı'}</Badge>}
          </span>
        }
      />

      {!writable && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          {access?.readOnlyReason}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {components
            .filter((c) => c.weight !== null || c.exams.length > 0 || ['MIDTERM', 'FINAL', 'MAKEUP'].includes(c.examType))
            .map((c) => <ComponentCard key={c.examType} component={c} writable={writable} onNew={() => setNewExamType(c.examType)} />)}
          <details className="rounded-xl border border-line bg-white p-4 text-sm">
            <summary className="cursor-pointer font-medium text-ink">Diğer bileşenler (Proje, Ödev, Uygulama, Kısa Sınav)</summary>
            <div className="mt-4 space-y-4">
              {components
                .filter((c) => !(c.weight !== null || c.exams.length > 0 || ['MIDTERM', 'FINAL', 'MAKEUP'].includes(c.examType)))
                .map((c) => <ComponentCard key={c.examType} component={c} writable={writable} onNew={() => setNewExamType(c.examType)} />)}
            </div>
          </details>
        </div>
        <div className="space-y-5">
          <Card className={cn(!termEvaluation.enabled && 'bg-page/60')}>
            <div className="flex items-start gap-4 p-5">
              <span className={cn('flex size-11 shrink-0 items-center justify-center rounded-xl', termEvaluation.enabled ? 'bg-gold-500 text-ink' : 'bg-line text-muted')}>
                {termEvaluation.enabled ? <NotebookPen className="size-5" /> : <Lock className="size-5" />}
              </span>
              <div>
                <h2 className="text-lg font-semibold text-ink">Dönem Değerlendirme</h2>
                <p className="mt-1 text-sm text-muted">
                  {termEvaluation.enabled
                    ? `Tamamlanan ${termEvaluation.examCount} değerlendirme, değerlendirme planına göre birleştirilir; harf notları kurum kuralından hesaplanır.`
                    : 'En az bir sınavın değerlendirmesi tamamlandığında açılır.'}
                </p>
              </div>
            </div>
            <div className="border-t border-line p-4">
              {termEvaluation.enabled ? (
                <ButtonLink to={`/dersler/${course._id}/donem-degerlendirme`} variant="dark" className="w-full">Dönem Değerlendirmesine Git</ButtonLink>
              ) : (
                <button type="button" disabled className="h-10 w-full cursor-not-allowed rounded-lg border border-line bg-white text-sm font-medium text-subtle">
                  Dönem Değerlendirmesine Git
                </button>
              )}
            </div>
          </Card>
          <PolicyCard courseId={course._id} responsible={responsible} writable={writable} />
          <AssistantsCard courseId={course._id} canManage={responsible && writable} />
          <CourseHistoryCard courseId={course._id} writable={writable} />
          <p className="text-xs text-muted">
            Ders bilgileri Bologna kataloğundan gelir{course.definitionVersion ? ` (sürüm ${course.definitionVersion})` : ''}. Değişiklik için bölüm başkanınıza başvurun. <Link className="underline" to="/akademik-yil">Dönemler</Link>
          </p>
        </div>
      </div>
      <ExamTypeDialog courseId={course._id} examType={newExamType} onClose={() => setNewExamType(null)} />
    </>
  );
}
