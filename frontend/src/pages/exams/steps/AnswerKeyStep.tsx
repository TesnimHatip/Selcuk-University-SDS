import { AlertTriangle, Ban, CheckCircle2, FileSearch, Keyboard, Plus, Save, ScanLine, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button, ButtonLink, IconButton } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '../../../components/ui/FormControls';
import { EmptyState } from '../../../components/ui/States';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { CANCEL_POLICY_LABELS, bookletCodes, distributePoints, formatScore } from '../../../lib/exams';
import { examService, useExamCache, type AnswerKeyPayload } from '../../../services/examService';
import type { CancelPolicy, Exam, OpticalRecord } from '../../../types';
import { Notice } from '../../../components/ui/Notice';
import { CanonicalMapPanel, GenerateBooklets } from '../components/CanonicalMapPanel';
import { AnswerKeyHistory } from '../components/AnswerKeyHistory';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

interface KeyItem {
  accepted: string[];
  points: number;
}

const MAX_BOOKLETS = 26;
const MAX_QUESTIONS = 200;

function initialState(exam: Exam) {
  if (exam.booklets.length > 0 && exam.questionCount && exam.maxScore) {
    return {
      // MIXED: the editable maximum is the multiple-choice part only.
      maxScore: exam.evaluationType === 'MIXED' ? exam.mcMaxScore ?? exam.maxScore : exam.maxScore,
      questionCount: exam.questionCount,
      bookletCount: exam.bookletCount,
      distributeEvenly: exam.distributeEvenly,
      allowMultipleAnswers: exam.allowMultipleAnswers,
      keys: Object.fromEntries(
        exam.booklets.map((b) => [b.code, b.answerKey.map((a) => ({ accepted: a.accepted, points: a.points }))]),
      ) as Record<string, KeyItem[]>,
    };
  }
  // First visit: guess question and booklet counts from the optical records.
  const letters = exam.opticalRecords.map((r) => r.bookletType).filter((b) => /^[A-Z]$/.test(b));
  const highest = letters.reduce((m, l) => Math.max(m, l.charCodeAt(0) - 64), 1);
  return {
    maxScore: 100,
    questionCount: exam.detectedQuestionCount ?? 20,
    bookletCount: Math.min(highest, MAX_BOOKLETS),
    distributeEvenly: true,
    allowMultipleAnswers: false,
    keys: {} as Record<string, KeyItem[]>,
  };
}

/** 2. Cevap Anahtarı — an independent key per booklet (A, B, C, ...); MIXED exams also define their open questions here. */
export function AnswerKeyStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const init = useMemo(() => initialState(exam), [exam]);
  const options = exam.answerOptions;
  const mixed = exam.evaluationType === 'MIXED';
  const [cancelled, setCancelled] = useState<number[]>(exam.cancelledQuestions ?? []);
  const [cancelPolicy, setCancelPolicy] = useState<CancelPolicy>(exam.cancelPolicy ?? 'TAM_PUAN');
  const [cancelInput, setCancelInput] = useState('');
  const [source, setSource] = useState<string | undefined>();
  const [sourceType, setSourceType] = useState<'MANUEL' | 'OPTIK_ADAY' | 'AI_ONAYLI'>('MANUEL');
  const [reason, setReason] = useState('');
  const [openScores, setOpenScores] = useState<number[]>(exam.openQuestions.map((q) => q.maxScore));

  const [maxScore, setMaxScore] = useState<number>(init.maxScore);
  const [questionCount, setQuestionCount] = useState<number>(init.questionCount);
  const [bookletCount, setBookletCount] = useState<number>(init.bookletCount);
  const [distributeEvenly, setDistributeEvenly] = useState(init.distributeEvenly);
  const [allowMultiple, setAllowMultiple] = useState(init.allowMultipleAnswers);
  const [keys, setKeys] = useState<Record<string, KeyItem[]>>(init.keys);
  const [active, setActive] = useState('A');
  const [saving, setSaving] = useState<'draft' | 'next' | null>(null);
  /** The server changed the keys (mapping or generated booklets): show exactly what was saved. */
  const adopt = (updated: Exam) => {
    cache.setExam(updated);
    cache.invalidateMatching();
    const next = initialState(updated);
    setKeys(next.keys);
    setBookletCount(next.bookletCount);
    setCancelled(updated.cancelledQuestions ?? []);
  };
  const [opticalOpen, setOpticalOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const validCounts =
    Number.isInteger(questionCount) && questionCount >= 1 && questionCount <= MAX_QUESTIONS &&
    Number.isInteger(bookletCount) && bookletCount >= 1 && bookletCount <= MAX_BOOKLETS &&
    maxScore >= 1 && maxScore <= 1000;
  const codes = bookletCodes(validCounts ? bookletCount : Math.max(1, Math.min(bookletCount || 1, MAX_BOOKLETS)));
  const qCount = validCounts ? questionCount : 0;
  const evenPoints = useMemo(() => distributePoints(maxScore || 0, qCount), [maxScore, qCount]);
  const activeCode = codes.includes(active) ? active : 'A';

  /** Key of a booklet, sized to the current question count. */
  const keyOf = (code: string): KeyItem[] =>
    Array.from({ length: qCount }, (_, i) => {
      const item = keys[code]?.[i];
      return { accepted: item?.accepted ?? [], points: distributeEvenly ? evenPoints[i] : (item?.points ?? 0) };
    });

  const updateKey = (code: string, index: number, change: Partial<KeyItem>) =>
    setKeys((k) => {
      const list = keyOf(code).map((x) => ({ ...x }));
      list[index] = { ...list[index], ...change };
      return { ...k, [code]: list };
    });

  const toggle = (code: string, index: number, letter: string) => {
    const current = keyOf(code)[index].accepted;
    const accepted = allowMultiple
      ? current.includes(letter)
        ? current.filter((l) => l !== letter)
        : [...current, letter].sort()
      : current.length === 1 && current[0] === letter
        ? []
        : [letter];
    updateKey(code, index, { accepted });
  };

  const fillFromAnswers = (code: string, answers: string[]) =>
    setKeys((k) => ({
      ...k,
      [code]: keyOf(code).map((item, i) => ({
        ...item,
        accepted: options.includes(answers[i] ?? '') ? [answers[i]] : [],
      })),
    }));

  /** Booklet question numbers that are cancelled (canonical numbering follows booklet A). */
  const cancelledIn = (code: string): Set<number> => {
    if (code === 'A' || codes.length === 1) return new Set(cancelled);
    const m = exam.canonicalMap.find((x) => x.booklet === code);
    return m && m.positions.length === qCount ? new Set(cancelled.map((k) => m.positions[k - 1])) : new Set();
  };

  // Validation (mirrors the backend so "İleri" stays disabled until the key is complete)
  const problems = useMemo(() => {
    if (!validCounts) return ['Maksimum puan, soru sayısı ve kitapçık sayısını geçerli değerlerle girin.'];
    const list: string[] = [];
    if (cancelled.some((q) => q > qCount)) list.push('İptal edilen soru numaraları soru sayısından büyük olamaz.');
    if (cancelled.length > 0 && codes.length > 1 && codes.some((c) => c !== 'A' && !exam.canonicalMap.some((m) => m.booklet === c && m.positions.length === qCount)))
      list.push('Soru iptal etmeden önce kitapçık eşlemesini tamamlayıp kaydedin.');
    if (mixed && (openScores.length === 0 || openScores.some((n) => !(n > 0)))) list.push('Karma sınavda en az bir açık uçlu soru ve her soru için 0’dan büyük puan girilmelidir.');
    for (const code of codes) {
      const key = keyOf(code);
      const skip = cancelledIn(code);
      const missing = key.filter((a, i) => a.accepted.length === 0 && !skip.has(i + 1)).length;
      if (missing) list.push(`Kitapçık ${code}: ${missing} sorunun doğru cevabı seçilmedi.`);
      if (!allowMultiple && key.some((a) => a.accepted.length > 1)) list.push(`Kitapçık ${code}: birden fazla doğru şık seçilmiş sorular var.`);
      const total = Math.round(key.reduce((s, a) => s + (a.points || 0), 0) * 100) / 100;
      if (Math.abs(total - maxScore) > 0.01) list.push(`Kitapçık ${code}: puan toplamı ${formatScore(total)}, ${formatScore(maxScore)} olmalı.`);
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, codes.join(), qCount, maxScore, allowMultiple, distributeEvenly, validCounts, cancelled, openScores, mixed, exam.canonicalMap]);

  const saved = useMemo(() => {
    const i = initialState(exam);
    return JSON.stringify([i.maxScore, i.questionCount, i.bookletCount, i.distributeEvenly, i.allowMultipleAnswers, bookletCodes(i.bookletCount).map((c) => (i.keys[c] ?? []).map((k) => [k.accepted, i.distributeEvenly ? 0 : k.points])), exam.cancelledQuestions ?? [], exam.cancelPolicy ?? 'TAM_PUAN', exam.openQuestions.map((q) => q.maxScore)]);
  }, [exam]);
  const dirty = JSON.stringify([maxScore, questionCount, bookletCount, distributeEvenly, allowMultiple, codes.map((c) => keyOf(c).map((k) => [k.accepted, distributeEvenly ? 0 : k.points])), cancelled, cancelPolicy, openScores]) !== saved;
  // Changing an approved key (step already completed) needs a reason (E3); an unchanged one is not saved again.
  const unchanged = exam.completedStep >= 2 && !dirty;
  const reasonRequired = exam.completedStep >= 2 && dirty;

  const payload = (draft: boolean): AnswerKeyPayload => ({
    maxScore,
    questionCount,
    bookletCount,
    distributeEvenly,
    allowMultipleAnswers: allowMultiple,
    booklets: codes.map((code) => ({
      code,
      answerKey: keyOf(code).map((a, i) => ({ question: i + 1, accepted: a.accepted, points: a.points || 0 })),
    })),
    cancelledQuestions: cancelled,
    cancelPolicy,
    source,
    sourceType,
    ...(reasonRequired && reason.trim() && { reason: reason.trim() }),
    draft,
  });

  const save = async (draft: boolean) => {
    if (unchanged) return onNext();
    setSaving(draft ? 'draft' : 'next');
    try {
      // MIXED: open questions first, so the key is saved against the right total.
      if (mixed) await examService.saveOpenQuestions(exam._id, openScores, false);
      const updated = await examService.saveAnswerKey(exam._id, payload(draft));
      cache.setExam(updated);
      cache.invalidateMatching();
      if (draft) toast.success('Taslak kaydedildi.', 'Daha sonra kaldığınız yerden devam edebilirsiniz.');
      else onNext();
    } catch (e) {
      toast.error('Cevap anahtarı kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(null);
    }
  };

  const key = keyOf(activeCode);
  const keyTotal = Math.round(key.reduce((s, a) => s + (a.points || 0), 0) * 100) / 100;
  const bookletComplete = (code: string) => keyOf(code).every((a) => a.accepted.length > 0);

  return (
    <>
      <section aria-labelledby="yontem" className="mb-6">
        <h3 id="yontem" className="mb-3 text-sm font-semibold text-ink">Cevap anahtarını nasıl gireceksiniz?</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <Card className="flex flex-col gap-3 p-4">
            <p className="flex items-center gap-2 font-medium text-ink"><FileSearch className="size-5 text-gold-700" /> Soru kitapçığından</p>
            <p className="flex-1 text-sm text-muted">{exam.files.question ? 'Kalın, vurgulu veya “Cevap: B” diye yazılmış şıklar okunur; siz onaylarsınız.' : 'Önce 1. adımda soru kitapçığını PDF veya Word olarak yükleyin.'}</p>
            <ButtonLink size="sm" variant={exam.files.question ? 'primary' : 'secondary'} to={exam.files.question ? `/sinavlar/${exam._id}/cevap-anahtari-kontrolu` : `/sinavlar/${exam._id}?adim=1`}>{exam.files.question ? 'Belgeden Oku' : 'Kitapçığı Yükle'}</ButtonLink>
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <p className="flex items-center gap-2 font-medium text-ink"><ScanLine className="size-5 text-gold-700" /> Optik anahtar kaydından</p>
            <p className="flex-1 text-sm text-muted">{exam.answerKeyCandidates.length ? `Dosyada ${exam.answerKeyCandidates.length} cevap anahtarı satırı bulundu.` : 'Optik dosyadaki bir kaydı cevap anahtarı olarak seçin.'}</p>
            <div className="flex flex-wrap gap-2">
              {exam.answerKeyCandidates.map((c) => {
                const code = c.bookletType && codes.includes(c.bookletType) ? c.bookletType : activeCode;
                return (
                  <Button key={c.lineNumber} size="sm" disabled={!validCounts || (!!c.bookletType && !codes.includes(c.bookletType))} title={`${c.lineNumber}. satır: ${c.answers.map((a) => a || '·').join('')}`} onClick={() => {
                    fillFromAnswers(code, c.answers);
                    setActive(code);
                    setSource('optik dosyadaki cevap anahtarı satırı');
                    setSourceType('OPTIK_ADAY');
                    toast.info(`Kitapçık ${code} anahtarı ${c.lineNumber}. satırdan dolduruldu.`, 'Kontrol edip kaydedin.');
                  }}>Kitapçık {c.bookletType || code} satırını kullan</Button>
                );
              })}
              <Button size="sm" variant="secondary" disabled={exam.opticalRecords.length === 0} onClick={() => setOpticalOpen(true)}>Kayıt Seç</Button>
            </div>
          </Card>
          <Card className="flex flex-col gap-3 p-4">
            <p className="flex items-center gap-2 font-medium text-ink"><Keyboard className="size-5 text-gold-700" /> Elle</p>
            <p className="flex-1 text-sm text-muted">Aşağıdaki tabloda şıkları işaretleyin veya cevapları tek satırda yazın.</p>
            <Button size="sm" variant="secondary" className="self-start" onClick={() => setManualOpen(true)}>Tek Satırda Yaz</Button>
          </Card>
        </div>
      </section>
      <Card>
        <CardHeader title="Sınav bilgileri" />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <TextField
            label={mixed ? 'Çoktan seçmeli bölümün puanı' : 'En yüksek puan'}
            type="number"
            min={1}
            max={1000}
            value={Number.isNaN(maxScore) ? '' : maxScore}
            onChange={(e) => setMaxScore(e.target.value === '' ? Number.NaN : Number(e.target.value))}
            error={maxScore >= 1 && maxScore <= 1000 ? undefined : '1 ile 1000 arasında olmalıdır.'}
          />
          <TextField
            label="Soru sayısı"
            type="number"
            min={1}
            max={MAX_QUESTIONS}
            value={Number.isNaN(questionCount) ? '' : questionCount}
            onChange={(e) => setQuestionCount(e.target.value === '' ? Number.NaN : Number(e.target.value))}
            hint={exam.detectedQuestionCount ? `Optik dosyada en fazla ${exam.detectedQuestionCount} cevap okundu.` : undefined}
            error={Number.isInteger(questionCount) && questionCount >= 1 && questionCount <= MAX_QUESTIONS ? undefined : `1 ile ${MAX_QUESTIONS} arasında tam sayı olmalıdır.`}
          />
          <TextField
            label="Kitapçık sayısı"
            type="number"
            min={1}
            max={MAX_BOOKLETS}
            value={Number.isNaN(bookletCount) ? '' : bookletCount}
            onChange={(e) => setBookletCount(e.target.value === '' ? Number.NaN : Number(e.target.value))}
            hint={validCounts ? `Kitapçıklar: ${codes.join(', ')}` : undefined}
            error={Number.isInteger(bookletCount) && bookletCount >= 1 && bookletCount <= MAX_BOOKLETS ? undefined : `1 ile ${MAX_BOOKLETS} arasında olmalıdır.`}
          />
          <div className="flex flex-col gap-3 sm:col-span-3 sm:flex-row sm:gap-8">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={distributeEvenly} onChange={(e) => setDistributeEvenly(e.target.checked)} />
              <span>
                <span className="block text-sm font-medium text-ink">Puanları eşit dağıt</span>
                <span className="block text-xs text-muted">Kapatırsanız her sorunun puanını ayrı girersiniz.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} />
              <span>
                <span className="block text-sm font-medium text-ink">Birden fazla şıkkı doğru kabul et</span>
                <span className="block text-xs text-muted">Örneğin 7. soruda hem B hem C doğru sayılabilir.</span>
              </span>
            </label>
          </div>
        </CardBody>
      </Card>

      {validCounts && (
        <Card className="mt-6">
          <div role="tablist" aria-label="Kitapçıklar" className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3">
            {codes.map((code) => (
              <button
                key={code}
                role="tab"
                type="button"
                aria-selected={code === activeCode}
                onClick={() => setActive(code)}
                className={cn(
                  '-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap',
                  code === activeCode ? 'border-gold-500 text-ink' : 'border-transparent text-muted hover:text-ink',
                )}
              >
                Kitapçık {code}
                {bookletComplete(code) ? (
                  <CheckCircle2 className="size-4 text-success" aria-label="tamamlandı" />
                ) : (
                  <span className="size-2 rounded-full bg-line-strong" aria-label="eksik" />
                )}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
            <span className="text-sm text-muted">Kitapçık {activeCode} için doğru şıkları işaretleyin.</span>
            <span className={cn('ml-auto text-sm font-medium tabular-nums', Math.abs(keyTotal - maxScore) > 0.01 ? 'text-danger' : 'text-success')}>
              Puan toplamı: {formatScore(keyTotal)} / {formatScore(maxScore)}
            </span>
          </div>

          <div className="grid gap-x-8 gap-y-1 p-5 lg:grid-cols-2">
            {key.map((item, i) => (
              <div key={i} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line/70 py-2 last:border-b-0', cancelledIn(activeCode).has(i + 1) && 'opacity-60')}>
                <span className="w-7 shrink-0 text-sm font-semibold text-ink tabular-nums">{i + 1}.</span>
                {cancelledIn(activeCode).has(i + 1) && <Badge tone="danger"><Ban className="size-3" /> İptal</Badge>}
                <div className="flex gap-1" role="group" aria-label={`Soru ${i + 1} doğru cevap`}>
                  {options.map((letter) => {
                    const on = item.accepted.includes(letter);
                    return (
                      <button
                        key={letter}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggle(activeCode, i, letter)}
                        className={cn(
                          'size-8 rounded-md border text-sm font-semibold transition-colors',
                          on ? 'border-ink bg-ink text-gold-400' : 'border-line bg-white text-ink-700 hover:border-gold-500',
                        )}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
                {item.accepted.length > 1 && <Badge tone="gold">{item.accepted.join(' / ')}</Badge>}
                <span className="ml-auto flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  aria-label={`Soru ${i + 1} puanı`}
                  value={distributeEvenly ? item.points : Number.isNaN(item.points) ? '' : item.points}
                  disabled={distributeEvenly}
                  onChange={(e) => updateKey(activeCode, i, { points: e.target.value === '' ? Number.NaN : Number(e.target.value) })}
                  className="h-8 w-16 rounded-md border border-line px-2 text-right text-sm tabular-nums disabled:bg-page disabled:text-muted"
                />
                <span className="text-xs text-muted">puan</span>
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {validCounts && (
        <Card className="mt-6">
          <CardHeader
            title="İptal edilen sorular"
            description={codes.length > 1 ? 'A kitapçığındaki numarayı yazın; diğer kitapçıklardaki karşılığı eşlemeden bulunur.' : undefined}
          />
          <CardBody className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-1">
              {cancelled.length === 0 && <span className="text-sm text-muted">İptal edilen soru yok.</span>}
              {cancelled.map((q) => (
                <Badge key={q} tone="danger" className="py-1 pr-1">
                  Soru {q}
                  <IconButton label={`Soru ${q} iptalini kaldır`} className="size-5" onClick={() => setCancelled(cancelled.filter((x) => x !== q))}>
                    <Trash2 className="size-3" />
                  </IconButton>
                </Badge>
              ))}
            </div>
            <TextField
              aria-label="İptal edilecek soru"
              containerClassName="w-28"
              type="number"
              min={1}
              max={qCount}
              placeholder="Soru no"
              value={cancelInput}
              onChange={(e) => setCancelInput(e.target.value)}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="size-4" />}
              disabled={!(Number(cancelInput) >= 1 && Number(cancelInput) <= qCount) || cancelled.includes(Number(cancelInput))}
              onClick={() => {
                setCancelled([...cancelled, Number(cancelInput)].sort((a, b) => a - b));
                setCancelInput('');
              }}
            >
              Ekle
            </Button>
            <SelectField label="İptal soru kuralı" value={cancelPolicy} onChange={(e) => setCancelPolicy(e.target.value as CancelPolicy)} containerClassName="min-w-72 flex-1">
              {(Object.keys(CANCEL_POLICY_LABELS) as CancelPolicy[]).map((p) => <option key={p} value={p}>{CANCEL_POLICY_LABELS[p]}</option>)}
            </SelectField>
          </CardBody>
        </Card>
      )}

      {mixed && (
        <Card className="mt-6">
          <CardHeader
            title="Açık uçlu sorular"
            description={`Açık uçlu sorular çoktan seçmeli sorulardan sonra numaralanır (${qCount + 1}. sorudan başlar). Toplam sınav puanı = ${formatScore(maxScore)} + ${formatScore(openScores.reduce((s, n) => s + (n || 0), 0))}.`}
          />
          <CardBody className="space-y-2">
            {openScores.map((score, i) => (
              <div key={i} className="flex items-center gap-3">
                <span className="w-24 text-sm font-semibold text-ink">Soru {qCount + i + 1}</span>
                <TextField aria-label={`Açık uçlu soru ${i + 1} puanı`} containerClassName="w-32" type="number" min={0} value={Number.isNaN(score) ? '' : score} onChange={(e) => setOpenScores(openScores.map((x, j) => (j === i ? (e.target.value === '' ? Number.NaN : Number(e.target.value)) : x)))} />
                <span className="text-xs text-muted">puan</span>
                <IconButton label="Soruyu kaldır" tone="danger" onClick={() => setOpenScores(openScores.filter((_, j) => j !== i))}>
                  <Trash2 className="size-4" />
                </IconButton>
              </div>
            ))}
            <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} onClick={() => setOpenScores([...openScores, 10])}>Açık Uçlu Soru Ekle</Button>
          </CardBody>
        </Card>
      )}

      {bookletCount > 1 && validCounts && (
        exam.questionCount === questionCount && exam.booklets.some((b) => b.code === 'A') ? (
          <CanonicalMapPanel exam={exam} bookletCount={bookletCount} onSaved={adopt} />
        ) : (
          <Notice className="mt-6">Kitapçık eşlemesi, A kitapçığının anahtarı kaydedildikten sonra açılır. “Taslak Kaydet” yeterlidir; diğer anahtarlar eşlemeden oluşturulabilir.</Notice>
        )
      )}
      <GenerateBooklets exam={exam} onSaved={adopt} />

      <Card className="mt-6">
        <CardBody className="flex flex-wrap items-end gap-3">
          {reasonRequired && (
            <TextField
              containerClassName="min-w-72 flex-1"
              label="Değişiklik gerekçesi"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              hint="Onaylanmış anahtar değişirse önceki sürüm ve gerekçe saklanır."
            />
          )}
          <AnswerKeyHistory examId={exam._id} />
        </CardBody>
      </Card>

      {problems.length > 0 && (
        <div className="mt-4 rounded-lg border border-gold-200 bg-gold-50 p-4 text-sm text-ink-700">
          <p className="mb-1 flex items-center gap-2 font-medium text-ink">
            <AlertTriangle className="size-4 text-gold-700" /> Devam etmeden önce tamamlanması gerekenler
          </p>
          <ul className="list-inside list-disc space-y-0.5">
            {problems.slice(0, 8).map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <StepFooter
        onBack={onBack}
        onNext={() => save(false)}
        nextDisabled={problems.length > 0 || saving === 'draft' || (reasonRequired && reason.trim().length < 3)}
        nextLoading={saving === 'next'}
        hint={reasonRequired ? 'Değişiklikler kaydedildiğinde bütün puanlar yeniden hesaplanır.' : undefined}
        extra={
          exam.completedStep < 2 && (
            <Button variant="secondary" icon={<Save className="size-4" />} onClick={() => save(true)} loading={saving === 'draft'} disabled={!validCounts || saving === 'next'}>
              Taslak Kaydet
            </Button>
          )
        }
      />

      <OpticalPickerDialog
        open={opticalOpen}
        onClose={() => setOpticalOpen(false)}
        records={exam.opticalRecords}
        booklet={activeCode}
        singleBooklet={codes.length === 1}
        onPick={(r) => {
          fillFromAnswers(activeCode, r.answers);
          setSource(`optik kayıt satır ${r.lineNumber}`);
          setOpticalOpen(false);
          toast.info(`Kitapçık ${activeCode} cevapları ${r.studentNumber} numaralı kayıttan alındı.`, 'Gerekirse soruları tek tek düzeltebilirsiniz.');
        }}
      />
      <ManualEntryDialog
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        booklet={activeCode}
        questionCount={qCount}
        options={options}
        onApply={(answers) => {
          fillFromAnswers(activeCode, answers);
          setManualOpen(false);
        }}
      />
    </>
  );
}

function OpticalPickerDialog({
  open,
  onClose,
  records,
  booklet,
  singleBooklet,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  records: OpticalRecord[];
  booklet: string;
  singleBooklet: boolean;
  onPick: (r: OpticalRecord) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLocaleLowerCase('tr-TR');
  const list = records
    .filter((r) => singleBooklet || r.bookletType === booklet)
    .filter((r) => !term || r.studentNumber.includes(term) || r.studentName.toLocaleLowerCase('tr-TR').includes(term))
    .slice(0, 100);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Optik kayıt seç (kitapçık ${booklet})`}
      description="Cevap anahtarı olarak kullanılacak optik kaydı seçin."
    >
      <TextField aria-label="Kayıt ara" placeholder="Öğrenci no veya ad ile ara" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-3 max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {list.length === 0 && <EmptyState title="Kayıt bulunamadı" description={`Kitapçık türü ${booklet} olan optik kayıt yok.`} />}
        {list.map((r) => (
          <button key={r._id} type="button" onClick={() => onPick(r)} className="flex w-full flex-col gap-1 px-4 py-3 text-left hover:bg-gold-50">
            <span className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold text-ink tabular-nums">{r.studentNumber}</span>
              <span className="text-ink-700">{r.studentName || '—'}</span>
              <Badge>Kitapçık {r.bookletType || '?'}</Badge>
              <span className="text-xs text-muted">Satır {r.lineNumber}</span>
            </span>
            <span className="font-mono text-xs tracking-wider text-muted">{r.answers.map((a) => a || '·').join('')}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function ManualEntryDialog({
  open,
  onClose,
  booklet,
  questionCount,
  options,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  booklet: string;
  questionCount: number;
  options: string[];
  onApply: (answers: string[]) => void;
}) {
  const [text, setText] = useState('');
  const letters = Array.from(text.toUpperCase().replace(/\s+/g, ''));
  const invalid = letters.filter((l) => !options.includes(l) && l !== '-' && l !== '.');

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Cevapları yaz (kitapçık ${booklet})`}
      description={`Doğru şıkları soru sırasıyla yazın (${options.join(', ')}). Boş bırakmak için - kullanın.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            variant="dark"
            disabled={letters.length === 0 || invalid.length > 0}
            onClick={() => {
              onApply(letters.map((l) => (options.includes(l) ? l : '')));
              setText('');
            }}
          >
            Uygula
          </Button>
        </>
      }
    >
      <TextAreaField
        label="Cevaplar"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="ABCDA CEDBA ..."
        className="font-mono tracking-wider"
        hint={`${letters.length} / ${questionCount} soru`}
        error={invalid.length > 0 ? `Geçersiz karakter: ${[...new Set(invalid)].join(' ')}` : letters.length > questionCount ? `Soru sayısından (${questionCount}) fazla cevap girildi; fazlası yok sayılır.` : undefined}
      />
    </Dialog>
  );
}
