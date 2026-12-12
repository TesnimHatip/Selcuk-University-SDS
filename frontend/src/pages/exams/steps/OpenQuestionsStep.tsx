import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, IconButton } from '../../../components/ui/Button';
import { Card, CardHeader } from '../../../components/ui/Card';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { isNumericDraft, parseDecimal } from '../../../lib/number';
import { formatScore } from '../../../lib/exams';
import { examService, useExamCache } from '../../../services/examService';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

/** 2. Sorular (open ended): question list and maximum score per question. */
export function OpenQuestionsStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [scores, setScores] = useState<string[]>(() =>
    exam.openQuestions.length > 0 ? exam.openQuestions.map((q) => String(q.maxScore)) : ['25', '25', '25', '25'],
  );
  const [saving, setSaving] = useState(false);

  const numbers = scores.map((s) => parseDecimal(s) ?? Number.NaN);
  const invalid = numbers.map((n) => !Number.isFinite(n) || n <= 0 || n > 1000);
  const total = Math.round(numbers.reduce((s, n) => s + (Number.isFinite(n) ? n : 0), 0) * 100) / 100;
  const valid = scores.length > 0 && !invalid.some(Boolean);
  const hasScores = exam.studentResults.some((s) => s.questionResults.length > 0);

  const next = async () => {
    setSaving(true);
    try {
      cache.setExam(await examService.saveOpenQuestions(exam._id, numbers, true));
      onNext();
    } catch (e) {
      toast.error('Sorular kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Card className="max-w-2xl">
        <CardHeader
          title="Sorular ve Puanları"
          description="Sınavın maksimum puanı, soru puanlarının toplamıdır."
          actions={
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setScores((s) => [...s, '10'])} disabled={scores.length >= 200}>
              Soru Ekle
            </Button>
          }
        />
        <ul className="divide-y divide-line">
          {scores.map((value, i) => (
            <li key={i} className="flex items-center gap-3 px-5 py-3">
              <span className="w-16 text-sm font-semibold text-ink">Soru {i + 1}</span>
              <input
                inputMode="decimal"
                aria-label={`Soru ${i + 1} maksimum puanı`}
                value={value}
                onChange={(e) => isNumericDraft(e.target.value) && setScores((s) => s.map((x, j) => (j === i ? e.target.value : x)))}
                className={`h-9 w-28 rounded-md border px-2 text-right text-sm tabular-nums ${invalid[i] ? 'border-danger' : 'border-line'}`}
              />
              <span className="text-sm text-muted">puan</span>
              <IconButton label="Soruyu sil" tone="danger" className="ml-auto" disabled={scores.length <= 1} onClick={() => setScores((s) => s.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </IconButton>
            </li>
          ))}
        </ul>
        <div className="flex justify-between border-t border-line px-5 py-3 text-sm">
          <span className="text-muted">{scores.length} soru</span>
          <span className="font-semibold text-ink">Maksimum puan: {formatScore(total)}</span>
        </div>
      </Card>
      {hasScores && (
        <p className="mt-3 max-w-2xl text-sm text-gold-700">
          Bu sınav için puan girilmiş. Soru silerseniz o soruya girilen puanlar da silinir ve toplamlar yeniden hesaplanır.
        </p>
      )}
      <StepFooter onBack={onBack} onNext={next} nextDisabled={!valid} nextLoading={saving} hint={!valid ? 'Her sorunun puanı 0’dan büyük olmalıdır.' : undefined} />
    </>
  );
}
