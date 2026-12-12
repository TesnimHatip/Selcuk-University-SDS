import { CloudDownload, Link2, Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button, ButtonLink, IconButton } from '../../../components/ui/Button';
import { Card, CardHeader } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { EmptyState } from '../../../components/ui/States';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { examService, useExamCache, type OutcomePayload } from '../../../services/examService';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

interface Row extends OutcomePayload {
  key: string;
}

let counter = 0;
const newKey = () => `n${++counter}`;

/** Last step — learning outcomes × questions matrix. */
export function LearningOutcomesStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const questionCount = exam.totalQuestionCount ?? exam.questionCount ?? 0;
  const [definitionVersion, setDefinitionVersion] = useState<number | undefined>(exam.outcomeSource?.version);
  const questions = Array.from({ length: questionCount }, (_, i) => i + 1);
  const [rows, setRows] = useState<Row[]>(() =>
    exam.learningOutcomes.map((o) => ({ key: o._id, _id: o._id, code: o.code, description: o.description, questions: o.questions, externalRef: o.externalRef })),
  );
  const [saving, setSaving] = useState<'draft' | 'final' | null>(null);
  const [externalInfo, setExternalInfo] = useState<string | null>(null);
  const [loadingExternal, setLoadingExternal] = useState(false);

  const update = (key: string, change: Partial<Row>) => setRows((r) => r.map((row) => (row.key === key ? { ...row, ...change } : row)));
  const toggle = (key: string, q: number) =>
    setRows((r) =>
      r.map((row) =>
        row.key === key
          ? { ...row, questions: row.questions.includes(q) ? row.questions.filter((x) => x !== q) : [...row.questions, q].sort((a, b) => a - b) }
          : row,
      ),
    );
  const add = () => setRows((r) => [...r, { key: newKey(), code: `ÖÇ${r.length + 1}`, description: '', questions: [] }]);

  const problems: string[] = [];
  if (rows.length === 0) problems.push('En az bir öğrenme çıktısı ekleyin.');
  rows.forEach((r) => {
    if (!r.code.trim()) problems.push('Her öğrenme çıktısının bir kodu olmalı.');
    if (r.description.trim().length < 3) problems.push(`${r.code || 'Öğrenme çıktısı'}: açıklama en az 3 karakter olmalı.`);
    if (r.questions.length === 0) problems.push(`${r.code || 'Öğrenme çıktısı'}: en az bir soru işaretleyin.`);
  });
  const codes = rows.map((r) => r.code.trim().toLocaleUpperCase('tr-TR'));
  if (new Set(codes).size !== codes.length) problems.push('Öğrenme çıktısı kodları birbirinden farklı olmalı.');
  const unmapped = questions.filter((q) => !rows.some((r) => r.questions.includes(q)));

  const save = async (complete: boolean) => {
    setSaving(complete ? 'final' : 'draft');
    try {
      const payload = rows.map(({ _id, code, description, questions: qs, externalRef }) => ({
        ...(_id && { _id }),
        code: code.trim(),
        description: description.trim(),
        questions: qs,
        ...(externalRef && { externalRef }),
      }));
      const updated = await examService.saveOutcomes(exam._id, payload, complete, definitionVersion);
      cache.setExam(updated);
      setRows(updated.learningOutcomes.map((o) => ({ key: o._id, _id: o._id, code: o.code, description: o.description, questions: o.questions, externalRef: o.externalRef })));
      if (complete) {
        toast.success('Sınav değerlendirmesi kaydedildi.');
        onNext('analysis');
      } else {
        toast.success('Öğrenme çıktıları kaydedildi.');
      }
    } catch (e) {
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const fetchExternal = async () => {
    setLoadingExternal(true);
    try {
      const result = await examService.externalOutcomes(exam._id);
      if (result.available && result.outcomes.length > 0) {
        const existing = new Set(rows.map((r) => r.code.trim().toLocaleUpperCase('tr-TR')));
        const fresh = result.outcomes.filter((o) => !existing.has(o.code.toLocaleUpperCase('tr-TR')));
        setRows((r) => [...r, ...fresh.map((o) => ({ key: newKey(), code: o.code, description: o.description, questions: [], externalRef: o.externalRef }))]);
        setDefinitionVersion(result.definitionVersion);
        toast.success(`${fresh.length} öğrenme çıktısı getirildi.`, `${result.provider ?? 'Bologna'}, sürüm ${result.definitionVersion}. Sınav bu sürümü saklar.`);
      } else {
        setExternalInfo(result.message);
      }
    } catch (e) {
      toast.error('Öğrenme çıktıları getirilemedi.', getErrorMessage(e));
    } finally {
      setLoadingExternal(false);
    }
  };

  const draftAllowed = exam.status !== 'COMPLETED';

  return (
    <>
      <Card>
        <CardHeader
          title="Öğrenme Çıktısı – Soru Matrisi"
          description="Her öğrenme çıktısının hangi sorularla ölçüldüğünü işaretleyin. Bir soru birden fazla öğrenme çıktısını ölçebilir."
          actions={
            <>
              <Button size="sm" variant="secondary" icon={<CloudDownload className="size-4" />} loading={loadingExternal} onClick={fetchExternal}>
                Öğrenme Çıktılarını Getir
              </Button>
              {exam.learningOutcomes.length > 0 && (
                <ButtonLink size="sm" variant="secondary" icon={<Link2 className="size-4" />} to={`/sinavlar/${exam._id}/ogrenme-ciktisi-eslestir`}>
                  Paylar / AI ile Öğrenme Çıktısı Eşleştir
                </ButtonLink>
              )}
              <Button size="sm" icon={<Plus className="size-4" />} onClick={add}>
                Öğrenme Çıktısı Ekle
              </Button>
            </>
          }
        />
        {rows.length === 0 ? (
          <EmptyState
            title="Henüz öğrenme çıktısı yok"
            description='Örneğin: "Programlama temel kavramlarını anlama ve uygulama"'
            action={
              <Button icon={<Plus className="size-4" />} onClick={add}>
                Öğrenme Çıktısı Ekle
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-max min-w-full border-collapse text-sm">
              <thead className="bg-page/70">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 min-w-80 border-b border-line bg-page px-4 py-3 text-left text-xs font-semibold tracking-wide text-muted uppercase">
                    Öğrenme Çıktısı
                  </th>
                  {questions.map((q) => (
                    <th key={q} scope="col" className={cn('border-b border-line px-1 py-3 text-center text-xs font-semibold text-muted', unmapped.includes(q) && 'text-gold-700')}>
                      S{q}
                    </th>
                  ))}
                  <th className="border-b border-line" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="align-top">
                    <td className="sticky left-0 z-10 border-b border-line bg-white px-4 py-3">
                      <div className="flex gap-2">
                        <input
                          aria-label="Öğrenme çıktısı kodu"
                          value={row.code}
                          maxLength={20}
                          onChange={(e) => update(row.key, { code: e.target.value })}
                          className="h-9 w-20 rounded-md border border-line px-2 text-sm font-semibold"
                        />
                        <textarea
                          aria-label="Öğrenme çıktısı açıklaması"
                          value={row.description}
                          maxLength={500}
                          rows={2}
                          placeholder="Programlama temel kavramlarını anlama ve uygulama"
                          onChange={(e) => update(row.key, { description: e.target.value })}
                          className="min-w-56 flex-1 rounded-md border border-line px-2 py-1.5 text-sm"
                        />
                      </div>
                      <p className="mt-1 text-xs text-muted">{row.questions.length} soru</p>
                    </td>
                    {questions.map((q) => {
                      const on = row.questions.includes(q);
                      return (
                        <td key={q} className="border-b border-line px-1 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`${row.code} – Soru ${q}`}
                            checked={on}
                            onChange={() => toggle(row.key, q)}
                            className="size-4 cursor-pointer accent-ink"
                          />
                        </td>
                      );
                    })}
                    <td className="border-b border-line px-2 py-3">
                      <IconButton label="Öğrenme çıktısını sil" tone="danger" onClick={() => setRows((r) => r.filter((x) => x.key !== row.key))}>
                        <Trash2 className="size-4" />
                      </IconButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {rows.length > 0 && unmapped.length > 0 && (
        <p className="mt-3 text-sm text-gold-700">
          Hiçbir öğrenme çıktısına bağlanmamış sorular: {unmapped.join(', ')}. (Zorunlu değil.)
        </p>
      )}
      {problems.length > 0 && (
        <ul className="mt-3 list-inside list-disc text-sm text-muted">
          {[...new Set(problems)].slice(0, 6).map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}

      <StepFooter
        onBack={onBack}
        onNext={() => save(true)}
        nextLabel="Kaydet ve Analizi Gör"
        nextDisabled={problems.length > 0 || saving === 'draft'}
        nextLoading={saving === 'final'}
        extra={
          draftAllowed && (
            <Button variant="secondary" icon={<Save className="size-4" />} loading={saving === 'draft'} disabled={saving === 'final'} onClick={() => save(false)}>
              Taslak Kaydet
            </Button>
          )
        }
      />

      <Dialog
        open={!!externalInfo}
        onClose={() => setExternalInfo(null)}
        title="Öğrenme Çıktılarını Getir"
        footer={
          <Button variant="dark" onClick={() => setExternalInfo(null)}>
            Tamam
          </Button>
        }
      >
        <p className="text-sm text-ink-700">{externalInfo}</p>
      </Dialog>
    </>
  );
}
