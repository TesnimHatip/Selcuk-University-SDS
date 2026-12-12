import { useQuery } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { formatDate, formatDateTime } from '../../lib/format';
import { courseService } from '../../services/courseService';
import { p4 } from '../../services/phase4Service';
import { fmtCell } from './common';

const TERM_STATUS: Record<string, string> = { TASLAK: 'Taslak', ACIK: 'Açık', KAPALI: 'Kapalı', ARSIV: 'Arşivlendi' };

/** /arsiv — terms and the course offerings whose records are preserved. */
export function ArchivePage() {
  const terms = useQuery({ queryKey: ['history', 'terms'], queryFn: p4.archiveTerms });
  const courses = useQuery({ queryKey: ['courses', 'list', 'archive'], queryFn: () => courseService.list({ scope: 'all' }) });
  const [term, setTerm] = useState<string | null>(null);
  if (terms.isLoading) return <LoadingState />;
  if (terms.error) return <Card><ErrorState error={terms.error} /></Card>;
  const list = (courses.data ?? []).filter((c) => !term || c.term?._id === term);
  return (
    <>
      <PageHeader title="Arşiv" description="Geçmiş dönemlerin kayıtları değiştirilmeden saklanır." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {terms.data!.map((t) => (
          <button key={t._id} type="button" onClick={() => setTerm(term === t._id ? null : t._id)} className={`rounded-xl border p-4 text-left ${term === t._id ? 'border-ink bg-white shadow-card' : 'border-line bg-white hover:border-line-strong'}`}>
            <p className="font-semibold text-ink">{t.label}</p>
            <p className="mt-1 text-sm text-muted">{TERM_STATUS[t.status] ?? t.status} · {t.offerings} ders · {t.finalized} kesinleşmiş · {t.reports} arşiv raporu</p>
          </button>
        ))}
      </div>
      <Card className="mt-5">
        <CardHeader title="Dersler" description="Erişiminiz olan dersler (öğretim elemanı olarak atandığınız dersler)." />
        {list.length === 0 ? (
          <EmptyState icon={<Archive className="size-6" />} title="Ders yok" />
        ) : (
          <Table>
            <THead><TR><TH>Ders</TH><TH>Dönem</TH><TH>Durum</TH><TH /></TR></THead>
            <TBody>
              {list.map((c) => (
                <TR key={c._id}>
                  <TD><span className="font-medium">{c.courseCode}</span> — {c.courseName}</TD>
                  <TD>{c.term ? `${c.term.academicYear} ${c.term.season === 'GUZ' ? 'Güz' : 'Bahar'}` : c.academicYear}</TD>
                  <TD>{c.offeringStatus === 'AKTIF' ? <Badge tone="success">Aktif</Badge> : <Badge>Pasif</Badge>}</TD>
                  <TD className="text-right"><ButtonLink size="sm" variant="secondary" to={`/arsiv/${c._id}`}>Arşiv Kaydı</ButtonLink></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}

type ArchiveData = {
  course: { code: string; name: string; academicYear: string; offeringStatus: string; definitionVersion: number | null };
  term: { label: string; status: string } | null;
  access: 'STAFF' | 'DEAN' | 'HEAD';
  bologna: { version: number; approvedAt: string; outcomes: { code: string; description: string }[] } | null;
  assignments: { instructor: { name: string; surname: string; title?: string }; role: string; status: string; assignedAt: string; revokedAt: string | null }[];
  exams: { id: string; label: string; status: string; opticalTemplate: { name: string; version: number } | null; opticalSource: string | null; outcomes: { code: string; description: string }[]; answerKeyVersions: { version: number; source: string; reason?: string; createdByName: string; createdAt: string }[]; outcomeRevisions: number }[];
  termEvaluation: { finalizedAt: string; finalizedBy: { name: string; surname: string } | null; origin: string; policy: { components: { examType: string; weight: number }[]; passingScore: number; kurumVersion: number | null; dersVersion: number | null }; students: number; results?: { studentNumber: string; fullName: string; termScore: number | null; letter: string | null }[] } | null;
  reports: { _id: string; title: string; approvedByName: string; createdAt: string; anonymized: boolean }[];
};

/** /arsiv/:courseId — read-only snapshot bundle of one offering. */
export function OfferingArchivePage() {
  const { courseId = '' } = useParams();
  const q = useQuery({ queryKey: ['history', 'offering', courseId], queryFn: () => p4.offeringArchive(courseId) });
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <Card><ErrorState error={q.error} /></Card>;
  const a = q.data as unknown as ArchiveData;
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Arşiv', to: '/arsiv' }, { label: a.course.code }]}
        title={`${a.course.code} — ${a.course.name}`}
        description={`${a.term ? `${a.term.label} (${TERM_STATUS[a.term.status] ?? a.term.status})` : a.course.academicYear} · Bologna sürümü ${a.course.definitionVersion ?? '—'}${a.access !== 'STAFF' ? ' · yalnızca toplu bilgiler gösterilir' : ''}`}
        actions={<ButtonLink to={`/dersler/${courseId}/donem-karsilastirmasi`} variant="secondary">Dönem Karşılaştırması</ButtonLink>}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Bologna ders tanımı ve öğrenme çıktıları" />
          <CardBody className="text-sm">
            {a.bologna ? (
              <>
                <p className="text-muted">Sürüm {a.bologna.version} · onay {formatDate(a.bologna.approvedAt)}</p>
                <ul className="mt-2 space-y-1">{a.bologna.outcomes.map((o) => <li key={o.code}><strong>{o.code}</strong> {o.description}</li>)}</ul>
              </>
            ) : <p className="text-muted">Bu ders kaydı bir Bologna tanımına bağlı değil.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Öğretim elemanı ve yardımcı atamaları" />
          <CardBody className="space-y-1 text-sm">
            {a.assignments.map((x, i) => (
              <p key={i}>{x.instructor.title ? `${x.instructor.title} ` : ''}{x.instructor.name} {x.instructor.surname} · {x.role === 'SORUMLU' ? 'Sorumlu' : 'Yardımcı'} · {formatDate(x.assignedAt)}{x.revokedAt ? ` → kaldırıldı ${formatDate(x.revokedAt)}` : ''} {x.status === 'KALDIRILDI' && <Badge>Kaldırıldı</Badge>}</p>
            ))}
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Sınavlar, optik şablonlar ve cevap anahtarı sürümleri" />
          <CardBody className="space-y-3 text-sm">
            {a.exams.map((e) => (
              <div key={e.id} className="border-b border-line/60 pb-2">
                <p className="font-medium text-ink">{e.label} · {e.status === 'COMPLETED' ? 'Tamamlandı' : 'Devam ediyor'}{e.opticalTemplate ? ` · şablon ${e.opticalTemplate.name} v${e.opticalTemplate.version}` : ''}{e.opticalSource === 'AI_SCAN' ? ' · görüntüden okundu' : ''} · {e.outcomeRevisions} eşleştirme sürümü</p>
                <p className="text-muted">Çıktılar: {e.outcomes.map((o) => o.code).join(', ') || '—'}</p>
                <p className="text-muted">Cevap anahtarı: {e.answerKeyVersions.map((v) => `v${v.version} (${v.source}, ${v.createdByName}, ${formatDate(v.createdAt)})`).join(' · ') || '—'}</p>
                <Link to={`/sinavlar/${e.id}/analiz`} className="text-sm text-gold-700 underline">Analizi görüntüle</Link>
              </div>
            ))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Kesinleşmiş dönem sonu sonuçları" />
          <CardBody className="text-sm">
            {a.termEvaluation ? (
              <>
                <p>{formatDateTime(a.termEvaluation.finalizedAt)} · {a.termEvaluation.finalizedBy ? `${a.termEvaluation.finalizedBy.name} ${a.termEvaluation.finalizedBy.surname}` : 'Sistem'} · {a.termEvaluation.origin === 'DONEM_ARSIVI' ? 'dönem arşivlenirken' : 'öğretim elemanı'}</p>
                <p className="text-muted">Kural: {a.termEvaluation.policy.components.map((c) => `${c.examType} %${c.weight}`).join(', ')} · geçme {a.termEvaluation.policy.passingScore} · kurum v{a.termEvaluation.policy.kurumVersion ?? '—'} / ders v{a.termEvaluation.policy.dersVersion ?? '—'} · {a.termEvaluation.students} öğrenci</p>
                {a.termEvaluation.results && (
                  <details className="mt-2"><summary className="cursor-pointer text-muted">Öğrenci sonuçları</summary>
                    <Table className="mt-2"><THead><TR><TH>Numara</TH><TH>Ad Soyad</TH><TH>Not</TH><TH>Harf</TH></TR></THead>
                      <TBody>{a.termEvaluation.results.map((r) => <TR key={r.studentNumber}><TD>{r.studentNumber}</TD><TD>{r.fullName}</TD><TD>{fmtCell(r.termScore)}</TD><TD>{r.letter ?? '—'}</TD></TR>)}</TBody>
                    </Table>
                  </details>
                )}
              </>
            ) : <p className="text-muted">Dönem sonu notları kesinleştirilmemiş.</p>}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Onaylı raporlar" />
          <CardBody className="space-y-2 text-sm">
            {a.reports.length ? a.reports.map((r) => (
              <div key={r._id} className="flex flex-wrap items-center gap-2">
                <span>{r.title} · {r.approvedByName} · {formatDateTime(r.createdAt)}</span>
                <span className="ml-auto flex gap-1">{(['pdf', 'xlsx', 'docx'] as const).map((f) => <Button key={f} size="sm" variant="ghost" onClick={() => p4.archivedDownload(r._id, f)}>{f.toUpperCase()}</Button>)}</span>
              </div>
            )) : <p className="text-muted">Arşive kaydedilmiş rapor yok.</p>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
