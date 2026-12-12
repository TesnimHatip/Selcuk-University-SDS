import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { TextAreaField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { EXAM_LABELS, formatScore } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { fullName, termName } from '../../lib/roles';
import { courseService, useCourseDetail, useCourseMutation, useTermEvaluation } from '../../services/courseService';
import type { TermStudentResult } from '../../types';

function ResultsTable({ results }: { results: TermStudentResult[] }) {
  const types = results[0]?.components.map((c) => c) ?? [];
  return (
    <Table>
      <THead>
        <TR>
          <TH>Öğrenci No</TH>
          <TH>Ad Soyad</TH>
          {types.map((c) => <TH key={c.examType}>{EXAM_LABELS[c.examType]} (%{c.weight})</TH>)}
          <TH>Dönem Notu</TH>
          <TH>Harf</TH>
          <TH>Sonuç</TH>
          <TH>Açıklama</TH>
        </TR>
      </THead>
      <TBody>
        {results.map((r) => (
          <TR key={r.studentNumber}>
            <TD className="font-mono text-xs">{r.studentNumber}</TD>
            <TD>{r.fullName}</TD>
            {r.components.map((c) => <TD key={c.examType} className="tabular-nums">{formatScore(c.score)}</TD>)}
            <TD className="font-semibold text-ink tabular-nums">{formatScore(r.termScore)}</TD>
            <TD><Badge tone={r.passed ? 'success' : 'danger'}>{r.letter ?? '—'}</Badge></TD>
            <TD>{r.passed ? 'Geçti' : 'Kaldı'}</TD>
            <TD className="text-xs text-muted">{r.notes.join(' · ') || '—'}</TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

/** "Dönem Değerlendirme": weighted term score and letter grade from the versioned rules. */
export function TermEvaluationPage() {
  const { courseId = '' } = useParams();
  const toast = useToast();
  const course = useCourseDetail(courseId);
  const { data, isLoading, error, refetch } = useTermEvaluation(courseId);
  const [confirm, setConfirm] = useState(false);
  const [reason, setReason] = useState('');
  const finalize = useCourseMutation(() => courseService.finalizeTermEvaluation(courseId, reason.trim() || undefined));

  const c = course.data?.course;
  const access = course.data?.access;
  const canFinalize = access?.assignmentRole === 'SORUMLU' && access.writable;
  const policy = data?.preview.policy;

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Dönemler', to: '/akademik-yil' },
          { label: c?.courseCode ?? 'Ders', to: `/dersler/${courseId}` },
          { label: 'Dönem Değerlendirme' },
        ]}
        title="Dönem Değerlendirme"
        description={c ? `${c.courseCode} ${c.courseName} · ${c.term ? termName(c.term) : c.academicYear}` : undefined}
        actions={<ButtonLink to={`/dersler/${courseId}`} variant="secondary">Derse Dön</ButtonLink>}
      />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && policy && (
        <>
          <Card className="mb-6">
            <CardHeader title="Uygulanan kural" />
            <CardBody className="space-y-1 text-sm text-ink-700">
              <p>{policy.components.map((x) => `${EXAM_LABELS[x.examType]} %${x.weight}`).join(' · ')}</p>
              <p className="text-xs text-muted">
                {policy.ders ? `Derse özel plan sürüm ${policy.ders.version}` : 'Kurum varsayılan planı'} · Kurum kuralı{' '}
                {policy.kurum.legacy ? '(Faz 1 sistem ayarları)' : `sürüm ${policy.kurum.version}${policy.kurum.effectiveTerm ? `, ${policy.kurum.effectiveTerm} itibarıyla` : ''}`} · Geçme notu{' '}
                {policy.passingScore}
                {policy.minFinalScore !== null ? ` · Final/Bütünleme alt sınırı ${policy.minFinalScore}` : ''} · Bütünleme {policy.makeupReplacesFinal ? 'finalin yerine geçer' : 'finalin yerine geçmez'}
              </p>
              <p className="text-xs text-muted">Harf notları: {policy.letterGrades.map((l) => `${l.letter} ≥ ${l.minScore}`).join(', ')}</p>
            </CardBody>
          </Card>

          {data.preview.issues.length > 0 && (
            <div className="mb-6 rounded-xl border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink">
              {data.preview.preliminary && (
                <p className="mb-1 font-semibold">Ön değerlendirme: eksik bileşen 0 sayılır, notlar kesin değildir ve kesinleştirilemez.</p>
              )}
              {data.preview.issues.map((i) => <p key={i}>• {i}</p>)}
            </div>
          )}

          {data.finalized && (
            <Card className="mb-6">
              <CardHeader
                title="Kesinleşmiş sonuçlar"
                description={`${formatDateTime(data.finalized.finalizedAt)} · ${fullName(data.finalized.finalizedBy)}${data.finalized.origin === 'DONEM_ARSIVI' ? ' · Dönem arşivlenirken sabitlendi' : ''}`}
                actions={<Badge tone="success"><CheckCircle2 className="size-3.5" /> Kesinleşti</Badge>}
              />
              {data.stale && (
                <div className="flex items-start gap-2 border-b border-line bg-gold-50 px-5 py-3 text-sm text-ink">
                  <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                  Sonuçlar kesinleştikten sonra sınav notlarında değişiklik oldu. Kesinleşmiş sonuçlar kendiliğinden değişmez; gerekirse gerekçe yazarak yeniden kesinleştirin.
                </div>
              )}
              <ResultsTable results={data.finalized.results} />
            </Card>
          )}

          <Card>
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  {data.finalized ? 'Güncel hesaplama' : 'Hesaplanan dönem sonu notları'}
                  {data.preview.preliminary ? <Badge tone="danger">Ön değerlendirme — kesinleşmedi</Badge> : <Badge tone="gold">Önizleme</Badge>}
                </span>
              }
              description={data.preview.letterDistribution.filter((l) => l.count > 0).map((l) => `${l.letter}: ${l.count}`).join(' · ') || undefined}
              actions={
                canFinalize ? (
                  <Button disabled={!data.preview.ready} onClick={() => { setReason(''); setConfirm(true); }}>
                    {data.finalized ? 'Yeniden Kesinleştir' : 'Sonuçları Kesinleştir'}
                  </Button>
                ) : undefined
              }
            />
            {data.preview.results.length === 0 ? <CardBody className="text-sm text-muted">Henüz öğrenci sonucu yok.</CardBody> : <ResultsTable results={data.preview.results} />}
          </Card>
        </>
      )}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={data?.finalized ? 'Sonuçları yeniden kesinleştir' : 'Sonuçları kesinleştir'}
        description="Kesinleşen sonuçlar kural sürümüyle saklanır; sonraki kural değişiklikleri etkilemez."
        busy={finalize.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(false)}>Vazgeç</Button>
            <Button
              loading={finalize.isPending}
              disabled={!!data?.finalized && reason.trim().length < 3}
              onClick={async () => {
                try {
                  await finalize.mutateAsync(undefined);
                  toast.success('Dönem sonu notları kesinleştirildi.');
                  setConfirm(false);
                } catch (err) {
                  toast.error('Kesinleştirilemedi.', getErrorMessage(err));
                }
              }}
            >
              Kesinleştir
            </Button>
          </>
        }
      >
        {data?.finalized && <TextAreaField label="Gerekçe (zorunlu)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />}
      </Dialog>
    </>
  );
}
