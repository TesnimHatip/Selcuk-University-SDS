import { Scale, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { EXAM_LABELS } from '../../lib/exams';
import { ROLE_LABELS, TERM_STATUS_LABELS, fullName, termName } from '../../lib/roles';
import { useTerms } from '../../services/adminService';
import {
  departmentService,
  useDepartmentInstructors,
  useDepartmentMutation,
  useOfferingAssignments,
  useOfferingPolicy,
  useOfferings,
} from '../../services/departmentService';
import type { OfferingRow, OfferingStatus, PolicyComponent } from '../../types';
import { ComponentsEditor } from '../admin/PoliciesPage';
import { departmentCrumbs, useDepartmentContext } from './DepartmentLayout';

export function useTermSelection() {
  const terms = useTerms();
  const [termId, setTermId] = useState('');
  useEffect(() => {
    if (!termId && terms.data?.terms.length) {
      const open = terms.data.terms.find((t) => t.status === 'ACIK') ?? terms.data.terms.find((t) => t.status === 'TASLAK') ?? terms.data.terms[0];
      setTermId(open._id);
    }
  }, [terms.data, termId]);
  const term = terms.data?.terms.find((t) => t._id === termId) ?? null;
  return { terms, termId, setTermId, term };
}

const CATEGORY = { ZORUNLU: 'Zorunlu', SECMELI: 'Seçmeli' } as const;

export function OfferingsPage() {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const { terms, termId, setTermId, term } = useTermSelection();
  const { data, isLoading, error, refetch } = useOfferings(department._id, termId);
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive' | 'elective'>('all');
  const [assignRow, setAssignRow] = useState<OfferingRow | null>(null);
  const [planRow, setPlanRow] = useState<OfferingRow | null>(null);
  const toggle = useDepartmentMutation((v: { definitionId: string; status: OfferingStatus }) => departmentService.setStatus(department._id, { termId, ...v }));
  const locked = term?.status === 'KAPALI' || term?.status === 'ARSIV';

  const rows = useMemo(
    () =>
      (data ?? []).filter((r) => {
        const active = r.offering?.offeringStatus === 'AKTIF';
        if (filter === 'active') return active;
        if (filter === 'inactive') return !active;
        if (filter === 'elective') return r.definition.category === 'SECMELI';
        return true;
      }),
    [data, filter],
  );
  const activeCount = data?.filter((r) => r.offering?.offeringStatus === 'AKTIF').length ?? 0;

  return (
    <>
      <PageHeader
        title="Ders Açma / Kapatma"
        description="Bu dönem açılacak dersleri seçin. Pasif dersler silinmez."
        breadcrumbs={departmentCrumbs(department, 'Ders Açma / Kapatma')}
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4">
          <SelectField label="Dönem" value={termId} onChange={(e) => setTermId(e.target.value)} containerClassName="w-60">
            {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)} ({TERM_STATUS_LABELS[t.status]})</option>)}
          </SelectField>
          <SelectField label="Göster" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} containerClassName="w-48">
            <option value="all">Tüm dersler</option>
            <option value="active">Aktif dersler</option>
            <option value="inactive">Açılmamış / pasif</option>
            <option value="elective">Seçmeli dersler</option>
          </SelectField>
          <span className="ml-auto text-sm text-muted">{activeCount} / {data?.length ?? 0} ders bu dönem aktif</span>
        </div>
        {locked && <div className="border-b border-line bg-page px-4 py-2 text-sm text-ink-700">Bu dönem {TERM_STATUS_LABELS[term!.status].toLocaleLowerCase('tr-TR')}; ders açma/kapatma yapılamaz.</div>}
        {(isLoading || terms.isLoading) && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState title="Katalogda ders yok" description="Önce Bologna Dersleri ekranından dersleri içe aktarın." />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Kod</TH><TH>Ders</TH><TH>Yarıyıl</TH><TH>Tür</TH><TH>AKTS</TH><TH>Durum</TH><TH>Öğretim Elemanları</TH><TH className="text-right">İşlem</TH></TR></THead>
            <TBody>
              {rows.map((r) => {
                const active = r.offering?.offeringStatus === 'AKTIF';
                return (
                  <TR key={r.definition._id}>
                    <TD className="font-semibold text-ink">{r.definition.code}</TD>
                    <TD>{r.definition.name}{r.definition.sourceStatus === 'KAYNAKTA_YOK' && <Badge tone="danger" className="ml-2">Kaynakta yok</Badge>}</TD>
                    <TD>{r.definition.semester ?? '—'}</TD>
                    <TD>{r.definition.category ? CATEGORY[r.definition.category] : '—'}</TD>
                    <TD>{r.definition.ects ?? '—'}</TD>
                    <TD>
                      <Badge tone={active ? 'success' : 'neutral'}>{r.offering ? (active ? 'Aktif' : 'Pasif') : 'Açılmadı'}</Badge>
                    </TD>
                    <TD className="text-xs">{r.offering?.instructors.map(fullName).join(', ') || '—'}</TD>
                    <TD className="space-x-1 text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant={active ? 'secondary' : 'primary'}
                        disabled={locked}
                        loading={toggle.isPending && toggle.variables?.definitionId === r.definition._id}
                        onClick={async () => {
                          try {
                            await toggle.mutateAsync({ definitionId: r.definition._id, status: active ? 'PASIF' : 'AKTIF' });
                            toast.success(active ? `${r.definition.code} pasif yapıldı.` : `${r.definition.code} bu dönem için açıldı.`);
                          } catch (err) {
                            toast.error('Ders durumu değiştirilemedi.', getErrorMessage(err));
                          }
                        }}
                      >
                        {active ? 'Kapat' : 'Aç'}
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Users className="size-4" />} disabled={!r.offering} onClick={() => setAssignRow(r)}>Ata</Button>
                      <Button size="sm" variant="ghost" icon={<Scale className="size-4" />} disabled={!r.offering} onClick={() => setPlanRow(r)}>Plan</Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <AssignDialog row={assignRow} onClose={() => setAssignRow(null)} />
      <PlanDialog row={planRow} onClose={() => setPlanRow(null)} />
    </>
  );
}

function AssignDialog({ row, onClose }: { row: OfferingRow | null; onClose: () => void }) {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const courseId = row?.offering?._id ?? null;
  const instructors = useDepartmentInstructors(department._id, !!row);
  const assignments = useOfferingAssignments(department._id, courseId);
  const [ids, setIds] = useState<Set<string>>(new Set());
  const save = useDepartmentMutation(() => departmentService.setInstructors(department._id, courseId!, [...ids]));

  useEffect(() => {
    if (assignments.data) {
      setIds(new Set(assignments.data.filter((a) => a.status === 'AKTIF' && a.assignmentRole === 'SORUMLU').map((a) => a.instructor._id)));
    }
  }, [assignments.data]);

  const assistants = assignments.data?.filter((a) => a.status === 'AKTIF' && a.assignmentRole === 'YARDIMCI') ?? [];

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      title={`${row?.definition.code ?? ''} — Öğretim Elemanı Ata`}
      description="Bir derse bir veya birden fazla sorumlu öğretim elemanı atanabilir. Yardımcıları dersin sorumlu öğretim elemanı atar."
      busy={save.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button
            loading={save.isPending}
            onClick={async () => {
              try {
                await save.mutateAsync(undefined);
                toast.success('Öğretim elemanları güncellendi.');
                onClose();
              } catch (err) {
                toast.error('Atama yapılamadı.', getErrorMessage(err));
              }
            }}
          >
            Kaydet
          </Button>
        </>
      }
    >
      {(instructors.isLoading || assignments.isLoading) && <LoadingState />}
      <div className="max-h-72 space-y-1 overflow-y-auto">
        {instructors.data?.map((u) => (
          <label key={u._id} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-page">
            <input
              type="checkbox"
              checked={ids.has(u._id)}
              onChange={() => setIds((s) => { const n = new Set(s); if (n.has(u._id)) n.delete(u._id); else n.add(u._id); return n; })}
            />
            <span className="text-sm text-ink">{fullName(u)}</span>
            <span className="text-xs text-muted">{ROLE_LABELS[u.role]}</span>
          </label>
        ))}
      </div>
      {assistants.length > 0 && <p className="mt-3 text-xs text-muted">Yardımcılar: {assistants.map((a) => fullName(a.instructor)).join(', ')}</p>}
    </Dialog>
  );
}

function PlanDialog({ row, onClose }: { row: OfferingRow | null; onClose: () => void }) {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const courseId = row?.offering?._id ?? null;
  const policy = useOfferingPolicy(department._id, courseId);
  const [components, setComponents] = useState<PolicyComponent[]>([]);
  const [makeup, setMakeup] = useState(true);
  const [note, setNote] = useState('');
  const save = useDepartmentMutation(() => departmentService.savePolicy(department._id, courseId!, { components, makeupReplacesFinal: makeup, note: note.trim() || undefined }));

  useEffect(() => {
    if (policy.data) {
      setComponents(policy.data.policy.components.map((c) => ({ ...c })));
      setMakeup(policy.data.policy.makeupReplacesFinal);
      setNote('');
    }
  }, [policy.data]);

  return (
    <Dialog
      open={!!row}
      onClose={onClose}
      size="lg"
      title={`${row?.definition.code ?? ''} — Değerlendirme Planı`}
      description="Dönem sonu notundaki bileşen ağırlıkları. Yeni plan kesinleşmiş sonuçları değiştirmez."
      busy={save.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Vazgeç</Button>
          <Button
            loading={save.isPending}
            onClick={async () => {
              try {
                await save.mutateAsync(undefined);
                toast.success('Değerlendirme planı kaydedildi.');
                onClose();
              } catch (err) {
                toast.error('Plan kaydedilemedi.', getErrorMessage(err));
              }
            }}
          >
            Kaydet
          </Button>
        </>
      }
    >
      {policy.isLoading && <LoadingState />}
      {policy.data && (
        <div className="space-y-4">
          <p className="text-xs text-muted">
            {policy.data.policy.ders ? `Derse özel plan sürüm ${policy.data.policy.ders.version} kullanılıyor.` : 'Şu an kurum varsayılanı kullanılıyor.'} Kurum kuralı: sürüm{' '}
            {policy.data.policy.kurum.version ?? '—'} (geçme notu {policy.data.policy.passingScore}).
          </p>
          <ComponentsEditor value={components} onChange={setComponents} />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={makeup} onChange={(e) => setMakeup(e.target.checked)} /> Bütünleme notu finalin yerine geçer
          </label>
          <TextAreaField label="Not" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          {policy.data.history.length > 0 && (
            <div className="text-xs text-muted">
              Geçmiş: {policy.data.history.map((h) => `v${h.version} (${h.components.map((c) => `${EXAM_LABELS[c.examType]} %${c.weight}`).join(', ')})`).join(' · ')}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
