import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileSearch, Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { parseDecimal } from '../../lib/number';
import { examPath } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { examKeys, examService, useExam } from '../../services/examService';
import { p4, p4Keys, useAiStatus } from '../../services/phase4Service';
import type { ExtractedQuestion, QuestionExtraction } from '../../types/phase4';
import { AiStatusNotice, SourceBadge } from './common';
import { RichQuestionText } from './RichContent';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
const METHOD: Record<QuestionExtraction['method'], string> = { METIN: 'Belge metni (yapay zekâ kullanılmadı)', METIN_VE_AI: 'Belge metni + yapay zekâ', AI_BELGE: 'Yapay zekâ belge okuması (taranmış belge)' };
const STATUS: Record<ExtractedQuestion['status'], { label: string; tone: 'success' | 'gold' | 'danger' }> = {
  OKUNDU: { label: 'Okundu', tone: 'success' },
  BELIRSIZ: { label: 'Belirsiz', tone: 'gold' },
  OKUNAMADI: { label: 'Okunamadı', tone: 'danger' },
};

type Row = ExtractedQuestion & { confirmed: boolean };
const risky = (o: ExtractedQuestion) => o.status !== 'OKUNDU' || o.answerSource === 'AI_ONERI' || o.pointsSource === 'AI_ONERI' || (o.format === 'COKTAN_SECMELI' && o.answer.length === 0);

/** /sinavlar/:examId/cevap-anahtari-kontrolu — "AI Cevap Anahtarı Kontrolü". */
export function AnswerKeyReviewPage() {
  const { examId = '' } = useParams();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const exam = useExam(examId);
  const ai = useAiStatus();
  const list = useQuery({ queryKey: p4Keys.extractions(examId), queryFn: () => p4.extractions(examId) });
  const pending = list.data?.find((x) => x.status === 'BEKLIYOR') ?? null;
  const [rows, setRows] = useState<Row[]>([]);
  const [editing, setEditing] = useState(false);
  const [maxScore, setMaxScore] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState('');

  useEffect(() => {
    setRows(pending ? pending.items.map((i) => ({ ...i, options: i.options.map((o) => ({ ...o })), answer: [...i.answer], confirmed: !risky(i) })) : []);
    setEditing(false);
  }, [pending?._id]); // eslint-disable-line react-hooks/exhaustive-deps

  const allPoints = useMemo(() => rows.filter((r) => r.format === 'COKTAN_SECMELI').every((r) => r.points !== null && r.points > 0), [rows]);
  const unconfirmed = rows.filter((r) => !r.confirmed).length;

  if (exam.isLoading || list.isLoading) return <LoadingState />;
  if (exam.error || !exam.data) return <Card><ErrorState error={exam.error} /></Card>;
  const e = exam.data;
  const writable = e.access?.writable !== false;
  const reasonRequired = e.completedStep >= 2;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: p4Keys.extractions(examId) });
    qc.invalidateQueries({ queryKey: examKeys.detail(examId) });
  };
  const run = async (useAi: boolean) => {
    setBusy(useAi ? 'ai' : 'read');
    try {
      const ex = await p4.extract(examId, useAi);
      toast.success(`${ex.items.length} soru okundu.`, ex.warnings[0]);
      refresh();
    } catch (err) {
      toast.error('Belge okunamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const update = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const approve = async () => {
    if (!pending) return;
    setBusy('approve');
    try {
      const r = await p4.approveExtraction(examId, pending._id, {
        items: rows.map((r) => ({ question: r.question, text: r.text, format: r.format, options: r.options, answer: r.answer, points: r.points, confirmed: r.confirmed })),
        ...(!allPoints && maxScore && { maxScore: parseDecimal(maxScore) ?? Number.NaN }),
        ...(reason.trim() && { reason: reason.trim() }),
      });
      toast.success(r.keyVersion ? `Cevap anahtarı onaylandı (sürüm ${r.keyVersion}).` : 'Sorular onaylandı.');
      qc.setQueryData(examKeys.detail(examId), r.exam);
      refresh();
      navigate(examPath(examId, 2));
    } catch (err) {
      toast.error('Onaylanamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const reject = async () => {
    if (!pending) return;
    setBusy('reject');
    try {
      await p4.rejectExtraction(examId, pending._id, rejectNote || undefined);
      toast.success('Okuma sonucu reddedildi; cevap anahtarı değişmedi.');
      setRejectOpen(false);
      refresh();
    } catch (err) {
      toast.error('Reddedilemedi.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: e.course.courseCode, to: `/dersler/${e.course._id}` }, { label: e.label, to: examPath(examId) }, { label: 'AI Cevap Anahtarı Kontrolü' }]}
        title="AI Cevap Anahtarı Kontrolü"
        description="Belgeden okunan sorular ve cevaplar. Onaylamadan cevap anahtarı değişmez."
        actions={<ButtonLink to={examPath(examId, 2)} variant="secondary">Cevap Anahtarı Adımına Dön</ButtonLink>}
      />
      <div className="space-y-4">
        <AiStatusNotice />
        <Card>
          <CardBody className="flex flex-wrap items-center gap-3">
            {e.files.question ? (
              <p className="text-sm text-ink-700">
                Soru belgesi: <strong className="text-ink">{e.files.question.originalName}</strong> · {formatDateTime(e.files.question.uploadedAt)}{' '}
                <button type="button" className="ml-1 text-gold-700 underline" onClick={() => examService.downloadQuestionFile(examId, e.files.question!.originalName).catch((err) => toast.error('İndirilemedi.', getErrorMessage(err)))}>
                  Özgün belgeyi indir
                </button>
              </p>
            ) : (
              <p className="text-sm text-muted">Bu sınav için soru belgesi yüklenmemiş. Önce 1. adımda “Soru Dosyası Yükle” ile PDF veya DOCX yükleyin.</p>
            )}
            <div className="ml-auto flex flex-wrap gap-2">
              <Button variant="secondary" icon={<FileSearch className="size-4" />} loading={busy === 'read'} disabled={!e.files.question || !writable || !!busy} onClick={() => run(false)}>
                Belgeyi Oku
              </Button>
              <Button icon={<RefreshCw className="size-4" />} loading={busy === 'ai'} disabled={!e.files.question || !writable || !ai.data?.available || !!busy} onClick={() => run(true)} title={ai.data?.available ? undefined : ai.data?.reason}>
                Tekrar Analiz Et (Yapay Zekâ)
              </Button>
            </div>
          </CardBody>
        </Card>

        {!pending ? (
          <Card>
            <EmptyState icon={<Sparkles className="size-6" />} title="İncelenmeyi bekleyen okuma sonucu yok" description="“Belgeyi Oku” ile soru belgesini okutun. Sonuç burada incelemeniz için gösterilir." />
          </Card>
        ) : (
          <Card>
            <CardHeader
              title={`Okuma sonucu — ${pending.items.length} soru`}
              description={`${METHOD[pending.method]}${pending.model ? ` · model: ${pending.model}` : ''} · ${formatDateTime(pending.createdAt)}${pending.textLayer ? '' : ' · metin katmanı yok'}`}
              actions={
                <Button size="sm" variant={editing ? 'dark' : 'secondary'} icon={<Pencil className="size-4" />} onClick={() => setEditing((x) => !x)} disabled={!writable}>
                  {editing ? 'Düzenlemeyi Bitir' : 'Düzenle'}
                </Button>
              }
            />
            <CardBody className="space-y-3">
              {pending.warnings.map((w) => (
                <p key={w} className={`rounded-md px-3 py-2 text-sm ${w.startsWith('UYARI') ? 'bg-danger-soft text-danger' : 'bg-gold-50 text-gold-700'}`}>{w}</p>
              ))}
              {rows.map((r, i) => {
                const orig = pending.items[i];
                return (
                  <div key={r.question} className={`rounded-lg border p-4 ${risky(orig) ? 'border-gold-300 bg-gold-50/30' : 'border-line'}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">Soru {r.question}</span>
                      <Badge tone={STATUS[orig.status].tone}>{STATUS[orig.status].label}</Badge>
                      <span className="text-xs text-muted">Cevap:</span> <SourceBadge source={orig.answerSource} />
                      <span className="text-xs text-muted">Puan:</span> <SourceBadge source={orig.pointsSource} />
                      {orig.contentFlags.map((f) => <Badge key={f}>{f}</Badge>)}
                      <label className="ml-auto flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={r.confirmed} disabled={!writable} onChange={(ev) => update(i, { confirmed: ev.target.checked })} />
                        Kontrol ettim
                      </label>
                    </div>
                    {editing ? (
                      <div className="mt-3 grid gap-3">
                        <div className="grid gap-3 sm:grid-cols-3">
                          <SelectField label="Tür" value={r.format} onChange={(ev) => update(i, { format: ev.target.value as Row['format'], confirmed: false })}>
                            <option value="COKTAN_SECMELI">Çoktan seçmeli</option>
                            <option value="ACIK_UCLU">Açık uçlu</option>
                          </SelectField>
                          <NumberField label="Puan" rules={{ label: 'Puan', min: 0, max: 1000 }} value={r.points} onValueChange={(v) => update(i, { points: v, confirmed: false })} />
                        </div>
                        <TextAreaField label="Soru metni" rows={3} value={r.text} onChange={(ev) => update(i, { text: ev.target.value })} />
                        {r.format === 'COKTAN_SECMELI' &&
                          LETTERS.map((L) => {
                            const idx = r.options.findIndex((o) => o.label === L);
                            return (
                              <TextField
                                key={L}
                                label={`${L} seçeneği`}
                                value={idx >= 0 ? r.options[idx].text : ''}
                                onChange={(ev) => {
                                  const opts = r.options.filter((o) => o.label !== L);
                                  if (ev.target.value) opts.push({ label: L, text: ev.target.value });
                                  update(i, { options: opts.sort((a, b) => a.label.localeCompare(b.label)) });
                                }}
                              />
                            );
                          })}
                      </div>
                    ) : (
                      <>
                        <div className="mt-2">{r.text ? <RichQuestionText text={r.text} examId={examId} extraction={pending} /> : <em className="text-sm text-muted">Metin yok</em>}</div>
                        {r.options.length > 0 && (
                          <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                            {r.options.map((o) => <li key={o.label} className="flex gap-1"><strong>{o.label})</strong> <RichQuestionText text={o.text} examId={examId} extraction={pending} /></li>)}
                          </ul>
                        )}
                        <p className="mt-1 text-xs text-muted">Puan: {r.points ?? '—'}</p>
                      </>
                    )}
                    {r.format === 'COKTAN_SECMELI' && (
                      <div className="mt-3 flex flex-wrap items-center gap-1" role="group" aria-label={`Soru ${r.question} doğru cevap`}>
                        <span className="mr-1 text-sm text-muted">Doğru cevap:</span>
                        {LETTERS.map((L) => {
                          const on = r.answer.includes(L);
                          return (
                            <button
                              key={L}
                              type="button"
                              disabled={!writable}
                              aria-pressed={on}
                              onClick={() => update(i, { answer: on ? r.answer.filter((x) => x !== L) : [...r.answer, L].sort() })}
                              className={`size-8 rounded-md border text-sm font-semibold ${on ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink-700 hover:bg-page'}`}
                            >
                              {L}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {orig.notes.map((n) => <p key={n} className="mt-2 text-xs text-gold-700">{n}</p>)}
                  </div>
                );
              })}
              <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                {!allPoints && (
                  <NumberField label="Çoktan seçmeli bölüm toplam puanı" hint="Belgede tüm soruların puanı yok; puanlar eşit dağıtılır." rules={{ label: 'Toplam puan', min: 1, max: 1000 }} value={maxScore} onTextChange={setMaxScore} />
                )}
                {reasonRequired && <TextField label="Değişiklik gerekçesi (zorunlu)" value={reason} onChange={(ev) => setReason(ev.target.value)} hint="Onaylanmış bir cevap anahtarı değişeceği için gerekçe saklanır." />}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {unconfirmed > 0 && <span className="mr-auto text-sm text-gold-700">{unconfirmed} soru henüz kontrol edilmedi.</span>}
                <Button variant="danger" icon={<X className="size-4" />} disabled={!writable || !!busy} onClick={() => setRejectOpen(true)}>Reddet</Button>
                <Button variant="success" icon={<Check className="size-4" />} loading={busy === 'approve'} disabled={!writable || !!busy || unconfirmed > 0 || (reasonRequired && reason.trim().length < 3) || (!allPoints && !maxScore)} onClick={approve}>
                  Onayla
                </Button>
              </div>
            </CardBody>
          </Card>
        )}

        {!!list.data?.filter((x) => x.status !== 'BEKLIYOR').length && (
          <Card>
            <CardHeader title="Geçmiş okumalar" description="Kaynak belge, yöntem, model ve kararlar saklanır." />
            <CardBody className="space-y-2 text-sm">
              {list.data.filter((x) => x.status !== 'BEKLIYOR').map((x) => (
                <div key={x._id} className="flex flex-wrap items-center gap-2 border-b border-line/60 pb-2">
                  <Badge tone={x.status === 'ONAYLANDI' ? 'success' : 'neutral'}>{x.status === 'ONAYLANDI' ? 'Onaylandı' : 'Reddedildi'}</Badge>
                  <span>{x.fileName}</span>
                  <span className="text-muted">{METHOD[x.method]}{x.model ? ` · ${x.model}` : ''}</span>
                  {x.approvedVersion && <span className="text-muted">Cevap anahtarı sürüm {x.approvedVersion}</span>}
                  <span className="ml-auto text-xs text-muted">{x.decisions.map((d) => `${d.byName} · ${formatDateTime(d.at)}${d.note ? ` (${d.note})` : ''}`).join(' — ')}</span>
                </div>
              ))}
            </CardBody>
          </Card>
        )}
      </div>
      <Dialog open={rejectOpen} onClose={() => setRejectOpen(false)} title="Okuma sonucunu reddet" busy={busy === 'reject'} footer={<><Button variant="secondary" onClick={() => setRejectOpen(false)}>Vazgeç</Button><Button variant="danger" loading={busy === 'reject'} onClick={reject}>Reddet</Button></>}>
        <TextAreaField label="Not (isteğe bağlı)" value={rejectNote} onChange={(ev) => setRejectNote(ev.target.value)} />
      </Dialog>
    </>
  );
}
