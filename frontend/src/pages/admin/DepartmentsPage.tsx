import { Building2, Pencil, Plus, UserCog } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { ROLE_LABELS, fullName } from '../../lib/roles';
import { adminService, useAdminMutation, useDepartments, useFaculties, useUsers } from '../../services/adminService';
import type { Department } from '../../types';

/** Dekanlık: departments of the own faculty and their heads, on one screen. */
export function DepartmentsPage() {
  const toast = useToast();
  const faculties = useFaculties();
  const faculty = faculties.data?.[0];
  const { data, isLoading, error, refetch } = useDepartments();
  const users = useUsers({ status: 'aktif' });

  const [editing, setEditing] = useState<Department | 'new' | null>(null);
  const [form, setForm] = useState({ code: '', name: '', isActive: true });
  const save = useAdminMutation((v: typeof form & { id?: string }) => adminService.saveDepartment({ faculty: faculty!._id, code: v.code, name: v.name, isActive: v.isActive }, v.id));

  const [target, setTarget] = useState<Department | null>(null);
  const [ending, setEnding] = useState<Department | null>(null);
  const [userId, setUserId] = useState('');
  const [note, setNote] = useState('');
  const assign = useAdminMutation((v: { departmentId: string; userId: string; note?: string }) => adminService.assignHead(v.departmentId, v.userId, v.note));
  const end = useAdminMutation((v: { departmentId: string }) => adminService.endHead(v.departmentId));
  const candidates = useMemo(() => (users.data ?? []).filter((u) => u.role === 'OGRETIM_ELEMANI' || u.role === 'BOLUM_BASKANI'), [users.data]);

  const open = (d: Department | 'new') => {
    setEditing(d);
    setForm(d === 'new' ? { code: '', name: '', isActive: true } : { code: d.code, name: d.name, isActive: d.isActive });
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
  const submitHead = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    try {
      await assign.mutateAsync({ departmentId: target._id, userId, note: note.trim() || undefined });
      toast.success('Bölüm başkanı atandı.');
      setTarget(null);
    } catch (err) {
      toast.error('Atama yapılamadı.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Bölümler ve Başkanlar"
        description={faculty?.name}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => open('new')} disabled={!faculty}>Yeni Bölüm</Button>}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<Building2 className="size-6" />} title="Henüz bölüm yok" description="İlk bölümü ekleyin, ardından başkanını atayın." action={<Button onClick={() => open('new')}>Yeni Bölüm</Button>} />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Bölüm</TH><TH>Bölüm Başkanı</TH><TH>Durum</TH><TH className="text-right">İşlemler</TH></TR></THead>
            <TBody>
              {data.map((d) => (
                <TR key={d._id}>
                  <TD><span className="font-semibold text-ink">{d.name}</span> <span className="text-muted">({d.code})</span></TD>
                  <TD>
                    {d.head ? (
                      <><span className="text-ink">{fullName(d.head.user)}</span><span className="block text-xs text-muted">{formatDate(d.head.assignedAt)} tarihinden beri</span></>
                    ) : <Badge tone="gold">Atanmadı</Badge>}
                  </TD>
                  <TD><Badge tone={d.isActive ? 'success' : 'neutral'}>{d.isActive ? 'Aktif' : 'Pasif'}</Badge></TD>
                  <TD>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant={d.head ? 'secondary' : 'primary'} icon={<UserCog className="size-4" />} onClick={() => { setTarget(d); setUserId(''); setNote(''); }}>{d.head ? 'Başkanı Değiştir' : 'Başkan Ata'}</Button>
                      {d.head && <Button size="sm" variant="ghost" onClick={() => setEnding(d)}>Görevi Sonlandır</Button>}
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => open(d)}>Düzenle</Button>
                    </div>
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
        footer={<><Button variant="secondary" onClick={() => setEditing(null)}>Vazgeç</Button><Button type="submit" form="department-form" loading={save.isPending}>Kaydet</Button></>}
      >
        <form id="department-form" onSubmit={submit} className="space-y-4">
          <TextField label="Bölüm adı" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <TextField label="Bölüm kodu" hint="Kısa kod, örneğin BM" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required maxLength={10} />
          {editing !== 'new' && (
            <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Bölüm aktif</label>
          )}
        </form>
      </Dialog>

      <Dialog
        open={!!target}
        onClose={() => setTarget(null)}
        title={target?.head ? 'Bölüm Başkanını Değiştir' : 'Bölüm Başkanı Ata'}
        description={target?.name}
        busy={assign.isPending}
        footer={<><Button variant="secondary" onClick={() => setTarget(null)}>Vazgeç</Button><Button type="submit" form="head-form" loading={assign.isPending} disabled={!userId}>Ata</Button></>}
      >
        <form id="head-form" onSubmit={submitHead} className="space-y-4">
          <SelectField label="Kişi" value={userId} onChange={(e) => setUserId(e.target.value)} required hint={candidates.length ? 'Listede yoksa önce öğretim elemanı hesabı açın.' : 'Önce Kullanıcılar ekranından öğretim elemanı ekleyin.'}>
            <option value="">Seçin</option>
            {candidates.filter((u) => u._id !== target?.head?.user._id).map((u) => <option key={u._id} value={u._id}>{fullName(u)} ({ROLE_LABELS[u.role]})</option>)}
          </SelectField>
          <TextAreaField label="Not (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </form>
      </Dialog>
      <ConfirmDialog
        open={!!ending}
        title="Bölüm başkanlığını sonlandır"
        description={`${ending?.head ? fullName(ending.head.user) : ''}, ${ending?.name ?? ''} için bölüm başkanlığı yetkilerini hemen kaybeder. Kendi dersleri etkilenmez.`}
        confirmLabel="Görevi Sonlandır"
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
