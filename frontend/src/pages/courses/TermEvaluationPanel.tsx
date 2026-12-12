import { CheckCircle2, Gift, Scale } from 'lucide-react';
import { useState } from 'react';
import { PlanEditor, PlanSummary, draftOf, planBody, planProblems, type PlanDraft } from '../../components/PlanEditor';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { Notice } from '../../components/ui/Notice';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { EXAM_LABELS, formatScore } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import { courseService, useCourseMutation, useCoursePolicy, useTermEvaluation } from '../../services/courseService';
import type { TermStudentResult } from '../../types';

/** Student rows; opening one explains how the term score was formed. */
function ResultsTable({ results, provisional, onBonus }: { results: TermStudentResult[]; provisional?: boolean; onBonus?: (r: TermStudentResult) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const first = results[0];
  const groups = first?.groups ?? [];
  const bonus = results.some((r) => (r.bonus ?? 0) > 0) || !!onBonus;
  return (
    <Table>
      <THead>
        <TR>
          <TH>Öğrenci</TH>
          {first?.components.map((c) => <TH key={c.examType}>{EXAM_LABELS[c.examType]}</TH>)}
          {groups.map((g) => <TH key={g.code}>{g.label}</TH>)}
          {bonus && <TH>Bonus</TH>}
          <TH>Dönem notu</TH>
          <TH>Harf</TH>
          <TH><span className="sr-only">İşlem</span></TH>
        </TR>
      </THead>
      <TBody>
        {results.map((r) => (
          <FragmentRow key={r.studentNumber} r={r} open={open === r.studentNumber} onToggle={() => setOpen(open === r.studentNumber ? null : r.studentNumber)} bonus={bonus} provisional={provisional} onBonus={onBonus} />
        ))}
      </TBody>
    </Table>
  );
}

function FragmentRow({ r, open, onToggle, bonus, provisional, onBonus }: { r: TermStudentResult; open: boolean; onToggle: () => void; bonus: boolean; provisional?: boolean; onBonus?: (r: TermStudentResult) => void }) {
  const columns = 4 + r.components.length + (r.groups?.length ?? 0) + (bonus ? 1 : 0);
  return (
    <>
      <TR>
        <TD><span className="font-medium text-ink">{r.fullName}</span><span className="block text-xs text-muted tabular-nums">{r.studentNumber}</span></TD>
        {r.components.map((c) => <TD key={c.examType} className="tabular-nums">{formatScore(c.score)}</TD>)}
        {r.groups?.map((g) => <TD key={g.code} className="tabular-nums">{formatScore(g.score)}</TD>)}
        {bonus && <TD className="tabular-nums">{r.bonus ? `+${formatScore(r.bonus)}` : '—'}</TD>}
        <TD className="font-semibold text-ink tabular-nums">{formatScore(r.termScore)}</TD>
        <TD>{provisional ? <Badge>Geçici</Badge> : <Badge tone={r.passed ? 'success' : 'danger'}>{r.letter ?? '—'} {r.passed ? 'Geçti' : 'Kaldı'}</Badge>}</TD>
        <TD>
          <div className="flex justify-end gap-1">
            {onBonus && <Button size="sm" variant="ghost" icon={<Gift className="size-4" />} onClick={() => onBonus(r)}>Bonus</Button>}
            <Button size="sm" variant="ghost" aria-expanded={open} onClick={onToggle}>{open ? 'Kapat' : 'Hesap'}</Button>
          </div>
        </TD>
      </TR>
      {open && (
        <tr className="bg-page/60">
          <td colSpan={columns} className="px-4 py-3 text-sm text-ink-700">
            <ul className="space-y-1">
              {r.components.map((c) => <li key={c.examType}>{EXAM_LABELS[c.examType]}: {formatScore(c.score ?? 0)} puan dönem notuna {formatScore(c.contribution ?? Math.round(((c.score ?? 0) * c.weight) / 100 * 100) / 100)} puan katar{c.note ? ` (${c.note.toLocaleLowerCase('tr-TR')})` : ''}.</li>)}
              {r.weightedScore !== undefined && r.weightedScore !== null && <li className="font-medium text-ink">Ağırlıklı not: {formatScore(r.weightedScore)}{r.bonus ? `, bonus ile ${formatScore(r.termScore)}` : ''}</li>}
              {r.notes.filter((n) => n.startsWith('Bonus') || n.startsWith('Final/')).map((n) => <li key={n}>{n}</li>)}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

export function TermEvaluationPanel({ courseId, responsible, writable }: { courseId: string; responsible: boolean; writable: boolean }) {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useTermEvaluation(courseId);
  const policyQuery = useCoursePolicy(courseId);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const [note, setNote] = useState('');
  const [bonus, setBonus] = useState<{ row: TermStudentResult; points: number; reason: string } | null>(null);
  const finalize = useCourseMutation(() => courseService.finalizeTermEvaluation(courseId, reason.trim() || undefined));
  const savePlan = useCourseMutation(() => courseService.savePolicy(courseId, { ...planBody(plan!), note: note.trim() || undefined }));
  const saveBonus = useCourseMutation(() => courseService.setTermBonus(courseId, { studentNumber: bonus!.row.studentNumber, points: bonus!.points, reason: bonus!.reason.trim() }));

  if (isLoading) return <LoadingState />;
  if (error || !data) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>;
  const p = data.preview.policy;
  const canEdit = responsible && writable;
  const letters = data.preview.letterDistribution.filter((l) => l.count > 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="order-2 min-w-0 space-y-6">
        {data.preview.preliminary && (
          <Notice tone="warning" title="Henüz kesinleştirilemez">Eksik bileşen 0 sayıldığı için notlar geçicidir.<ul className="mt-1 list-inside list-disc">{data.preview.issues.map((i) => <li key={i}>{i}</li>)}</ul></Notice>
        )}
        {!data.preview.preliminary && data.preview.issues.map((i) => <Notice key={i} tone="warning">{i}</Notice>)}
        {data.finalized && (
          <Card>
            <CardHeader title="Kesinleşmiş dönem notları" description={`${fullName(data.finalized.finalizedBy)}, ${formatDateTime(data.finalized.finalizedAt)}${data.finalized.origin === 'DONEM_ARSIVI' ? ' (dönem arşivlenirken)' : ''}`} actions={<Badge tone="success"><CheckCircle2 className="size-3.5" /> Kesinleşti</Badge>} />
            {data.stale && <Notice tone="warning" className="m-4" title="Sonradan değişiklik yapıldı">Kesinleşmiş notlar kendiliğinden değişmez. Gerekirse nedenini yazarak yeniden kesinleştirin.</Notice>}
            <ResultsTable results={data.finalized.results} />
          </Card>
        )}
        {(!data.finalized || data.stale) && (
          <Card>
            <CardHeader
              title={data.finalized ? 'Güncel hesaplama' : 'Dönem notları'}
              description={letters.length && !data.preview.preliminary ? letters.map((l) => `${l.letter}: ${l.count}`).join(', ') : undefined}
              actions={canEdit && <Button disabled={!data.preview.ready} onClick={() => { setReason(''); setConfirm(true); }}>{data.finalized ? 'Yeniden Kesinleştir' : 'Notları Kesinleştir'}</Button>}
            />
            {data.preview.results.length ? (
              <ResultsTable results={data.preview.results} provisional={data.preview.preliminary} onBonus={writable && p.bonusRule?.enabled ? (row) => setBonus({ row, points: row.bonus ?? 0, reason: '' }) : undefined} />
            ) : (
              <EmptyState title="Henüz öğrenci sonucu yok" description="Sınavlar tamamlandıkça dönem notu burada hesaplanır." />
            )}
          </Card>
        )}
      </div>

      <section className="order-1" aria-label="Değerlendirme planı">
        <Card>
          <CardHeader title="Değerlendirme planı" actions={canEdit && <Button size="sm" variant="secondary" icon={<Scale className="size-4" />} onClick={() => { setPlan(draftOf(p)); setNote(''); }}>Düzenle</Button>} />
          <CardBody className="grid gap-x-10 gap-y-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <PlanSummary plan={p} />
            <div className="space-y-3">
            <dl className="space-y-1 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Geçme notu</dt><dd className="text-ink">{p.passingScore}</dd></div>
              {p.minFinalScore !== null && <div className="flex justify-between"><dt className="text-muted">Final alt sınırı</dt><dd className="text-ink">{p.minFinalScore}</dd></div>}
              <div className="flex justify-between"><dt className="text-muted">Bütünleme</dt><dd className="text-ink">{p.makeupReplacesFinal ? 'Finalin yerine geçer' : 'Finalin yerine geçmez'}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Kaynak</dt><dd className="text-ink">{p.ders ? `Ders planı, sürüm ${p.ders.version}` : 'Fakülte kuralı'}</dd></div>
            </dl>
            <details className="text-sm"><summary className="cursor-pointer text-ink-700">Harf notu aralıkları</summary><ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">{p.letterGrades.map((l) => <li key={l.letter} className="flex justify-between"><span className="font-medium text-ink">{l.letter}</span><span className="text-muted tabular-nums">{l.minScore} ve üstü</span></li>)}</ul></details>
            {!!policyQuery.data?.history.length && <details className="text-sm"><summary className="cursor-pointer text-ink-700">Plan geçmişi</summary><ul className="mt-2 space-y-1 text-muted">{policyQuery.data.history.map((h) => <li key={h._id}>Sürüm {h.version}, {h.createdBy ? `${fullName(h.createdBy)}, ` : ''}{formatDateTime(h.createdAt)}{h.note ? `: ${h.note}` : ''}</li>)}</ul></details>}
            </div>
          </CardBody>
        </Card>
      </section>

      <Dialog
        open={!!plan}
        onClose={() => setPlan(null)}
        size="lg"
        title="Değerlendirme planı"
        description="Yeni plan yeni sürüm olur; kesinleşmiş dönem notları değişmez."
        busy={savePlan.isPending}
        footer={<><Button variant="secondary" onClick={() => setPlan(null)}>Vazgeç</Button><Button loading={savePlan.isPending} disabled={!plan || planProblems(plan).length > 0} onClick={async () => {
          try {
            await savePlan.mutateAsync(undefined);
            toast.success('Değerlendirme planı kaydedildi.');
            setPlan(null);
          } catch (e) {
            toast.error('Plan kaydedilemedi.', getErrorMessage(e));
          }
        }}>Kaydet</Button></>}
      >
        {plan && <div className="space-y-5"><PlanEditor value={plan} onChange={setPlan} /><TextAreaField label="Değişiklik notu (isteğe bağlı)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></div>}
      </Dialog>

      <Dialog
        open={!!bonus}
        onClose={() => setBonus(null)}
        size="sm"
        title="Dönem bonusu"
        description={bonus ? `${bonus.row.fullName} (${bonus.row.studentNumber})` : undefined}
        busy={saveBonus.isPending}
        footer={<><Button variant="secondary" onClick={() => setBonus(null)}>Vazgeç</Button><Button loading={saveBonus.isPending} disabled={!bonus || !Number.isFinite(bonus.points) || bonus.points < 0 || bonus.points > (p.bonusRule?.maxPoints ?? 0) || bonus.reason.trim().length < 3} onClick={async () => {
          try {
            await saveBonus.mutateAsync(undefined);
            toast.success('Bonus kaydedildi.');
            setBonus(null);
          } catch (e) {
            toast.error('Bonus kaydedilemedi.', getErrorMessage(e));
          }
        }}>Kaydet</Button></>}
      >
        {bonus && (
          <div className="space-y-4">
            <NumberField label="Bonus puanı" hint={`En fazla ${p.bonusRule?.maxPoints} puan. 0 yazarsanız bonus kaldırılır.`} rules={{ label: 'Bonus', required: true, min: 0, max: p.bonusRule?.maxPoints ?? 0 }} value={bonus.points} onValueChange={(v) => setBonus({ ...bonus, points: v ?? Number.NaN })} />
            <TextField label="Gerekçe" required value={bonus.reason} maxLength={300} onChange={(e) => setBonus({ ...bonus, reason: e.target.value })} />
          </div>
        )}
      </Dialog>

      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        size="sm"
        title={data.finalized ? 'Notları yeniden kesinleştir' : 'Notları kesinleştir'}
        busy={finalize.isPending}
        footer={<><Button variant="secondary" onClick={() => setConfirm(false)}>Vazgeç</Button><Button loading={finalize.isPending} disabled={!!data.finalized && reason.trim().length < 3} onClick={async () => {
          try {
            await finalize.mutateAsync(undefined);
            toast.success('Dönem notları kesinleştirildi.');
            setConfirm(false);
          } catch (e) {
            toast.error('Kesinleştirilemedi.', getErrorMessage(e));
          }
        }}>Kesinleştir</Button></>}
      >
        <p className="text-sm text-ink-700">{data.preview.results.length} öğrencinin notu bugünkü değerleriyle sabitlenir. Sonraki plan veya not değişiklikleri kesinleşmiş sonucu değiştirmez.</p>
        {data.finalized && <TextAreaField label="Gerekçe" required value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />}
      </Dialog>
    </div>
  );
}
