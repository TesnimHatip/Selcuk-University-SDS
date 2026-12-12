import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { examLabel } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { TERM_STATUS_LABELS, fullName, termName } from '../../lib/roles';
import { useCompletion } from '../../services/departmentService';
import { departmentCrumbs, useDepartmentContext } from './DepartmentLayout';
import { useTermSelection } from './OfferingsPage';

/** Bölüm Başkanlığı monitoring: exam progress per offering (no student-level data). */
export function CompletionPage() {
  const { department } = useDepartmentContext();
  const { terms, termId, setTermId } = useTermSelection();
  const { data, isLoading, error, refetch } = useCompletion(department._id, termId);

  return (
    <>
      <PageHeader
        title="Sınav Tamamlanma Takibi"
        description="Bölümünüzdeki ders açılışlarının sınav değerlendirme durumu. Öğrenci notları bu ekranda gösterilmez."
        breadcrumbs={departmentCrumbs(department, 'Sınav Tamamlanma Takibi')}
      />
      <Card>
        <div className="border-b border-line p-4">
          <SelectField label="Dönem" value={termId} onChange={(e) => setTermId(e.target.value)} containerClassName="w-60">
            {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)} ({TERM_STATUS_LABELS[t.status]})</option>)}
          </SelectField>
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState title="Bu dönemde açılmış ders yok" />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Ders</TH><TH>Durum</TH><TH>Öğretim Elemanları</TH><TH>Sınavlar</TH><TH>Tamamlanan</TH><TH>Dönem Sonu</TH></TR></THead>
            <TBody>
              {data.map((o) => (
                <TR key={o._id}>
                  <TD><span className="font-semibold text-ink">{o.courseCode}</span> · {o.courseName}</TD>
                  <TD><Badge tone={o.offeringStatus === 'AKTIF' ? 'success' : 'neutral'}>{o.offeringStatus === 'AKTIF' ? 'Aktif' : 'Pasif'}</Badge></TD>
                  <TD className="text-xs">{o.instructors.map(fullName).join(', ') || '—'}</TD>
                  <TD className="text-xs">
                    {o.exams.length === 0 ? '—' : o.exams.map((e) => `${examLabel(e)} (${e.status === 'COMPLETED' ? 'tamamlandı' : 'devam ediyor'})`).join(', ')}
                  </TD>
                  <TD>{o.completedCount} / {o.examCount}</TD>
                  <TD className="text-xs">{o.termEvaluationFinalizedAt ? `Kesinleşti · ${formatDateTime(o.termEvaluationFinalizedAt)}` : 'Kesinleşmedi'}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
