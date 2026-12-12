import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { EXAM_LABELS } from '../../lib/exams';
import { p4 } from '../../services/phase4Service';
import type { ExamType } from '../../types';
import { fmtCell, fmtPct } from './common';

const STATUS: Record<string, string> = { PLANLANDI: 'Planlandı', UYGULANIYOR: 'Uygulanıyor', TAMAMLANDI: 'Tamamlandı', IPTAL: 'İptal' };

/** /dersler/:courseId/donem-karsilastirmasi — "Dönem Karşılaştırması" with comparability notes. */
export function TermComparisonPage() {
  const { courseId = '' } = useParams();
  const q = useQuery({ queryKey: ['history', 'comparison', courseId], queryFn: () => p4.comparison(courseId) });
  if (q.isLoading) return <LoadingState label="Dönemler karşılaştırılıyor..." />;
  if (q.error || !q.data) return <Card><ErrorState error={q.error} /></Card>;
  const { course, rows } = q.data;
  const codes = [...new Set(rows.flatMap((r) => r.outcomes.map((o) => o.code)))].sort();
  const chart = rows.map((r) => ({ term: r.term, Ortalama: r.mean ?? 0, 'Geçme oranı': r.passingRate ?? 0 }));
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Derslerim', to: '/dersler' }, { label: course.code, to: `/dersler/${courseId}` }, { label: 'Dönem Karşılaştırması' }]}
        title="Dönem Karşılaştırması"
        description="Aynı dersin farklı dönemleri. Kural veya ÖÇ tanımı farklı dönemler işaretlenir."
        actions={<ButtonLink to={`/dersler/${courseId}?sekme=iyilestirme`} variant="secondary">İyileştirme Kayıtları</ButtonLink>}
      />
      {rows.length < 2 && <Card className="mb-4"><EmptyState title="Karşılaştırılacak başka dönem yok" description="Bu dersin yalnızca bir dönem kaydı bulunuyor." /></Card>}
      <Card>
        <CardHeader title="Dönem notları" description="Kesinleşmiş sonuçlar varsa onlar, yoksa önizleme kullanılır." />
        <div className="overflow-x-auto">
          <Table>
            <THead><TR><TH>Dönem</TH><TH>Öğrenci</TH><TH>Ortalama</TH><TH>Geçme oranı</TH><TH>Sınav ortalamaları (%)</TH><TH>Kural</TH><TH>Notlar</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.courseId}>
                  <TD className="font-medium">{r.term} {r.finalized ? <Badge tone="success">Kesinleşti</Badge> : r.preliminary ? <Badge tone="danger">Ön değerlendirme</Badge> : <Badge tone="gold">Önizleme</Badge>}</TD>
                  <TD>{r.students}</TD>
                  <TD className="tabular-nums">{fmtCell(r.mean)}</TD>
                  <TD className="tabular-nums">{fmtPct(r.passingRate)}</TD>
                  <TD className="text-xs">{r.examMeans.map((e) => `${e.exam}: ${fmtCell(e.meanPct)}`).join(' · ') || '—'}</TD>
                  <TD className="text-xs">{r.policy.components.map((c) => `${EXAM_LABELS[c.examType as ExamType] ?? c.examType} %${fmtCell(c.weight)}`).join(', ')}. Geçme notu {r.policy.passingScore}.</TD>
                  <TD className="text-xs text-gold-700">{r.notes.join(' ')}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
        {rows.length > 1 && (
          <CardBody>
            <div className="h-64" role="img" aria-label="Dönem ortalaması ve geçme oranı">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart}>
                  <CartesianGrid vertical={false} stroke="#E5E7EB" />
                  <XAxis dataKey="term" tick={{ fontSize: 12, fill: '#6B7280' }} tickLine={false} axisLine={{ stroke: '#E5E7EB' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#6B7280' }} tickLine={false} axisLine={false} />
                  <Tooltip />
                  <Legend formatter={(v) => <span className="text-sm text-ink-700">{v}</span>} />
                  <Bar dataKey="Ortalama" fill="#1B1C20" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
                  <Bar dataKey="Geçme oranı" fill="#F5C400" radius={[4, 4, 0, 0]} maxBarSize={48} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardBody>
        )}
      </Card>
      <Card className="mt-4">
        <CardHeader title="Öğrenme çıktısı başarısı (%)" description="Tanımı farklı olan çıktılar “karşılaştırılamaz” olarak işaretlenir." />
        <div className="overflow-x-auto">
          <Table>
            <THead><TR><TH>Dönem</TH>{codes.map((c) => <TH key={c}>{c}</TH>)}</TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.courseId}>
                  <TD className="font-medium">{r.term}</TD>
                  {codes.map((c) => {
                    const o = r.outcomes.find((x) => x.code === c);
                    const cmp = r.outcomeComparability.find((x) => x.code === c);
                    return <TD key={c} className="tabular-nums">{o ? fmtCell(o.achievementPct) : 'Ölçülmedi'}{cmp && !cmp.comparable && <span className="block text-xs text-gold-700">{cmp.note}</span>}</TD>;
                  })}
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      </Card>
      <Card className="mt-4">
        <CardHeader title="İyileştirme eylemleri ve sonuçları" />
        <CardBody className="space-y-2 text-sm">
          {rows.flatMap((r) => r.improvements.map((i) => (
            <p key={i.id}><strong>{r.term}</strong> · {i.outcomeCode ?? '—'} · {i.issue} · {STATUS[i.status]}{i.followUp ? ` · izleme: ${i.followUp.result}${i.followUp.comparable ? ` (${fmtCell(i.followUp.previousValue ?? null)} → ${fmtCell(i.followUp.currentValue ?? null)})` : ' (karşılaştırılabilir değil)'}` : ''}</p>
          )))}
          {!rows.some((r) => r.improvements.length) && <p className="text-muted">Kayıtlı iyileştirme eylemi yok.</p>}
        </CardBody>
      </Card>
    </>
  );
}
