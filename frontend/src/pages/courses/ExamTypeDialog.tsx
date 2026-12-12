import { Layers, ListChecks, PenLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { TextField } from '../../components/ui/FormControls';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { cn } from '../../lib/cn';
import { EXAM_LABELS, REPEATABLE_EXAM_TYPES, examLabel, examPath } from '../../lib/exams';
import { useCreateExam } from '../../services/examService';
import type { EvaluationType, ExamType } from '../../types';

const OPTIONS: { value: EvaluationType; title: string; description: string; icon: typeof ListChecks }[] = [
  { value: 'MULTIPLE_CHOICE', title: 'Çoktan Seçmeli', description: 'Optik okuyucu dosyası ve cevap anahtarıyla otomatik puanlama.', icon: ListChecks },
  { value: 'OPEN_ENDED', title: 'Açık Uçlu', description: 'Her öğrenciye soru soru puan girişi.', icon: PenLine },
  { value: 'MIXED', title: 'Karma', description: 'Çoktan seçmeli bölüm otomatik, açık uçlu bölüm elle puanlanır; toplam birleştirilir.', icon: Layers },
];

interface ExamTypeDialogProps {
  courseId: string;
  examType: ExamType | null;
  onClose: () => void;
}

/** "Sınav Oluşturma": the component is chosen on the course page, the format here. */
export function ExamTypeDialog({ courseId, examType, onClose }: ExamTypeDialogProps) {
  const toast = useToast();
  const navigate = useNavigate();
  const createExam = useCreateExam();
  const [selected, setSelected] = useState<EvaluationType>('MULTIPLE_CHOICE');
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (examType) {
      setSelected('MULTIPLE_CHOICE');
      setTitle('');
    }
  }, [examType]);

  const submit = async () => {
    if (!examType) return;
    try {
      const exam = await createExam.mutateAsync({ courseId, examType, evaluationType: selected, title: title.trim() || undefined });
      toast.success(`${examLabel(exam)} oluşturuldu.`);
      onClose();
      navigate(examPath(exam._id, 1));
    } catch (error) {
      toast.error('Sınav oluşturulamadı.', getErrorMessage(error));
    }
  };

  return (
    <Dialog
      open={!!examType}
      onClose={onClose}
      size="lg"
      busy={createExam.isPending}
      title={examType ? `${EXAM_LABELS[examType]} — sınav türünü seçin` : ''}
      description="Seçtiğiniz tür, değerlendirme aşamalarını belirler ve daha sonra değiştirilemez."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={createExam.isPending}>Vazgeç</Button>
          <Button onClick={submit} loading={createExam.isPending}>Devam Et</Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Sınav türü" className="grid gap-3 sm:grid-cols-3">
        {OPTIONS.map(({ value, title: t, description, icon: Icon }) => {
          const active = selected === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setSelected(value)}
              className={cn(
                'flex h-full flex-col items-start gap-3 rounded-xl border p-4 text-left transition-colors',
                active ? 'border-gold-500 bg-gold-50 ring-2 ring-gold-500/30' : 'border-line hover:border-line-strong hover:bg-page',
              )}
            >
              <span className={cn('flex size-10 items-center justify-center rounded-lg', active ? 'bg-gold-500 text-ink' : 'bg-page text-ink-700')}>
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block text-base font-semibold text-ink">{t}</span>
                <span className="mt-1 block text-sm text-muted">{description}</span>
              </span>
            </button>
          );
        })}
      </div>
      {examType && REPEATABLE_EXAM_TYPES.includes(examType) && (
        <TextField className="mt-4" label="Başlık (isteğe bağlı)" placeholder={`Örn. ${EXAM_LABELS[examType]} — Bağlı listeler`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100} />
      )}
    </Dialog>
  );
}
