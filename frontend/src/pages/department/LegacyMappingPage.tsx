import { Link2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { SEASON_LABELS, fullName } from '../../lib/roles';
import { adminService, useAdminMutation, useLegacyCourses, useTerms } from '../../services/adminService';
import { useDepartmentContext } from './DepartmentLayout';

/** Old course records without a term: the department that owns them says which term they belong to. */
export function LegacyMappingPage() {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const { data, isLoading, error, refetch } = useLegacyCourses();
  const terms = useTerms();
  const [choice, setChoice] = useState<Record<string, string>>({});
  const map = useAdminMutation((v: { id: string; termId: string }) => adminService.mapLegacyCourse(v.id, v.termId, department._id));

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Ders Açma ve Görevlendirme', to: '/bolum/dersler' }, { label: 'Eski Ders Kayıtları' }]} title="Eski Ders Kayıtları" description={`Dönemi belirlenmemiş dersleri doğru döneme bağlayın. Ders ${department.name} bölümüne eklenir.`} />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Link2 className="size-6" />} title="Bekleyen eski kayıt yok" />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Ders</TH><TH>Akademik yıl</TH><TH>Öğretim elemanları</TH><TH>Dönem</TH><TH><span className="sr-only">İşlem</span></TH></TR></THead>
            <TBody>
              {data.map((c) => {
                const yearTerms = terms.data?.terms.filter((t) => t.academicYear === c.academicYear) ?? [];
                return (
                  <TR key={c._id}>
                    <TD><span className="font-semibold text-ink">{c.courseCode}</span> {c.courseName}</TD>
                    <TD>{c.academicYear}</TD>
                    <TD>{c.instructors.map(fullName).join(', ') || '—'}</TD>
                    <TD>
                      {yearTerms.length ? (
                        <SelectField aria-label={`${c.courseCode} dönemi`} value={choice[c._id] ?? ''} onChange={(e) => setChoice({ ...choice, [c._id]: e.target.value })}>
                          <option value="">Dönem seçin</option>
                          {yearTerms.map((t) => <option key={t._id} value={t._id}>{SEASON_LABELS[t.season]}</option>)}
                        </SelectField>
                      ) : <span className="text-sm text-muted">Bu yılın dönemi yok; Dekanlık açmalı.</span>}
                    </TD>
                    <TD className="text-right">
                      <Button
                        size="sm"
                        disabled={!choice[c._id]}
                        loading={map.isPending && map.variables?.id === c._id}
                        onClick={async () => {
                          try {
                            await map.mutateAsync({ id: c._id, termId: choice[c._id] });
                            toast.success(`${c.courseCode} döneme bağlandı.`);
                          } catch (err) {
                            toast.error('Eşleştirilemedi.', getErrorMessage(err));
                          }
                        }}
                      >
                        Bağla
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
