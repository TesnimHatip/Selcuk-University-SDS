import { Save, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button, ButtonLink } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { TextField } from '../../../components/ui/FormControls';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { isNumericDraft, parseDecimal } from '../../../lib/number';
import { cn } from '../../../lib/cn';
import { formatScore } from '../../../lib/exams';
import { examService, useExamCache } from '../../../services/examService';
import type { Exam } from '../../../types';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

interface Entry {
  attended: boolean;
  scores: string[];
}

function initialEntries(exam: Exam): Record<string, Entry> {
  return Object.fromEntries(
    exam.studentResults.map((s) => [
      s._id,
      {
        attended: s.attended,
        scores: exam.openQuestions.map((q) => {
          const r = s.questionResults.find((x) => x.question === q.question);
          return r ? String(r.earned) : '';
        }),
      },
    ]),
  );
}

/**
 * Open-ended score entry: the teacher enters each student's score per
 * question. Scores are always entered by the teacher; AI suggestions (later
 * phase) will never become final grades on their own. In a MIXED exam the
 * attendance comes from the optical matching and the multiple-choice part is
 * already graded; only the open questions are entered here.
 */
export function OpenScoresStep({ exam, onBack, onNext }: StepProps) {
  const mixed = exam.evaluationType === 'MIXED';
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [entries, setEntries] = useState<Record<string, Entry>>(() => initialEntries(exam));
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState<'draft' | 'final' | null>(null);
  const questions = exam.openQuestions;

  const parse = (v: string) => parseDecimal(v);
  const cellInvalid = (v: string, max: number) => {
    const n = parse(v);
    return n !== null && (!Number.isFinite(n) || n < 0 || n > max);
  };

  const stats = useMemo(() => {
    let invalid = 0;
    let missing = 0;
    for (const e of Object.values(entries)) {
      if (!e.attended) continue;
      e.scores.forEach((v, i) => {
        if (cellInvalid(v, questions[i].maxScore)) invalid++;
        else if (parse(v) === null) missing++;
      });
    }
    return { invalid, missing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);

  const setScore = (id: string, i: number, value: string) => {
    setDirty(true);
    setEntries((all) => ({ ...all, [id]: { ...all[id], scores: all[id].scores.map((s, j) => (j === i ? value : s)) } }));
  };
  const setAttended = (id: string, attended: boolean) => {
    setDirty(true);
    setEntries((all) => ({ ...all, [id]: { ...all[id], attended } }));
  };

  const save = async (complete: boolean) => {
    setSaving(complete ? 'final' : 'draft');
    try {
      const payload = Object.entries(entries).map(([studentId, e]) => ({
        studentId,
        attended: e.attended,
        scores: e.attended ? e.scores.map(parse) : [],
      }));
      const updated = await examService.saveOpenScores(exam._id, payload, complete);
      cache.setExam(updated);
      setEntries(initialEntries(updated));
      setDirty(false);
      if (complete) onNext();
      else toast.success('Puanlar kaydedildi.');
    } catch (e) {
      toast.error('Puanlar kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const term = search.trim().toLocaleLowerCase('tr-TR');
  const students = exam.studentResults.filter((s) => !term || s.studentNumber.includes(term) || s.fullName.toLocaleLowerCase('tr-TR').includes(term));

  return (
    <>
      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 sm:flex-row sm:items-center">
          <TextField aria-label="Öğrenci ara" placeholder="Öğrenci no veya ad ile ara" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="sm:max-w-sm sm:flex-1" />
          <ButtonLink size="sm" variant="secondary" to={`/sinavlar/${exam._id}/acik-uclu-puanlama`}>Puanlama Anahtarı ve Cevaplar</ButtonLink>
          <p className="text-sm text-muted sm:ml-auto">
            {stats.missing > 0 ? `${stats.missing} puan girilmedi` : 'Tüm puanlar girildi'}
            {stats.invalid > 0 && <span className="text-danger"> · {stats.invalid} geçersiz puan</span>}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead className="bg-page/70">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold tracking-wide text-muted uppercase">Öğrenci</th>
                <th className="px-2 py-3 text-center text-xs font-semibold text-muted uppercase">Girdi</th>
                {mixed && <th className="px-2 py-3 text-center text-xs font-semibold text-muted uppercase">Çoktan seçmeli</th>}
                {questions.map((q) => (
                  <th key={q.question} className="px-1 py-3 text-center text-xs font-semibold text-muted">
                    S{q.question}
                    <span className="block font-normal">/{formatScore(q.maxScore)}</span>
                  </th>
                ))}
                <th className="px-4 py-3 text-right text-xs font-semibold tracking-wide text-muted uppercase">Toplam</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {students.map((s) => {
                const e = entries[s._id];
                const values = e.scores.map(parse);
                const total = values.every((v) => v !== null && Number.isFinite(v)) ? values.reduce((a, b) => a! + b!, 0)! : null;
                return (
                  <tr key={s._id} className={cn(!e.attended && 'bg-page/60 text-muted')}>
                    <td className="px-4 py-2">
                      <span className="block font-medium text-ink tabular-nums">{s.studentNumber}</span>
                      <span className="text-xs">{s.fullName}</span>
                    </td>
                    <td className="px-2 py-2 text-center">
                      <input type="checkbox" aria-label={`${s.fullName} sınava girdi`} className="size-4 accent-ink" checked={e.attended} disabled={mixed} title={mixed ? 'Karma sınavda katılım optik eşleştirmeden gelir.' : undefined} onChange={(ev) => setAttended(s._id, ev.target.checked)} />
                    </td>
                    {mixed && (
                      <td className="px-2 py-2 text-center tabular-nums">
                        {e.attended ? formatScore(Math.round(s.questionResults.filter((r) => r.status !== 'SCORED').reduce((a, r) => a + r.earned, 0) * 100) / 100) : '—'}
                      </td>
                    )}
                    {questions.map((q, i) => (
                      <td key={q.question} className="px-1 py-2 text-center">
                        <input
                          inputMode="decimal"
                          disabled={!e.attended}
                          aria-label={`${s.studentNumber} Soru ${q.question}`}
                          value={e.attended ? e.scores[i] : ''}
                          onChange={(ev) => isNumericDraft(ev.target.value) && setScore(s._id, i, ev.target.value)}
                          className={cn(
                            'h-8 w-16 rounded-md border px-1 text-center text-sm tabular-nums disabled:bg-transparent',
                            cellInvalid(e.scores[i], q.maxScore) ? 'border-danger bg-danger-soft' : 'border-line',
                          )}
                        />
                      </td>
                    ))}
                    <td className="px-4 py-2 text-right font-semibold text-ink tabular-nums">{e.attended ? formatScore(total !== null ? Math.round(total * 100) / 100 : null) : 'Girmedi'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <StepFooter
        onBack={onBack}
        onNext={() => save(true)}
        nextDisabled={stats.invalid > 0 || stats.missing > 0 || saving === 'draft'}
        nextLoading={saving === 'final'}
        hint={stats.missing > 0 ? 'Devam etmek için sınava giren tüm öğrencilerin puanlarını girin. Ara kayıt için "Kaydet"i kullanabilirsiniz.' : undefined}
        extra={
          <Button variant="secondary" icon={<Save className="size-4" />} loading={saving === 'draft'} disabled={stats.invalid > 0 || !dirty || saving === 'final'} onClick={() => save(false)}>
            Kaydet
          </Button>
        }
      />
    </>
  );
}
