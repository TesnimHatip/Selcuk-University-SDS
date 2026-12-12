import { FilePen, GitCompareArrows, Link2 } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { getErrorStatus } from '../../lib/api';
import { EVALUATION_LABELS, examPath } from '../../lib/exams';
import { useExam } from '../../services/examService';
import { useStatistics } from '../../services/phase4Service';
import type { AdvancedAnalysis } from '../../types/phase4';
import { EvaluationPanel } from '../phase4/EvaluationPanel';
import { fmtCell, fmtPct, ReportButtons } from '../phase4/common';

const TABS = [
  { id: 'sinif', label: 'Sınıf' },
  { id: 'soru', label: 'Sorular' },
  { id: 'acik', label: 'Açık Uçlu' },
  { id: 'cikti', label: 'Öğrenme Çıktıları' },
  { id: 'ogrenci', label: 'Öğrenciler' },
  { id: 'degerlendirme', label: 'Değerlendirme' },
  { id: 'rapor', label: 'Raporlar' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function Chart({ data, x, label }: { data: { [k: string]: string | number }[]; x: string; label: string }) {
  return (
    <div className="h-64" role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: -16 }}>
          <CartesianGrid vertical={false} stroke="#E5E7EB" />
          <XAxis dataKey={x} tick={{ fontSize: 12, fill: '#6B7280' }} tickLine={false} axisLine={{ stroke: '#E5E7EB' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#6B7280' }} tickLine={false} axisLine={false} />
          <Tooltip cursor={{ fill: 'rgba(245,196,0,0.08)' }} formatter={(v) => [`${v} öğrenci`, 'Öğrenci']} />
          <Bar dataKey="count" fill="#F5C400" radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ClassTab({ a }: { a: AdvancedAnalysis }) {
  const c = a.classLevel;
  const stats: [string, string][] = [
    ['Sınıf listesi', fmtCell(c.enrolled)],
    ['Sınava giren', fmtCell(c.attended)],
    ['Katılım oranı', fmtPct(c.participationRate)],
    ['Ortalama', fmtCell(c.mean)],
    ['Medyan', fmtCell(c.median)],
    ['Standart sapma', fmtCell(c.standardDeviation)],
    ['En düşük', fmtCell(c.min)],
    ['En yüksek', fmtCell(c.max)],
    [`Geçme oranı (≥ %${c.passingScore})`, fmtPct(c.passingRate)],
  ];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {stats.map(([k, v]) => (
          <Card key={k} className="p-4"><p className="text-xs text-muted">{k}</p><p className="mt-1 text-2xl font-semibold text-ink tabular-nums">{v}</p></Card>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Katılım oranı sınıf listesine, geçme oranı sınava giren öğrencilere göre hesaplanır; öğrenme çıktısı başarı oranı ayrı bir göstergedir.</p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card><CardHeader title="Başarı dağılımı" description="Puanın maksimum puana oranı (%)" /><CardBody><Chart data={c.distribution} x="range" label="Başarı dağılımı" /></CardBody></Card>
        <Card><CardHeader title="Harf notu dağılımı" description="Sınav puanına, dersin değerlendirme kuralına göre" /><CardBody><Chart data={c.letterDistribution} x="letter" label="Harf notu dağılımı" /></CardBody></Card>
      </div>
    </>
  );
}

function QuestionTab({ a }: { a: AdvancedAnalysis }) {
  const mc = a.questions.filter((q) => q.type === 'COKTAN_SECMELI');
  if (!mc.length) return <Card><EmptyState title="Çoktan seçmeli soru yok" /></Card>;
  return (
    <Card>
      <CardHeader title="Soru bazlı analiz" description="Soru numaraları A kitapçığına göredir." actions={a.coverage?.partial ? <Badge tone="gold">Kısmi Analiz · {a.coverage.label}</Badge> : undefined} />
      <div className="overflow-x-auto">
        <Table>
          <THead><TR><TH>Soru</TH><TH>Öğrenci</TH><TH>Doğru</TH><TH>Yanlış</TH><TH>Boş</TH><TH>Geçersiz</TH><TH>A</TH><TH>B</TH><TH>C</TH><TH>D</TH><TH>E</TH><TH>Ort. puan</TH><TH>Güçlük p</TH><TH>Ayırt edicilik D</TH><TH>Çıktılar</TH></TR></THead>
          <TBody>
            {mc.map((q) => (
              <TR key={q.question} className={q.cancelled ? 'opacity-60' : undefined}>
                <TD className="font-semibold">{q.question}{q.cancelled && <Badge tone="danger" className="ml-1">İptal</Badge>}</TD>
                <TD className="tabular-nums">{q.attended !== undefined && q.n < q.attended ? <span className="text-gold-700" title="Analize dahil edilen / sınava giren">{q.n}/{q.attended}</span> : q.n}</TD>
                <TD className="tabular-nums">{fmtPct(q.correctPct)}</TD>
                <TD className="tabular-nums">{fmtPct(q.wrongPct)}</TD>
                <TD className="tabular-nums">{fmtPct(q.blankPct)}</TD>
                <TD className="tabular-nums">{fmtPct(q.invalidPct)}</TD>
                {['A', 'B', 'C', 'D', 'E'].map((L) => <TD key={L} className="tabular-nums">{q.optionDistribution?.[L] ?? 0}</TD>)}
                <TD className="tabular-nums">{fmtCell(q.avgEarned)} / {fmtCell(q.maxPoints)}</TD>
                <TD className="tabular-nums">{fmtCell(q.difficulty)}</TD>
                <TD className="tabular-nums">{q.discrimination !== null ? fmtCell(q.discrimination) : q.discriminationNote ? <span title={q.discriminationNote}>Yetersiz Veri</span> : '—'}</TD>
                <TD className="text-xs">{q.outcomes.map((o) => `${o.outcome} %${fmtCell(Math.round(o.weight * 10000) / 100)}`).join(', ') || '—'}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      </div>
      <CardBody className="space-y-1 text-xs text-muted">
        <p>{a.methods.difficulty}</p>
        <p>{a.methods.discrimination}</p>
      </CardBody>
    </Card>
  );
}

function OpenTab({ a, examId }: { a: AdvancedAnalysis; examId: string }) {
  const open = a.questions.filter((q) => q.type === 'ACIK_UCLU');
  if (!open.length) return <Card><EmptyState title="Açık uçlu soru yok" /></Card>;
  return (
    <Card>
      <CardHeader title="Açık uçlu sorular" actions={<ButtonLink size="sm" variant="secondary" to={`/sinavlar/${examId}/acik-uclu-puanlama`}>Puanlama ve AI Puan Önerisi</ButtonLink>} />
      <Table>
        <THead><TR><TH>Soru</TH><TH>Maks. puan</TH><TH>Ortalama</TH><TH>Puanlanan</TH><TH>Eksik puanlama</TH>{open[0].scoreDistribution?.map((b) => <TH key={b.range}>{b.range}</TH>)}<TH>Çıktılar</TH></TR></THead>
        <TBody>
          {open.map((q) => (
            <TR key={q.question}>
              <TD className="font-semibold">{q.question}</TD>
              <TD>{fmtCell(q.maxPoints)}</TD>
              <TD>{fmtCell(q.avgEarned)}</TD>
              <TD>{q.n}</TD>
              <TD>{q.missingScores ? <Badge tone="gold">{q.missingScores}</Badge> : 0}</TD>
              {q.scoreDistribution?.map((b) => <TD key={b.range}>{b.count}</TD>)}
              <TD className="text-xs">{q.outcomes.map((o) => `${o.outcome} %${fmtCell(Math.round(o.weight * 10000) / 100)}`).join(', ') || '—'}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Card>
  );
}

const STATUS_TONE = { ULASILDI: 'success', ULASILMADI: 'danger', YETERSIZ_VERI: 'gold', KISMI_ANALIZ: 'gold', OLCULMEDI: 'neutral' } as const;

function OutcomeTab({ a, examId }: { a: AdvancedAnalysis; examId: string }) {
  if (!a.outcomes.length) return <Card><EmptyState title="Öğrenme çıktısı tanımlı değil" /></Card>;
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><ButtonLink to={`/sinavlar/${examId}/ogrenme-ciktisi-eslestir`} variant="secondary" icon={<Link2 className="size-4" />}>Eşleştirmeyi Düzenle / AI ile Eşleştir</ButtonLink></div>
      {a.outcomes.map((o) => (
        <Card key={o.code}>
          <CardHeader
            title={<span className="flex flex-wrap items-center gap-2">{o.code} <Badge tone={STATUS_TONE[o.status]}>{o.statusLabel}</Badge></span>}
            description={o.description}
            actions={<span className="text-2xl font-semibold tabular-nums text-ink">{fmtPct(o.achievementPct)}</span>}
          />
          <CardBody className="text-sm">
            <p className="text-muted">
              {o.questionCount} soru · ayrılan maks. puan {fmtCell(o.availableMax)} · ortalama kazanılan {fmtCell(o.avgEarned)} · {o.coverageLabel ?? `${o.students} öğrenci`} · eşik %{fmtCell(o.threshold)} · eşiği geçen {o.studentsAboveThreshold} öğrenci
            </p>
            {o.questions.length > 0 && (
              <Table className="mt-2">
                <THead><TR><TH>Soru</TH><TH>İlişki</TH><TH>Pay</TH><TH>Soru puanı</TH><TH>Çıktıya ayrılan</TH></TR></THead>
                <TBody>{o.questions.map((q) => <TR key={q.question}><TD>{q.question}</TD><TD>{q.relation === 'IKINCIL' ? 'İkincil' : 'Birincil'}</TD><TD>%{fmtCell(Math.round(q.weight * 10000) / 100)}</TD><TD>{fmtCell(q.maxPoints)}</TD><TD>{fmtCell(q.allocatedMax)}</TD></TR>)}</TBody>
              </Table>
            )}
          </CardBody>
        </Card>
      ))}
      <Card className="p-4 text-xs text-muted">
        <p>{a.methods.outcome}</p>
        <p className="mt-1">Kontrol: çıktılara bağlı soruların toplam puanı {fmtCell(a.allocationCheck.mappedQuestionPoints)}, çıktılara dağıtılan toplam puan {fmtCell(a.allocationCheck.allocatedPoints)}.</p>
      </Card>
    </div>
  );
}

const QUESTION_STATUS_TR: Record<string, string> = { CORRECT: 'Doğru', WRONG: 'Yanlış', BLANK: 'Boş', INVALID: 'Geçersiz', SCORED: 'Puanlandı', CANCELLED: 'İptal' };

function CoverageBanner({ a, examId }: { a: AdvancedAnalysis; examId: string }) {
  const c = a.coverage;
  if (!c?.partial) return null;
  const by = c.excludedByBooklet.map((x) => (x.booklet === '?' ? `kitapçığı belirsiz ${x.count}` : `${x.booklet} kitapçığı ${x.count}`)).join(', ');
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gold-300 bg-gold-50 px-4 py-3 text-sm">
      <div>
        <p className="font-semibold text-ink">Kısmi Analiz — kitapçık eşleştirmesi eksik</p>
        <p className="text-ink-700">Soru ve öğrenme çıktısı analizine {c.label} dahil ({by} öğrenci dışarıda). Öğrenci puanları etkilenmez.</p>
      </div>
      {a.mappingMissingBooklets.length > 0 && <ButtonLink size="sm" variant="dark" to={`${examPath(examId, 2)}#kitapcik-esleme`}>Eşlemeyi Tamamla</ButtonLink>}
    </div>
  );
}

function StudentTab({ a }: { a: AdvancedAnalysis }) {
  const [sel, setSel] = useState<string | null>(null);
  const s = a.students.find((x) => x.studentId === sel);
  const rep = Object.entries(a.representatives) as [keyof AdvancedAnalysis['representatives'], string | null][];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
      <Card>
        <CardHeader title="Öğrenciler" description={`Temsili kâğıtlar: ${rep.map(([k, id]) => `${{ yuksek: 'yüksek', orta: 'orta', dusuk: 'düşük' }[k]} ${a.students.find((x) => x.studentId === id)?.studentNumber ?? '—'}`).join(' · ')}`} />
        <div className="max-h-[70vh] overflow-auto">
          <Table>
            <THead><TR><TH>Numara</TH><TH>Ad Soyad</TH><TH>Kitapçık</TH><TH>Puan</TH></TR></THead>
            <TBody>
              {a.students.map((x) => (
                <TR key={x.studentId} onClick={() => setSel(x.studentId)} className={`cursor-pointer ${sel === x.studentId ? 'bg-gold-50' : ''}`}>
                  <TD className="tabular-nums">{x.studentNumber}</TD>
                  <TD>{x.fullName} {Object.values(a.representatives).includes(x.studentId) && <Badge tone="gold">Temsili</Badge>}</TD>
                  <TD>{x.bookletType ?? '—'}</TD>
                  <TD className="tabular-nums">{x.attended ? fmtCell(x.finalScore) : <span className="text-xs text-muted">{x.attendanceLabel ?? 'Girmedi'}</span>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </Card>
      <Card>
        {!s ? (
          <EmptyState title="Bir öğrenci seçin" description="Verdiği cevaplar, doğru cevaplar, soru puanları ve çıktı başarısı gösterilir." />
        ) : (
          <>
            <CardHeader title={`${s.studentNumber} — ${s.fullName}`} description={`Kitapçık ${s.bookletType ?? '—'} · ham ${fmtCell(s.rawScore)} · bonus ${fmtCell(s.bonus)} · elle ${fmtCell(s.manualScore)} · sınav puanı ${fmtCell(s.finalScore)}`} />
            <CardBody>
              {s.mappingMissing && (
                <p className="mb-2 rounded-md bg-gold-50 px-3 py-2 text-xs text-ink-700">{s.bookletType} kitapçığının soru eşlemesi yok. Sorular öğrencinin kendi kitapçık numarasıyla ve {s.bookletType} cevap anahtarıyla gösterilir; puan bundan etkilenmez.</p>
              )}
              <p className="mb-2 text-sm">{s.outcomes.map((o) => `${o.code}: ${o.achievementPct === null && s.attended ? 'Hesaplanamadı' : fmtPct(o.achievementPct)}`).join(' · ')}</p>
              <Table>
                <THead><TR><TH>Soru (A)</TH><TH>Kitapçık {s.bookletType ?? ''} sırası</TH><TH>Cevap</TH><TH>Doğru</TH><TH>Durum</TH><TH>Puan</TH></TR></THead>
                <TBody>
                  {s.items.map((i, idx) => (
                    <TR key={idx}>
                      <TD>{i.question ?? '—'}</TD>
                      <TD>{i.position ?? '—'}</TD>
                      <TD>{i.answer === '' ? 'Boş' : i.answer === '*' ? 'Geçersiz' : i.answer ?? '—'}</TD>
                      <TD>{i.correct?.join('/') || '—'}</TD>
                      <TD>{QUESTION_STATUS_TR[i.status ?? ''] ?? '—'}</TD>
                      <TD className={i.status === 'CORRECT' ? 'text-success' : i.status === 'WRONG' ? 'text-danger' : ''}>{fmtCell(i.earned)} / {fmtCell(i.maxPoints)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardBody>
          </>
        )}
      </Card>
    </div>
  );
}

function ReportsTab({ examId, courseId }: { examId: string; courseId: string }) {
  const rows: { type: Parameters<typeof ReportButtons>[0]['type']; label: string; scope: { examId?: string; courseId?: string; anonymize?: boolean } }[] = [
    { type: 'SINAV_BASARI', label: 'Sınav Başarı Raporu', scope: { examId } },
    { type: 'SORU_ANALIZ', label: 'Soru Bazlı Analiz Raporu', scope: { examId } },
    { type: 'OGRENME_CIKTISI', label: 'Öğrenme Çıktısı Raporu', scope: { examId } },
    { type: 'OGRENCI_PERFORMANS', label: 'Öğrenci Performans Raporu', scope: { examId } },
    { type: 'OGRENCI_PERFORMANS', label: 'Öğrenci Performans Raporu (anonim)', scope: { examId, anonymize: true } },
    { type: 'DONEM_DEGERLENDIRME', label: 'Dönem Değerlendirme Raporu', scope: { courseId } },
    { type: 'MUDEK', label: 'MÜDEK Değerlendirme Raporu', scope: { courseId } },
    { type: 'IYILESTIRME', label: 'İyileştirme Raporu', scope: { courseId } },
  ];
  return (
    <Card>
      <CardHeader title="Raporlar" description="Dosyalar bu sayfadaki değerlerle aynı hesaplama servisinden üretilir. Önizleme için Raporlar sayfasını kullanın." actions={<ButtonLink size="sm" variant="secondary" to={`/raporlar?examId=${examId}&courseId=${courseId}`}>Rapor Önizleme</ButtonLink>} />
      <CardBody className="space-y-3">
        {rows.map((r) => (
          <div key={r.label} className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-3">
            <span className="font-medium text-ink">{r.label}</span>
            <ReportButtons type={r.type} scope={r.scope} />
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

/** /sinavlar/:examId/analiz — advanced analysis from the shared backend statistics service. */
export function ExamAnalysisPage() {
  const { examId = '' } = useParams();
  const exam = useExam(examId);
  const stats = useStatistics(examId);
  const [tab, setTab] = useState<TabId>('sinif');

  if (exam.isLoading || stats.isLoading) return <LoadingState label="Analiz hazırlanıyor..." />;
  if (exam.error || stats.error || !exam.data || !stats.data) {
    const err = exam.error ?? stats.error;
    return (
      <Card>
        <ErrorState title={getErrorStatus(err) === 403 ? 'Bu sınava erişim yetkiniz yok' : 'Analiz yüklenemedi'} error={err} action={<ButtonLink to="/dersler" variant="dark">Derslerime Dön</ButtonLink>} />
      </Card>
    );
  }
  const e = exam.data;
  const a = stats.data;
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: e.course.courseCode, to: `/dersler/${e.course._id}` }, { label: `${e.label} — Analiz` }]}
        title={`${e.course.courseCode} · ${e.label} — Analiz`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone="dark">{EVALUATION_LABELS[e.evaluationType]}</Badge>
            {e.status === 'COMPLETED' ? <Badge tone="success">Tamamlandı</Badge> : <Badge tone="gold">Değerlendirme tamamlanmadı</Badge>}
            <span>Maksimum puan {fmtCell(a.classLevel.maxScore)} · {a.questions.length} soru · {a.outcomes.length} öğrenme çıktısı</span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink to={`/dersler/${e.course._id}/donem-karsilastirmasi`} variant="secondary" icon={<GitCompareArrows className="size-4" />}>Dönem Karşılaştırması</ButtonLink>
            <ButtonLink to={examPath(e._id)} variant="secondary" icon={<FilePen className="size-4" />}>Sınavı Düzenle</ButtonLink>
          </div>
        }
      />
      <div role="tablist" aria-label="Analiz bölümleri" className="mb-4 flex flex-wrap gap-1 rounded-lg border border-line bg-white p-1">
        {TABS.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`rounded-md px-3 py-1.5 text-sm font-medium ${tab === t.id ? 'bg-ink text-white' : 'text-ink-700 hover:bg-ink/5'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab !== 'rapor' && tab !== 'degerlendirme' && tab !== 'sinif' && <CoverageBanner a={a} examId={examId} />}
      {a.classLevel.graded === 0 && tab !== 'rapor' && tab !== 'degerlendirme' ? (
        <Card><EmptyState title="Henüz puanlanmış öğrenci yok" description="Sınav adımları tamamlandığında sonuçlar burada gösterilir." /></Card>
      ) : (
        <>
          {tab === 'sinif' && <ClassTab a={a} />}
          {tab === 'soru' && <QuestionTab a={a} />}
          {tab === 'acik' && <OpenTab a={a} examId={examId} />}
          {tab === 'cikti' && <OutcomeTab a={a} examId={examId} />}
          {tab === 'ogrenci' && <StudentTab a={a} />}
          {tab === 'degerlendirme' && <EvaluationPanel examId={examId} writable={e.access?.writable !== false} />}
          {tab === 'rapor' && <ReportsTab examId={examId} courseId={e.course._id} />}
        </>
      )}
    </>
  );
}
