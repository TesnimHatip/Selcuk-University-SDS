import { useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage, getErrorStatus } from '../../lib/api';
import { ANALYSIS_STEP_LABEL, EVALUATION_LABELS, analysisPath, stepLabel } from '../../lib/exams';
import { examService, useExam } from '../../services/examService';
import { courseKeys } from '../../services/courseService';
import { Stepper } from './components/Stepper';
import { AnswerKeyStep } from './steps/AnswerKeyStep';
import { ClassListStep } from './steps/ClassListStep';
import { GradesStep } from './steps/GradesStep';
import { LearningOutcomesStep } from './steps/LearningOutcomesStep';
import { MatchingStep } from './steps/MatchingStep';
import { OpenQuestionsStep } from './steps/OpenQuestionsStep';
import { OpenScoresStep } from './steps/OpenScoresStep';
import { UploadStep } from './steps/UploadStep';
import type { StepProps } from './steps/types';

const STEP_COMPONENTS: Record<string, (props: StepProps) => JSX.Element> = {
  UPLOAD: UploadStep,
  ANSWER_KEY: AnswerKeyStep,
  MATCHING: MatchingStep,
  GRADES: GradesStep,
  LEARNING_OUTCOMES: LearningOutcomesStep,
  CLASS_LIST: ClassListStep,
  QUESTIONS: OpenQuestionsStep,
  SCORES: OpenScoresStep,
};

/**
 * /sinavlar/:examId?adim=N — the exam wizard. Progress lives in MongoDB
 * (exam.completedStep), so the teacher can leave at any point and continue later.
 */
export function ExamWizardPage() {
  const { examId = '' } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: exam, isLoading, error, refetch } = useExam(examId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <LoadingState label="Sınav yükleniyor..." />;
  if (error || !exam) {
    const status = getErrorStatus(error);
    return (
      <Card>
        <ErrorState
          title={status === 403 ? 'Bu sınava erişim yetkiniz yok' : status === 404 ? 'Sınav bulunamadı' : 'Sınav yüklenemedi'}
          error={error}
          onRetry={status && status < 500 ? undefined : () => refetch()}
          action={
            <ButtonLink to="/dersler" variant="dark">
              Derslerime Dön
            </ButtonLink>
          }
        />
      </Card>
    );
  }

  const stepCount = exam.steps.length;
  const labels = exam.steps.map((s) => stepLabel(s, exam.evaluationType));
  const writable = exam.access?.writable !== false;
  const responsible = exam.access?.assignmentRole !== 'YARDIMCI';
  const maxReachable = Math.min(exam.completedStep + 1, stepCount);
  const requested = Number(searchParams.get('adim')) || maxReachable;
  const current = Math.min(Math.max(requested, 1), maxReachable);
  const goTo = (step: number) => {
    setSearchParams({ adim: String(step) });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const StepComponent = STEP_COMPONENTS[exam.steps[current - 1]];

  const remove = async () => {
    setDeleting(true);
    try {
      await examService.remove(exam._id);
      queryClient.removeQueries({ queryKey: ['exams', exam._id] });
      await queryClient.invalidateQueries({ queryKey: courseKeys.detail(exam.course._id) });
      toast.success('Sınav silindi.');
      navigate(`/dersler/${exam.course._id}`, { replace: true });
    } catch (e) {
      toast.error('Sınav silinemedi.', getErrorMessage(e));
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Dönemler', to: '/akademik-yil' },
          { label: 'Derslerim', to: '/dersler' },
          { label: exam.course.courseCode, to: `/dersler/${exam.course._id}` },
          { label: exam.label },
        ]}
        eyebrow={`${exam.course.courseCode} · ${exam.course.courseName}`}
        title={exam.label}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="dark">{EVALUATION_LABELS[exam.evaluationType]}</Badge>
            {exam.status === 'COMPLETED' ? <Badge tone="success">Tamamlandı</Badge> : <Badge tone="gold">Devam ediyor</Badge>}
            <span className="text-sm">İlerlemeniz otomatik olarak kaydedilir; daha sonra kaldığınız yerden devam edebilirsiniz.</span>
          </span>
        }
        actions={
          responsible && writable ? (
            <Button variant="ghost" size="sm" icon={<Trash2 className="size-4 text-danger" />} onClick={() => setConfirmDelete(true)}>
              Sınavı Sil
            </Button>
          ) : undefined
        }
      />

      {!writable && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" />
          {exam.access?.readOnlyReason} Kaydetme işlemleri sunucu tarafından reddedilir.
        </div>
      )}

      <Card className="mb-6 bg-page/60 px-3 py-3">
        <Stepper
          labels={[...labels, ANALYSIS_STEP_LABEL]}
          current={current}
          completed={exam.completedStep}
          maxReachable={exam.status === 'COMPLETED' ? stepCount + 1 : maxReachable}
          onSelect={(step) => (step > stepCount ? navigate(analysisPath(exam._id)) : goTo(step))}
        />
      </Card>

      <h2 className="mb-5 text-xl font-semibold text-ink">
        {current}. {labels[current - 1]}
      </h2>

      <StepComponent
        key={`${exam._id}-${current}`}
        exam={exam}
        step={current}
        onBack={current > 1 ? () => goTo(current - 1) : undefined}
        onNext={(next) => (next === 'analysis' ? navigate(analysisPath(exam._id)) : goTo(current + 1))}
      />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Sınavı sil"
        description={`${exam.course.courseCode} ${exam.label}; yüklenen kayıtlar, cevap anahtarı, puanlar ve değişiklik geçmişiyle birlikte kalıcı olarak silinecek. Bu işlem geri alınamaz.`}
        confirmLabel="Sınavı Sil"
        tone="danger"
        loading={deleting}
        onConfirm={remove}
      />
    </>
  );
}

