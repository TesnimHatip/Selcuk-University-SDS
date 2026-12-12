import { Building, CalendarPlus, Link2, Pencil, Plus, UserCog } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ROLE_LABELS, SEASON_LABELS, TERM_STATUS_LABELS, TERM_STATUS_TONE, fullName, termName } from '../../lib/roles';
import {
  adminService,
  useAdminMutation,
  useDepartments,
  useFaculties,
  useLegacyCourses,
  useTerms,
  useUsers,
} from '../../services/adminService';
import type { AcademicTerm, Department, Faculty, TermSeason, TermStatus } from '../../types';
import { adminCrumbs } from './AdminLayout';

// ------------------------------------------------------------------ Fakülte Yönetimi

export function FacultiesPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useFaculties();
  const [editing, setEditing] = useState<Faculty | 'new' | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const save = useAdminMutation((v: { code: string; name: string; id?: string }) => adminService.saveFaculty({ code: v.code, name: v.name }, v.id));

  const open = (f: Faculty | 'new') => {
    setEditing(f);
    setCode(f === 'new' ? '' : f.code);
    setName(f === 'new' ? '' : f.name);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await save.mutateAsync({ code, name, id: editing && editing !== 'new' ? editing._id : undefined });
      toast.success('Fakülte kaydedildi.');
      setEditing(null);
    } catch (err) {
      toast.error('Fakülte kaydedilemedi.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Fakülte Yönetimi"
        description="Sistem ilk olarak Teknoloji Fakültesi için kurulmuştur; yapı birden fazla fakülteyi destekler."
        breadcrumbs={adminCrumbs('Fakülte Yönetimi')}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => open('new')}>Yeni Fakülte</Button>}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Building className="size-6" />} title="Henüz fakülte tanımlanmadı" />}
        {data && data.length > 0 && (
          <Table>
            <THead>
              <TR><TH>Kod</TH><TH>Fakülte</TH><TH>Durum</TH><TH className="text-right">İşlem</TH></TR>
            </THead>
            <TBody>
              {data.map((f) => (
                <TR key={f._id}>
                  <TD className="font-semibold text-ink">{f.code}</TD>
                  <TD>{f.name}</TD>
                  <TD><Badge tone={f.isActive ? 'success' : 'neutral'}>{f.isActive ? 'Aktif' : 'Pasif'}</Badge></TD>
                  <TD className="text-right">
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => open(f)}>Düzenle</Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Yeni Fakülte' : 'Fakülteyi Düzenle'}
        busy={save.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>Vazgeç</Button>
            <Button type="submit" form="faculty-form" loading={save.isPending}>Kaydet</Button>
          </>
        }
      >
        <form id="faculty-form" onSubmit={submit} className="space-y-4">
          <TextField label="Fakülte kodu" value={code} onChange={(e) => setCode(e.target.value)} required maxLength={10} />
          <TextField label="Fakülte adı" value={name} onChange={(e) => setName(e.target.value)} required />
        </form>
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ Bölüm Yönetimi

export function DepartmentsPage() {
  const toast = useToast();
  const faculties = useFaculties();
  const { data, isLoading, error, refetch } = useDepartments();
  const [editing, setEditing] = useState<Department | 'new' | null>(null);
  const [form, setForm] = useState({ faculty: '', code: '', name: '', isActive: true });
  const save = useAdminMutation((v: typeof form & { id?: string }) => adminService.saveDepartment({ faculty: v.faculty, code: v.code, name: v.name, isActive: v.isActive }, v.id));

  const open = (d: Department | 'new') => {
    setEditing(d);
    setForm(d === 'new' ? { faculty: faculties.data?.[0]?._id ?? '', code: '', name: '', isActive: true } : { faculty: d.faculty._id, code: d.code, name: d.name, isActive: d.isActive });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await save.mutateAsync({ ...form, id: editing && editing !== 'new' ? editing._id : undefined });
      toast.success('Bölüm kaydedildi.');
      setEditing(null);
    } catch (err) {
      toast.error('Bölüm kaydedilemedi.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Bölüm Yönetimi"
        description="Fakültelere bağlı bölümleri tanımlayın. Bölüm başkanı ataması ayrı ekrandan yapılır."
        breadcrumbs={adminCrumbs('Bölüm Yönetimi')}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => open('new')} disabled={!faculties.data?.length}>Yeni Bölüm</Button>}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Building className="size-6" />} title="Henüz bölüm tanımlanmadı" description="Önce bir fakülte oluşturun, ardından bölümleri ekleyin." />}
        {data && data.length > 0 && (
          <Table>
            <THead>
              <TR><TH>Fakülte</TH><TH>Kod</TH><TH>Bölüm</TH><TH>Bölüm Başkanı</TH><TH>Durum</TH><TH className="text-right">İşlem</TH></TR>
            </THead>
            <TBody>
              {data.map((d) => (
                <TR key={d._id}>
                  <TD>{d.faculty?.name}</TD>
                  <TD className="font-semibold text-ink">{d.code}</TD>
                  <TD>{d.name}</TD>
                  <TD>{d.head ? fullName(d.head.user) : <span className="text-muted">Atanmadı</span>}</TD>
                  <TD><Badge tone={d.isActive ? 'success' : 'neutral'}>{d.isActive ? 'Aktif' : 'Pasif'}</Badge></TD>
                  <TD className="text-right">
                    <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => open(d)}>Düzenle</Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Yeni Bölüm' : 'Bölümü Düzenle'}
        busy={save.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>Vazgeç</Button>
            <Button type="submit" form="department-form" loading={save.isPending}>Kaydet</Button>
          </>
        }
      >
        <form id="department-form" onSubmit={submit} className="space-y-4">
          <SelectField label="Fakülte" value={form.faculty} onChange={(e) => setForm({ ...form, faculty: e.target.value })} required>
            {faculties.data?.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
          </SelectField>
          <TextField label="Bölüm kodu" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required maxLength={10} />
          <TextField label="Bölüm adı" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Bölüm aktif
          </label>
        </form>
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ Bölüm Başkanı Atama

export function DepartmentHeadsPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useDepartments();
  const users = useUsers({ status: 'aktif' });
  const [target, setTarget] = useState<Department | null>(null);
  const [ending, setEnding] = useState<Department | null>(null);
  const [userId, setUserId] = useState('');
  const [note, setNote] = useState('');
  const assign = useAdminMutation((v: { departmentId: string; userId: string; note?: string }) => adminService.assignHead(v.departmentId, v.userId, v.note));
  const end = useAdminMutation((v: { departmentId: string }) => adminService.endHead(v.departmentId));

  const candidates = useMemo(
    () => (users.data ?? []).filter((u) => u.role !== 'YARDIMCI_OGRETIM_ELEMANI'),
    [users.data],
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    try {
      await assign.mutateAsync({ departmentId: target._id, userId, note: note.trim() || undefined });
      toast.success('Bölüm başkanı atandı.', 'Kullanıcının bir sonraki isteğinde bölüm yetkileri geçerli olur.');
      setTarget(null);
    } catch (err) {
      toast.error('Atama yapılamadı.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Bölüm Başkanı Atama"
        description="Bölüm Başkanlığı yetkisi yalnızca atandığı bölümde geçerlidir. Önceki başkanlıklar geçmişte saklanır."
        breadcrumbs={adminCrumbs('Bölüm Başkanı Atama')}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<UserCog className="size-6" />} title="Önce bölüm tanımlayın" />}
        {data && data.length > 0 && (
          <Table>
            <THead>
              <TR><TH>Bölüm</TH><TH>Mevcut Başkan</TH><TH>Atanma</TH><TH className="text-right">İşlem</TH></TR>
            </THead>
            <TBody>
              {data.map((d) => (
                <TR key={d._id}>
                  <TD><span className="font-semibold text-ink">{d.code}</span> · {d.name}</TD>
                  <TD>{d.head ? fullName(d.head.user) : <span className="text-muted">Atanmadı</span>}</TD>
                  <TD>{d.head ? formatDateTime(d.head.assignedAt) : '—'}</TD>
                  <TD className="space-x-2 text-right">
                    <Button size="sm" variant="secondary" onClick={() => { setTarget(d); setUserId(''); setNote(''); }}>
                      {d.head ? 'Başkanı Değiştir' : 'Başkan Ata'}
                    </Button>
                    {d.head && (
                      <Button size="sm" variant="ghost" onClick={() => setEnding(d)}>Başkanlığı Sonlandır</Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog
        open={!!target}
        onClose={() => setTarget(null)}
        title={`${target?.name ?? ''} — Bölüm Başkanı Ata`}
        busy={assign.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>Vazgeç</Button>
            <Button type="submit" form="head-form" loading={assign.isPending} disabled={!userId}>Ata</Button>
          </>
        }
      >
        <form id="head-form" onSubmit={submit} className="space-y-4">
          <SelectField label="Kullanıcı" value={userId} onChange={(e) => setUserId(e.target.value)} required>
            <option value="">Seçiniz</option>
            {candidates.map((u) => <option key={u._id} value={u._id}>{fullName(u)} — {ROLE_LABELS[u.role]}</option>)}
          </SelectField>
          <TextAreaField label="Not (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </form>
      </Dialog>
      <ConfirmDialog
        open={!!ending}
        title="Bölüm başkanlığını sonlandır"
        description={`${ending?.head ? fullName(ending.head.user) : ''} için ${ending?.name ?? ''} bölüm başkanlığı sona erecek. Bu kişi başka bölüm başkanlığı yoksa Öğretim Elemanı rolüne döner.`}
        confirmLabel="Sonlandır"
        tone="danger"
        loading={end.isPending}
        onClose={() => setEnding(null)}
        onConfirm={async () => {
          try {
            await end.mutateAsync({ departmentId: ending!._id });
            toast.success('Bölüm başkanlığı sonlandırıldı.');
            setEnding(null);
          } catch (err) {
            toast.error('İşlem yapılamadı.', getErrorMessage(err));
          }
        }}
      />
    </>
  );
}

// ------------------------------------------------------------------ Akademik Dönemler

const NEXT_ACTIONS: Record<TermStatus, { to: TermStatus; label: string; tone: 'primary' | 'danger' }[]> = {
  TASLAK: [{ to: 'ACIK', label: 'Dönemi Aç', tone: 'primary' }],
  ACIK: [{ to: 'KAPALI', label: 'Dönemi Kapat', tone: 'primary' }],
  KAPALI: [
    { to: 'ACIK', label: 'Yeniden Aç', tone: 'primary' },
    { to: 'ARSIV', label: 'Arşivle', tone: 'danger' },
  ],
  ARSIV: [],
};

const TRANSITION_TEXT: Record<TermStatus, string> = {
  TASLAK: '',
  ACIK: 'Dönem açıldığında öğretim elemanları bu dönemin aktif derslerinde sınav işlemleri yapabilir.',
  KAPALI: 'Dönem kapatıldığında bu dönemin dersleri salt okunur olur; sınav ve not değişikliği yapılamaz.',
  ARSIV: 'Arşivleme geri alınamaz. Her dersin dönem sonu sonuçları o anki kurallarla sabitlenir; sonraki kural değişiklikleri arşivi etkilemez.',
};

export function TermsPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useTerms();
  const [creating, setCreating] = useState(false);
  const [year, setYear] = useState('');
  const [season, setSeason] = useState<TermSeason>('GUZ');
  const [action, setAction] = useState<{ term: AcademicTerm; to: TermStatus } | null>(null);
  const [note, setNote] = useState('');
  const create = useAdminMutation((v: { year: string; season: TermSeason }) => adminService.createTerm(v.year, v.season));
  const setStatus = useAdminMutation((v: { id: string; to: TermStatus; note?: string }) => adminService.setTermStatus(v.id, v.to, v.note));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await create.mutateAsync({ year: year.trim(), season });
      toast.success('Dönem taslak olarak oluşturuldu.');
      setCreating(false);
    } catch (err) {
      toast.error('Dönem oluşturulamadı.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Akademik Dönemler"
        description="Güz ve bahar dönemlerini açın, kapatın ve arşivleyin. Durum değişiklikleri işlem kaydına yazılır."
        breadcrumbs={adminCrumbs('Akademik Dönemler')}
        actions={<Button icon={<CalendarPlus className="size-4" />} onClick={() => { setCreating(true); setYear(''); }}>Yeni Dönem</Button>}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.terms.length === 0 && <EmptyState title="Henüz dönem tanımlanmadı" />}
        {data && data.terms.length > 0 && (
          <Table>
            <THead>
              <TR><TH>Akademik Yıl</TH><TH>Dönem</TH><TH>Durum</TH><TH>Son Değişiklik</TH><TH className="text-right">İşlem</TH></TR>
            </THead>
            <TBody>
              {data.terms.map((t) => {
                const last = t.statusHistory[t.statusHistory.length - 1];
                return (
                  <TR key={t._id}>
                    <TD className="font-semibold text-ink">{t.academicYear}</TD>
                    <TD>{SEASON_LABELS[t.season]}</TD>
                    <TD><Badge tone={TERM_STATUS_TONE[t.status]}>{TERM_STATUS_LABELS[t.status]}</Badge></TD>
                    <TD className="text-xs text-muted">
                      {last ? `${formatDateTime(last.changedAt)}${typeof last.changedBy === 'object' ? ` · ${fullName(last.changedBy)}` : ''}` : '—'}
                    </TD>
                    <TD className="space-x-2 text-right">
                      {NEXT_ACTIONS[t.status].map((a) => (
                        <Button key={a.to} size="sm" variant={a.tone === 'danger' ? 'danger' : 'secondary'} onClick={() => { setAction({ term: t, to: a.to }); setNote(''); }}>
                          {a.label}
                        </Button>
                      ))}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="Yeni Akademik Dönem"
        description="Dönem taslak olarak oluşturulur; bölüm başkanları dersleri açtıktan sonra dönemi açabilirsiniz."
        busy={create.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreating(false)}>Vazgeç</Button>
            <Button type="submit" form="term-form" loading={create.isPending}>Oluştur</Button>
          </>
        }
      >
        <form id="term-form" onSubmit={submit} className="space-y-4">
          <TextField label="Akademik yıl" placeholder="2026-2027" value={year} onChange={(e) => setYear(e.target.value)} required />
          <SelectField label="Dönem" value={season} onChange={(e) => setSeason(e.target.value as TermSeason)}>
            <option value="GUZ">Güz Dönemi</option>
            <option value="BAHAR">Bahar Dönemi</option>
          </SelectField>
        </form>
      </Dialog>
      <Dialog
        open={!!action}
        onClose={() => setAction(null)}
        title={action ? `${termName(action.term)}: ${TERM_STATUS_LABELS[action.to]}` : ''}
        busy={setStatus.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setAction(null)}>Vazgeç</Button>
            <Button
              variant={action?.to === 'ARSIV' ? 'danger' : 'dark'}
              loading={setStatus.isPending}
              onClick={async () => {
                try {
                  const r = await setStatus.mutateAsync({ id: action!.term._id, to: action!.to, note: note.trim() || undefined });
                  toast.success('Dönem durumu güncellendi.', r.snapshot ? `${r.snapshot.finalized} dersin dönem sonu sonucu arşive sabitlendi.` : undefined);
                  setAction(null);
                } catch (err) {
                  toast.error('Dönem durumu değiştirilemedi.', getErrorMessage(err));
                }
              }}
            >
              Onayla
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-ink-700">{action && TRANSITION_TEXT[action.to]}</p>
          <TextAreaField label="Açıklama (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </div>
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ Eski Kayıt Eşleştirme

export function LegacyMappingPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useLegacyCourses();
  const terms = useTerms();
  const departments = useDepartments();
  const [choice, setChoice] = useState<Record<string, { termId: string; departmentId: string }>>({});
  const map = useAdminMutation((v: { id: string; termId: string; departmentId: string }) => adminService.mapLegacyCourse(v.id, v.termId, v.departmentId));

  return (
    <>
      <PageHeader
        title="Eski Kayıt Eşleştirme"
        description="Dönemi veya bölümü bilinmeyen eski dersleri doğru döneme ve bölüme bağlayın."
        breadcrumbs={adminCrumbs('Eski Kayıt Eşleştirme')}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Link2 className="size-6" />} title="Eşleştirilmemiş eski kayıt yok" />}
        {data && data.length > 0 && (
          <Table>
            <THead>
              <TR><TH>Ders</TH><TH>Akademik Yıl</TH><TH>Öğretim Elemanları</TH><TH>Dönem</TH><TH>Bölüm</TH><TH className="text-right">İşlem</TH></TR>
            </THead>
            <TBody>
              {data.map((c) => {
                const yearTerms = terms.data?.terms.filter((t) => t.academicYear === c.academicYear) ?? [];
                const sel = choice[c._id] ?? { termId: '', departmentId: '' };
                return (
                  <TR key={c._id}>
                    <TD><span className="font-semibold text-ink">{c.courseCode}</span> · {c.courseName}</TD>
                    <TD>{c.academicYear}</TD>
                    <TD className="text-xs">{c.instructors.map(fullName).join(', ') || '—'}</TD>
                    <TD>
                      <SelectField aria-label="Dönem" value={sel.termId} onChange={(e) => setChoice({ ...choice, [c._id]: { ...sel, termId: e.target.value } })}>
                        <option value="">{yearTerms.length ? 'Dönem seçin' : 'Bu yıl için dönem yok'}</option>
                        {yearTerms.map((t) => <option key={t._id} value={t._id}>{SEASON_LABELS[t.season]}</option>)}
                      </SelectField>
                    </TD>
                    <TD>
                      <SelectField aria-label="Bölüm" value={sel.departmentId} onChange={(e) => setChoice({ ...choice, [c._id]: { ...sel, departmentId: e.target.value } })}>
                        <option value="">Bölüm seçin</option>
                        {departments.data?.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
                      </SelectField>
                    </TD>
                    <TD className="text-right">
                      <Button
                        size="sm"
                        disabled={!sel.termId || !sel.departmentId}
                        loading={map.isPending && map.variables?.id === c._id}
                        onClick={async () => {
                          try {
                            await map.mutateAsync({ id: c._id, ...sel });
                            toast.success(`${c.courseCode} eşleştirildi.`);
                          } catch (err) {
                            toast.error('Eşleştirilemedi.', getErrorMessage(err));
                          }
                        }}
                      >
                        Eşleştir
                      </Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
      <Card className="mt-6">
        <CardHeader title="Bilgi" />
        <CardBody className="text-sm text-ink-700">
          Bir akademik yıl için dönem yoksa önce "Akademik Dönemler" ekranından ilgili dönemi oluşturun. Eşleştirilene kadar eski dersler
          atanmış öğretim elemanlarınca kullanılmaya devam eder.
        </CardBody>
      </Card>
    </>
  );
}
