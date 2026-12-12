import { BookOpen, Search } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { SelectField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { fullName, termName } from '../../lib/roles';
import { useAdminCourses, useTerms } from '../../services/adminService';
import { adminCrumbs } from './AdminLayout';

/**
 * Faculty-wide, read-only list of course offerings. Offerings are opened and
 * closed by department heads ("Ders Açma / Kapatma"); Dekanlık monitors them here.
 */
export function AdminCoursesPage() {
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search.trim(), 300);
  const { data, isLoading, error, refetch } = useAdminCourses(termId || undefined, debounced || undefined);

  return (
    <>
      <PageHeader
        title="Ders Açılışları"
        description="Fakültedeki ders açılışları (salt okunur)."
        breadcrumbs={adminCrumbs('Ders Açılışları')}
      />
      <Card>
        <div className="flex flex-wrap gap-3 border-b border-line p-4">
          <SelectField aria-label="Dönem" value={termId} onChange={(e) => setTermId(e.target.value)} containerClassName="w-60">
            <option value="">Tüm dönemler</option>
            {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)}</option>)}
          </SelectField>
          <TextField aria-label="Ara" placeholder="Ders kodu veya adı" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="w-72" />
        </div>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<BookOpen className="size-6" />} title="Ders bulunamadı" />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Ders</TH><TH>Dönem</TH><TH>Bölüm</TH><TH>Öğretim Elemanları</TH><TH>Durum</TH></TR></THead>
            <TBody>
              {data.map((c) => (
                <TR key={c._id}>
                  <TD><span className="font-semibold text-ink">{c.courseCode}</span> · {c.courseName}</TD>
                  <TD>{c.term ? termName(c.term) : <Badge tone="gold">Dönemi belirlenmemiş ({c.academicYear})</Badge>}</TD>
                  <TD>{c.department?.name ?? '—'}</TD>
                  <TD className="text-xs">{c.instructors.map(fullName).join(', ') || '—'}</TD>
                  <TD><Badge tone={c.offeringStatus === 'AKTIF' ? 'success' : 'neutral'}>{c.offeringStatus === 'AKTIF' ? 'Aktif' : 'Pasif'}</Badge></TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
