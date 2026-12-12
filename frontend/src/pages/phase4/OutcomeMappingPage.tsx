import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Sparkles, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { NumberField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { parseDecimal } from '../../lib/number';
import { analysisPath, examPath } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { examKeys, useExam } from '../../services/examService';
import { p4, p4Keys, useAiStatus } from '../../services/phase4Service';
import type { Exam } from '../../types';
import type { Allocation, OutcomeSuggestion } from '../../types/phase4';
import { AiStatusNotice } from './common';

/** Editor rows keep weights as percentages for the user. */
type Link = { outcome: string; relation: 'BIRINCIL' | 'IKINCIL'; pct: number };

function initial(exam: Exam): Record<number, Link[]> {
  const out: Record<number, Link[]> = {};
  if (exam.outcomeAllocations?.length) {
    for (const a of exam.outcomeAllocations) (out[a.question] ??= []).push({ outcome: a.outcome, relation: a.relation, pct: Math.round(a.weight * 10000) / 100 });
    return out;
  }
  for (const o of exam.learningOutcomes) for (const q of o.questions) (out[q] ??= []).push({ outcome: o.code, relation: 'BIRINCIL', pct: 0 });
  for (const links of Object.values(out)) links.forEach((l, i) => Object.assign(l, { relation: i === 0 ? 'BIRINCIL' : 'IKINCIL', pct: Math.round((100 / links.length) * 100) / 100 }));
  return out;
}

const fromAllocations = (as: Allocation[]) => {
  const out: Record<number, Link[]> = {};
  for (const a of as) (out[a.question] ??= []).push({ outcome: a.outcome, relation: a.relation, pct: Math.round(a.weight * 10000) / 100 });
  return out;
};

const toAllocations = (m: Record<number, Link[]>): Allocation[] =>
  Object.entries(m).flatMap(([q, links]) => {
    // Shares are sent so that they sum to exactly 1 per question.
    const total = links.reduce((s, l) => s + l.pct, 0);
    return links.map((l) => ({ question: Number(q), outcome: l.outcome, relation: l.relation, weight: total ? l.pct / total : 0 }));
  });

/** /sinavlar/:examId/ogrenme-ciktisi-eslestir */
export function OutcomeMappingPage() {
  const { examId = '' } = useParams();
  const toast = useToast();
  const qc = useQueryClient();
  const exam = useExam(examId);
  const ai = useAiStatus();
  const revisions = useQuery({ queryKey: p4Keys.revisions(examId), queryFn: () => p4.revisions(examId) });
  const suggestions = useQuery({ queryKey: p4Keys.suggestions(examId), queryFn: () => p4.outcomeSuggestions(examId) });
  const [map, setMap] = useState<Record<number, Link[]>>({});
  const [threshold, setThreshold] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [activeSuggestion, setActiveSuggestion] = useState<OutcomeSuggestion | null>(null);
  const [removed, setRemoved] = useState<Set<number>>(new Set());

  useEffect(() => {
    if (exam.data) {
      setMap(initial(exam.data));
      setThreshold(exam.data.outcomeThreshold === null || exam.data.outcomeThreshold === undefined ? '' : String(exam.data.outcomeThreshold));
    }
  }, [exam.data?._id, exam.data?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = suggestions.data?.find((s) => s.status === 'BEKLIYOR') ?? null;
  const problems = useMemo(() => {
    const p: Record<number, string> = {};
    for (const [q, links] of Object.entries(map)) {
      if (!links.length) continue;
      if (links.some((l) => !Number.isFinite(l.pct) || l.pct <= 0 || l.pct > 100)) {
        p[Number(q)] = 'Her pay 0’dan büyük ve en fazla 100 olan bir sayı olmalı.';
        continue;
      }
      const sum = Math.round(links.reduce((s, l) => s + l.pct, 0) * 100) / 100;
      if (Math.abs(sum - 100) > 0.05) p[Number(q)] = `Paylar toplamı %${sum}; %100 olmalı.`;
      else if (links.filter((l) => l.relation === 'BIRINCIL').length !== 1) p[Number(q)] = 'Tam olarak bir birincil çıktı seçin.';
      else if (new Set(links.map((l) => l.outcome)).size !== links.length) p[Number(q)] = 'Aynı çıktı iki kez seçilmiş.';
    }
    return p;
  }, [map]);

  if (exam.isLoading) return <LoadingState />;
  if (exam.error || !exam.data) return <Card><ErrorState error={exam.error} /></Card>;
  const e = exam.data;
  const writable = e.access?.writable !== false;
  const codes = e.learningOutcomes.map((o) => o.code);
  const total = e.totalQuestionCount;
  const textOf = (q: number) => e.questions?.find((x) => x.question === q)?.text ?? e.openQuestions.find((x) => x.question === q)?.text;

  const setLinks = (q: number, links: Link[]) => setMap((m) => ({ ...m, [q]: links }));
  const refresh = () => {
    qc.invalidateQueries({ queryKey: p4Keys.revisions(examId) });
    qc.invalidateQueries({ queryKey: p4Keys.suggestions(examId) });
    qc.invalidateQueries({ queryKey: p4Keys.stats(examId) });
  };

  const save = async () => {
    setBusy('save');
    try {
      const r = await p4.saveAllocations(examId, toAllocations(map), parseDecimal(threshold));
      qc.setQueryData(examKeys.detail(examId), r.exam);
      toast.success(`Eşleştirme kaydedildi (sürüm ${r.version}).`);
      refresh();
    } catch (err) {
      toast.error('Kaydedilemedi.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const suggest = async () => {
    setBusy('ai');
    try {
      const s = await p4.suggestOutcomes(examId);
      toast.success('Yapay zekâ önerisi hazır.', 'Kabul etmeden önce gerekçeleri inceleyin.');
      setActiveSuggestion(s);
      setRemoved(new Set());
      refresh();
    } catch (err) {
      toast.error('Öneri alınamadı.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const shown = activeSuggestion ?? pending;
  const keptSuggestions = shown ? shown.suggestions.filter((s, i) => s.valid && !removed.has(i)) : [];
  const decide = async (action: 'KABUL' | 'RED', allocations?: Allocation[]) => {
    if (!shown) return;
    setBusy(action);
    try {
      const r = await p4.decideOutcomeSuggestion(examId, shown._id, { action, allocations });
      if (action === 'KABUL') qc.setQueryData(examKeys.detail(examId), r.exam);
      toast.success(action === 'KABUL' ? 'Eşleştirme kaydedildi.' : 'Öneri reddedildi.');
      setActiveSuggestion(null);
      refresh();
    } catch (err) {
      toast.error('Karar kaydedilemedi.', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: e.course.courseCode, to: `/dersler/${e.course._id}` }, { label: e.label, to: examPath(examId) }, { label: 'Öğrenme Çıktısı Eşleştirme' }]}
        title="Soru – Öğrenme Çıktısı Eşleştirme"
        description="Bir sorunun puanı çıktılar arasında paylaştırılır (toplam %100). Sorular A kitapçığı numarasıyla eşlenir."
        actions={<ButtonLink to={analysisPath(examId)} variant="secondary">Analize Git</ButtonLink>}
      />
      {codes.length === 0 ? (
        <Card><EmptyState title="Önce öğrenme çıktılarını tanımlayın" description="Sınavın son adımında öğrenme çıktılarını (Bologna’dan veya elle) ekleyin." action={<ButtonLink to={examPath(examId)} variant="dark">Sınava Dön</ButtonLink>} /></Card>
      ) : (
        <div className="space-y-4">
          <AiStatusNotice />
          <Card>
            <CardHeader
              title="Eşleştirmeler"
              description={`Çıktılar: ${e.learningOutcomes.map((o) => `${o.code} — ${o.description}`).join(' · ')}`}
              actions={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" icon={<Sparkles className="size-4" />} loading={busy === 'ai'} disabled={!writable || !ai.data?.available || !!busy} title={ai.data?.available ? undefined : ai.data?.reason} onClick={suggest}>
                    AI ile Öğrenme Çıktısı Eşleştir
                  </Button>
                  <Button icon={<Save className="size-4" />} loading={busy === 'save'} disabled={!writable || Object.keys(problems).length > 0 || !!busy} onClick={save}>Kaydet</Button>
                </div>
              }
            />
            <CardBody className="space-y-3">
              <NumberField containerClassName="max-w-xs" label="Bu sınav için başarı eşiği (%)" hint="Boş bırakılırsa kurum varsayılanı kullanılır." rules={{ label: 'Eşik', min: 0, max: 100 }} value={threshold} onTextChange={setThreshold} disabled={!writable} />
              <div className="overflow-x-auto">
                <Table>
                  <THead><TR><TH>Soru</TH><TH>Bağlantılar (çıktı · ilişki · pay %)</TH></TR></THead>
                  <TBody>
                    {Array.from({ length: total }, (_, i) => i + 1).map((q) => {
                      const links = map[q] ?? [];
                      return (
                        <TR key={q}>
                          <TD className="align-top">
                            <p className="font-semibold">{q}</p>
                            {e.cancelledQuestions.includes(q) && <Badge tone="danger">İptal</Badge>}
                            {textOf(q) && <p className="mt-1 max-w-xs text-xs text-muted line-clamp-3">{textOf(q)}</p>}
                          </TD>
                          <TD>
                            <div className="space-y-2">
                              {links.map((l, j) => (
                                <div key={j} className="flex flex-wrap items-center gap-2">
                                  <select aria-label={`Soru ${q} çıktı`} className="h-9 rounded-md border border-line px-2 text-sm" value={l.outcome} disabled={!writable} onChange={(ev) => setLinks(q, links.map((x, k) => (k === j ? { ...x, outcome: ev.target.value } : x)))}>
                                    {codes.map((c) => <option key={c} value={c}>{c}</option>)}
                                  </select>
                                  <select aria-label={`Soru ${q} ilişki`} className="h-9 rounded-md border border-line px-2 text-sm" value={l.relation} disabled={!writable} onChange={(ev) => setLinks(q, links.map((x, k) => (k === j ? { ...x, relation: ev.target.value as Link['relation'] } : x)))}>
                                    <option value="BIRINCIL">Birincil</option>
                                    <option value="IKINCIL">İkincil</option>
                                  </select>
                                  <NumberField aria-label={`Soru ${q} pay`} containerClassName="w-24" className="h-9 tabular-nums" rules={{ label: 'Pay', gt: 0, max: 100 }} value={l.pct} disabled={!writable} onValueChange={(v) => setLinks(q, links.map((x, k) => (k === j ? { ...x, pct: v === null ? Number.NaN : v } : x)))} />
                                  <span className="text-sm text-muted">%</span>
                                  {writable && <button type="button" aria-label="Bağlantıyı sil" className="rounded p-1 text-muted hover:text-danger" onClick={() => setLinks(q, links.filter((_, k) => k !== j))}><X className="size-4" /></button>}
                                </div>
                              ))}
                              {writable && (
                                <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setLinks(q, [...links, { outcome: codes.find((c) => !links.some((l) => l.outcome === c)) ?? codes[0], relation: links.length ? 'IKINCIL' : 'BIRINCIL', pct: links.length ? 0 : 100 }])}>Çıktı ekle</Button>
                              )}
                              {problems[q] && <p className="text-xs text-danger">{problems[q]}</p>}
                            </div>
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </div>
            </CardBody>
          </Card>

          {shown && (
            <Card className="border-gold-300">
              <CardHeader title="Yapay zekâ eşleştirme önerisi" description={`${shown.provider} / ${shown.model} · ${formatDateTime(shown.createdAt)}. Önerilen paylar yalnızca kabul ettiğinizde kaydedilir.`} />
              <CardBody>
                <Table>
                  <THead><TR><TH>Soru</TH><TH>Çıktı</TH><TH>İlişki</TH><TH>Pay</TH><TH>Gerekçe</TH><TH /></TR></THead>
                  <TBody>
                    {shown.suggestions.map((s, i) => (
                      <TR key={i} className={removed.has(i) ? 'opacity-40' : undefined}>
                        <TD>{s.question}</TD>
                        <TD>{s.outcome}</TD>
                        <TD>{s.relation === 'BIRINCIL' ? 'Birincil' : 'İkincil'}</TD>
                        <TD className="tabular-nums">%{Math.round(s.weight * 100)}</TD>
                        <TD className="text-sm">
                          {s.justification} {s.uncertain && <Badge tone="gold">Belirsiz</Badge>} {!s.valid && <Badge tone="danger">Geçersiz: {s.problem}</Badge>}
                        </TD>
                        <TD>{s.valid && <button type="button" className="text-muted hover:text-danger" aria-label="Öneriyi sil" onClick={() => setRemoved((r) => new Set(r).add(i))}><Trash2 className="size-4" /></button>}</TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <Button variant="danger" loading={busy === 'RED'} disabled={!!busy} onClick={() => decide('RED')}>Reddet</Button>
                  <Button variant="secondary" disabled={!!busy || !keptSuggestions.length} onClick={() => { setMap(fromAllocations(keptSuggestions)); toast.info('Öneri düzenleyiciye aktarıldı; düzenleyip “Kaydet”e basın.'); }}>Düzenle</Button>
                  <Button variant="success" loading={busy === 'KABUL'} disabled={!!busy || !keptSuggestions.length} onClick={() => decide('KABUL', keptSuggestions.map((s) => ({ question: s.question, outcome: s.outcome, relation: s.relation, weight: s.weight })))}>Kabul Et</Button>
                </div>
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader title="Eşleştirme geçmişi" description="Her kayıt yeni bir sürüm olarak saklanır." />
            <CardBody className="space-y-1 text-sm">
              {revisions.data?.length ? revisions.data.map((r) => (
                <p key={r._id}>Sürüm {r.version} · {r.source === 'AI_ONAYLI' ? 'Yapay zekâ önerisinden onaylandı' : 'Elle'} · {r.allocations.length} bağlantı · {r.createdByName} · {formatDateTime(r.createdAt)}</p>
              )) : <p className="text-muted">Henüz sürüm yok.</p>}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
