import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Save, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { SelectField, TextAreaField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { isNumericDraft, parseDecimal } from '../../lib/number';
import { examPath } from '../../lib/exams';
import { examKeys, useExam } from '../../services/examService';
import { p4, p4Keys, useAiStatus } from '../../services/phase4Service';
import type { ScoreSuggestion } from '../../types/phase4';
import { AiStatusNotice, fmtCell } from './common';

/** /sinavlar/:examId/acik-uclu-puanlama — rubric, student answers and "AI Puan Önerisi". */
export function OpenScoringPage() {
  const { examId = '' } = useParams();
  const toast = useToast();
  const qc = useQueryClient();
  const exam = useExam(examId);
  const ai = useAiStatus();
  const [question, setQuestion] = useState<number | null>(null);
  const [rubric, setRubric] = useState('');
  const [qText, setQText] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const oq = exam.data?.openQuestions ?? [];
  const current = oq.find((q) => q.question === question) ?? null;
  useEffect(() => {
    if (!question && oq.length) setQuestion(oq[0].question);
  }, [oq.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setRubric(current?.rubric ?? '');
    setQText(current?.text ?? exam.data?.questions?.find((x) => x.question === question)?.text ?? '');
  }, [question, current?.rubric]); // eslint-disable-line react-hooks/exhaustive-deps

  const data = useQuery({ queryKey: p4Keys.answers(examId, question ?? 0), queryFn: () => p4.answers(examId, question!), enabled: !!question });
  useEffect(() => {
    if (data.data) setDrafts(Object.fromEntries(data.data.answers.map((a) => [a.student, a.text])));
  }, [data.data]);

  if (exam.isLoading) return <LoadingState />;
  if (exam.error || !exam.data) return <Card><ErrorState error={exam.error} /></Card>;
  const e = exam.data;
  const writable = e.access?.writable !== false;
  const students = e.studentResults.filter((s) => s.attended || e.evaluationType === 'OPEN_ENDED');
  const scoreOf = (sid: string) => e.studentResults.find((s) => s._id === sid)?.questionResults.find((r) => r.question === question && r.status === 'SCORED')?.earned ?? null;
  const pendingOf = (sid: string): ScoreSuggestion | undefined => data.data?.suggestions.find((s) => s.student === sid && s.status === 'BEKLIYOR');
  const lastOf = (sid: string): ScoreSuggestion | undefined => data.data?.suggestions.find((s) => s.student === sid && s.status !== 'BEKLIYOR');
  const refresh = () => qc.invalidateQueries({ queryKey: p4Keys.answers(examId, question ?? 0) });

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      refresh();
    } catch (err) {
      toast.error('İşlem yapılamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: e.course.courseCode, to: `/dersler/${e.course._id}` }, { label: e.label, to: examPath(examId) }, { label: 'Açık Uçlu Puanlama' }]}
        title="Açık Uçlu Puanlama ve AI Puan Önerisi"
        description="Yapay zekâ önerileri siz kabul edene kadar nota yansımaz."
        actions={<ButtonLink to={examPath(examId)} variant="secondary">Sınava Dön</ButtonLink>}
      />
      {oq.length === 0 ? (
        <Card><EmptyState title="Açık uçlu soru tanımlı değil" /></Card>
      ) : (
        <div className="space-y-4">
          <AiStatusNotice needStudentData />
          <Card>
            <CardBody className="grid gap-4 lg:grid-cols-[14rem_1fr]">
              <SelectField label="Soru" value={question ?? ''} onChange={(ev) => setQuestion(Number(ev.target.value))}>
                {oq.map((q) => <option key={q.question} value={q.question}>Soru {q.question} ({q.maxScore} puan){q.rubricApproved ? ' ✓' : ''}</option>)}
              </SelectField>
              <div className="grid gap-3">
                <TextAreaField label="Soru metni" rows={2} value={qText} onChange={(ev) => setQText(ev.target.value)} disabled={!writable} />
                <TextAreaField label="Puanlama anahtarı (rubrik)" hint="Kaydettiğinizde onaylanmış sayılır ve yapay zekâ önerileri bu anahtara göre hazırlanır." rows={4} value={rubric} onChange={(ev) => setRubric(ev.target.value)} disabled={!writable} />
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {current?.rubricApproved ? <Badge tone="success">Rubrik onaylı</Badge> : <Badge tone="gold">Rubrik yok</Badge>}
                  <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'rubric'} disabled={!writable || rubric.trim().length < 10} onClick={() => run('rubric', async () => { const r = await p4.saveRubric(examId, question!, rubric, qText); qc.setQueryData(examKeys.detail(examId), r.exam); }, 'Puanlama anahtarı kaydedildi.')}>Rubriği Kaydet</Button>
                </div>
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader
              title="Öğrenci cevapları"
              description="Cevap metinlerini (ör. taranmış kâğıttan aktarılmış) girin. Yapay zekâya ad ve numara gönderilmez."
              actions={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" icon={<Save className="size-4" />} loading={busy === 'answers'} disabled={!writable} onClick={() => run('answers', () => p4.saveAnswers(examId, question!, Object.entries(drafts).map(([studentId, text]) => ({ studentId, text }))), 'Cevaplar kaydedildi.')}>Cevapları Kaydet</Button>
                  <Button icon={<Sparkles className="size-4" />} loading={busy === 'ai'} disabled={!writable || !ai.data?.available || !ai.data.studentAnswerProcessingAllowed || !current?.rubricApproved || !data.data?.answers.length} title={!current?.rubricApproved ? 'Önce rubriği kaydedin.' : ai.data?.reason} onClick={() => run('ai', async () => { const r = await p4.suggestScores(examId, question!); toast.success(r.message); })}>
                    AI Puan Önerisi Al
                  </Button>
                </div>
              }
            />
            <div className="overflow-x-auto">
              <Table>
                <THead><TR><TH>Öğrenci</TH><TH>Cevap</TH><TH>Mevcut puan</TH><TH>Öneri</TH><TH /></TR></THead>
                <TBody>
                  {students.map((s) => {
                    const p = pendingOf(s._id);
                    const last = lastOf(s._id);
                    return (
                      <TR key={s._id}>
                        <TD className="align-top"><p className="tabular-nums">{s.studentNumber}</p><p className="text-xs text-muted">{s.fullName}</p></TD>
                        <TD className="min-w-72 align-top">
                          <textarea aria-label={`${s.studentNumber} cevap`} className="w-full rounded-md border border-line p-2 text-sm" rows={2} value={drafts[s._id] ?? ''} disabled={!writable} onChange={(ev) => setDrafts((d) => ({ ...d, [s._id]: ev.target.value }))} />
                        </TD>
                        <TD className="align-top tabular-nums">{fmtCell(scoreOf(s._id))} / {current?.maxScore}</TD>
                        <TD className="max-w-80 align-top text-sm">
                          {p ? (
                            <>
                              <p><strong className="tabular-nums">{fmtCell(p.suggestedScore)}</strong> / {p.maxScore} {p.needsReview && <Badge tone="gold">İnceleme gerekli</Badge>}</p>
                              <p className="text-xs text-muted">{p.explanation}</p>
                              <p className="text-xs text-subtle">{p.model}</p>
                            </>
                          ) : last ? (
                            <p className="text-xs text-muted">Son öneri {fmtCell(last.suggestedScore)} → {last.status === 'REDDEDILDI' ? 'reddedildi' : `uygulandı (${fmtCell(last.finalScore ?? null)})`}</p>
                          ) : '—'}
                        </TD>
                        <TD className="align-top">
                          {p && writable && (
                            <div className="flex flex-col gap-1">
                              <Button size="sm" variant="success" icon={<Check className="size-4" />} loading={busy === `ok${p._id}`} onClick={() => run(`ok${p._id}`, async () => { const r = await p4.decideScore(examId, p._id, { action: 'KABUL' }); qc.setQueryData(examKeys.detail(examId), r.exam); }, 'Puan uygulandı.')}>Kabul Et</Button>
                              <div className="flex gap-1">
                                <input aria-label="Düzenlenmiş puan" className="h-8 w-16 rounded-md border border-line px-2 text-sm" inputMode="decimal" value={edits[p._id] ?? ''} onChange={(ev) => isNumericDraft(ev.target.value) && setEdits((x) => ({ ...x, [p._id]: ev.target.value }))} />
                                <Button size="sm" variant="secondary" disabled={!edits[p._id]} loading={busy === `ed${p._id}`} onClick={() => run(`ed${p._id}`, async () => { const r = await p4.decideScore(examId, p._id, { action: 'DUZENLE', score: parseDecimal(edits[p._id]) ?? Number.NaN }); qc.setQueryData(examKeys.detail(examId), r.exam); }, 'Düzenlenmiş puan uygulandı.')}>Düzenle</Button>
                              </div>
                              <Button size="sm" variant="ghost" icon={<X className="size-4" />} loading={busy === `rd${p._id}`} onClick={() => run(`rd${p._id}`, () => p4.decideScore(examId, p._id, { action: 'RED' }), 'Öneri reddedildi.')}>Reddet</Button>
                            </div>
                          )}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
