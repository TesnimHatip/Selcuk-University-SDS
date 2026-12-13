import { KeyRound, Pencil, Plus, Power, Search, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { SelectField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { getErrorMessage, getFieldErrors } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { ROLE_LABELS, fullName, isDean, isTechnical } from '../../lib/roles';
import { adminService, useAdminMutation, useDepartments, useFaculties, useResetRequests, useUsers, type UserFilters, type UserInput } from '../../services/adminService';
import type { Role, User } from '../../types';
import { ResetRequests } from './ResetRequestsPage';
import { TemporaryPasswordDialog } from './TemporaryPasswordDialog';

const ROLE_OPTIONS = Object.entries(ROLE_LABELS) as [Role, string][];
/** Roles the signed-in manager may give. Bölüm Başkanlığı comes only with a head assignment. */
const ASSIGNABLE: Partial<Record<Role, Role[]>> = {
  BILGI_ISLEM: ['DEKANLIK', 'BILGI_ISLEM'],
  DEKANLIK: ['OGRETIM_ELEMANI', 'YARDIMCI_OGRETIM_ELEMANI', 'DEKANLIK'],
  BOLUM_BASKANI: ['OGRETIM_ELEMANI', 'YARDIMCI_OGRETIM_ELEMANI'],
};
const assignableRoles = (me?: User | null) => (me ? ASSIGNABLE[me.role] ?? [] : []).map((r) => [r, ROLE_LABELS[r]] as [Role, string]);
/** Roles that can appear in the manager's list (filter). */
const visibleRoles = (me?: User | null) => ROLE_OPTIONS.filter(([r]) => (me?.role === 'BILGI_ISLEM' ? r === 'DEKANLIK' || r === 'BILGI_ISLEM' : me?.role === 'DEKANLIK' ? r !== 'BILGI_ISLEM' : r === 'OGRETIM_ELEMANI' || r === 'YARDIMCI_OGRETIM_ELEMANI' || r === 'BOLUM_BASKANI'));

const departmentIdOf = (u: User) => (typeof u.department === 'object' && u.department ? u.department._id : (u.department as string | null) ?? '');

function roleTone(role: Role) {
  return role === 'DEKANLIK' ? 'dark' : role === 'BOLUM_BASKANI' ? 'gold' : role === 'YARDIMCI_OGRETIM_ELEMANI' ? 'success' : 'neutral';
}

// ------------------------------------------------------------------ user form

function UserFormDialog({ open, onClose, user }: { open: boolean; onClose: () => void; user?: User }) {
  const toast = useToast();
  const { user: me } = useAuth();
  const dean = isDean(me);
  const technical = isTechnical(me);
  const departments = useDepartments();
  const faculties = useFaculties();
  const editing = !!user;
  const [values, setValues] = useState<UserInput>({ name: '', surname: '', email: '', personnelNumber: '', role: 'OGRETIM_ELEMANI', department: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [created, setCreated] = useState<{ user: User; temporaryPassword: string } | null>(null);

  const createMutation = useAdminMutation(adminService.createUser);
  const updateMutation = useAdminMutation((input: UserInput) => adminService.updateUser(user!._id, input));
  const busy = createMutation.isPending || updateMutation.isPending;

  useEffect(() => {
    if (!open) return;
    setValues(
      user
        ? { name: user.name, surname: user.surname, email: user.email, personnelNumber: user.personnelNumber, department: departmentIdOf(user) }
        : { name: '', surname: '', email: '', personnelNumber: '', role: technical ? 'DEKANLIK' : 'OGRETIM_ELEMANI', department: technical ? '' : departments.data?.[0]?._id ?? '', faculty: technical ? faculties.data?.[0]?._id ?? '' : undefined },
    );
    setErrors({});
    setFormError('');
  }, [open, user, technical, departments.data, faculties.data]);

  const set = (field: keyof UserInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setValues((v) => ({ ...v, [field]: e.target.value }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (values.name.trim().length < 2) next.name = 'Ad en az 2 karakter olmalıdır.';
    if (values.surname.trim().length < 2) next.surname = 'Soyad en az 2 karakter olmalıdır.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())) next.email = 'Geçerli bir e-posta adresi giriniz.';
    if (!/^[0-9A-Za-z-]{3,20}$/.test(values.personnelNumber.trim()))
      next.personnelNumber = 'Personel numarası 3-20 karakter olmalıdır.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length > 0) return;

    const payload = {
      ...values,
      name: values.name.trim(),
      surname: values.surname.trim(),
      email: values.email.trim(),
      personnelNumber: values.personnelNumber.trim(),
      department: values.department || null,
      ...(technical && !editing && values.role === 'DEKANLIK' ? { faculty: values.faculty || null } : { faculty: undefined }),
    };
    try {
      if (editing) {
        await updateMutation.mutateAsync(payload);
        toast.success('Kullanıcı bilgileri güncellendi.');
        onClose();
      } else {
        const result = await createMutation.mutateAsync(payload);
        toast.success('Kullanıcı oluşturuldu.');
        onClose();
        setCreated(result);
      }
    } catch (error) {
      setErrors(getFieldErrors(error));
      setFormError(getErrorMessage(error));
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        busy={busy}
        title={editing ? 'Kullanıcıyı Düzenle' : 'Kullanıcı Ekle'}
        description={
          editing
            ? fullName(user!)
            : 'Kişiye özel, rastgele bir geçici şifre üretilir; ilk girişte değiştirilir.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Vazgeç
            </Button>
            <Button type="submit" form="user-form" loading={busy}>
              {editing ? 'Değişiklikleri Kaydet' : 'Kullanıcıyı Oluştur'}
            </Button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          {formError && (
            <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger">
              {formError}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Ad" required value={values.name} onChange={set('name')} error={errors.name} />
            <TextField label="Soyad" required value={values.surname} onChange={set('surname')} error={errors.surname} />
          </div>
          <TextField
            label="E-posta"
            type="email"
            required
            placeholder="ad.soyad@selcuk.edu.tr"
            value={values.email}
            onChange={set('email')}
            error={errors.email}
          />
          <TextField
            label="Personel Numarası"
            required
            value={values.personnelNumber}
            onChange={set('personnelNumber')}
            error={errors.personnelNumber}
          />
          {technical && !editing && values.role === 'DEKANLIK' && (
            <SelectField label="Fakülte" required value={values.faculty ?? ''} onChange={set('faculty')} error={errors.faculty}>
              <option value="">Seçin</option>
              {faculties.data?.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </SelectField>
          )}
          {!technical && <SelectField label="Bölüm" value={values.department ?? ''} onChange={set('department')} error={errors.department} hint={dean ? 'Dekanlık hesabında yalnızca kişi ders de veriyorsa bölümünü seçin.' : undefined}>
            {dean && <option value="">Bölüm yok (fakülte düzeyi)</option>}
            {departments.data?.map((d) => (
              <option key={d._id} value={d._id}>
                {d.name}
              </option>
            ))}
          </SelectField>}
          {!editing && (
            <SelectField label="Rol" value={values.role} onChange={set('role')} error={errors.role}>
              {assignableRoles(me).map(([role, label]) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </SelectField>
          )}
        </form>
      </Dialog>

      <TemporaryPasswordDialog
        open={!!created}
        onClose={() => setCreated(null)}
        userLabel={created ? `${fullName(created.user)} · ${created.user.email}` : ''}
        password={created?.temporaryPassword ?? ''}
      />
    </>
  );
}

// ------------------------------------------------------------------ role dialog

function RoleDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const toast = useToast();
  const { user: me } = useAuth();
  const [role, setRole] = useState<Role>('OGRETIM_ELEMANI');
  const mutation = useAdminMutation((r: Role) => adminService.setUserRole(user!._id, r));

  useEffect(() => {
    if (user) setRole(user.role);
  }, [user]);

  const save = async () => {
    try {
      await mutation.mutateAsync(role);
      toast.success('Kullanıcı yetkisi güncellendi.', `${fullName(user!)}: ${ROLE_LABELS[role]}`);
      onClose();
    } catch (error) {
      toast.error('Yetki güncellenemedi.', getErrorMessage(error));
    }
  };

  return (
    <Dialog
      open={!!user}
      onClose={onClose}
      busy={mutation.isPending}
      size="sm"
      title="Rolü Değiştir"
      description={user ? fullName(user) : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={mutation.isPending}>
            Vazgeç
          </Button>
          <Button variant="dark" onClick={save} loading={mutation.isPending} disabled={user?.role === role}>
            Kaydet
          </Button>
        </>
      }
    >
      <fieldset className="space-y-2">
        <legend className="sr-only">Yetki</legend>
        {assignableRoles(me).map(([value, label]) => (
          <label
            key={value}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-gold-500 has-[:checked]:bg-gold-50"
          >
            <input
              type="radio"
              name="role"
              value={value}
              checked={role === value}
              onChange={() => setRole(value)}
              className="mt-0.5 accent-ink"
            />
            <span>
              <span className="block text-sm font-medium text-ink">{label}</span>
              <span className="block text-xs text-muted">
                {value === 'DEKANLIK' && 'Fakültenin dönem, bölüm, kural ve şablonlarını yönetir.'}
                {value === 'OGRETIM_ELEMANI' && 'Atandığı derslerde sorumlu veya yardımcı olarak çalışır.'}
                {value === 'YARDIMCI_OGRETIM_ELEMANI' && 'Yalnızca yardımcı olarak atandığı derslerde çalışır; yardımcı atayamaz.'}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}

// ------------------------------------------------------------------ page

export function UsersPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const requests = useResetRequests('BEKLEYEN');
  const tab = params.get('sekme') === 'talepler' ? 'talepler' : 'liste';
  return (
    <>
      <PageHeader title={isTechnical(user) ? 'Yönetici Hesapları' : 'Kullanıcılar'} description={isTechnical(user) ? 'Dekanlık ve Bilgi İşlem hesapları.' : isDean(user) ? 'Fakültenizdeki hesaplar.' : 'Bölümünüzdeki hesaplar.'} />
      <Tabs className="mb-5" label="Kullanıcı bölümleri" value={tab} onChange={(id) => setParams(id === 'talepler' ? { sekme: 'talepler' } : {}, { replace: true })} items={[{ id: 'liste', label: 'Hesaplar' }, { id: 'talepler', label: 'Şifre Talepleri', count: requests.data?.length }]} />
      {tab === 'liste' ? <UserList /> : <ResetRequests />}
    </>
  );
}

function UserList() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<UserFilters['role']>('');
  const [status, setStatus] = useState<UserFilters['status']>('');
  const debouncedSearch = useDebouncedValue(search.trim(), 300);
  const { data, isLoading, isFetching, error, refetch } = useUsers({ search: debouncedSearch, role, status });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | undefined>();
  const [roleTarget, setRoleTarget] = useState<User | null>(null);
  const [statusTarget, setStatusTarget] = useState<User | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [tempPassword, setTempPassword] = useState<{ user: User; password: string } | null>(null);

  const statusMutation = useAdminMutation((u: User) => adminService.setUserStatus(u._id, !u.isActive));
  const resetMutation = useAdminMutation((u: User) => adminService.resetUserPassword(u._id));

  const toggleStatus = async () => {
    if (!statusTarget) return;
    try {
      const { user } = await statusMutation.mutateAsync(statusTarget);
      toast.success(user.isActive ? 'Kullanıcı aktif hale getirildi.' : 'Kullanıcı pasif hale getirildi.', fullName(user));
    } catch (e) {
      toast.error('İşlem gerçekleştirilemedi.', getErrorMessage(e));
    } finally {
      setStatusTarget(null);
    }
  };

  const resetPassword = async () => {
    if (!resetTarget) return;
    try {
      const result = await resetMutation.mutateAsync(resetTarget);
      setTempPassword({ user: result.user, password: result.temporaryPassword });
    } catch (e) {
      toast.error('Şifre sıfırlanamadı.', getErrorMessage(e));
    } finally {
      setResetTarget(null);
    }
  };

  return (
    <>
      <Card>
        <div className="grid gap-3 border-b border-line p-4 sm:grid-cols-[1fr_200px_160px_auto]">
          <TextField
            aria-label="Kullanıcı ara"
            placeholder="Ad, e-posta veya personel no ile ara"
            icon={<Search className="size-4" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <SelectField aria-label="Rol filtresi" value={role} onChange={(e) => setRole(e.target.value as Role | '')}>
            <option value="">Tüm roller</option>
            {visibleRoles(me).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            aria-label="Durum filtresi"
            value={status}
            onChange={(e) => setStatus(e.target.value as UserFilters['status'])}
          >
            <option value="">Tüm durumlar</option>
            <option value="aktif">Aktif</option>
            <option value="pasif">Pasif</option>
          </SelectField>
          <Button icon={<UserPlus className="size-4" />} onClick={() => { setEditing(undefined); setFormOpen(true); }}>Hesap Ekle</Button>
        </div>

        {isLoading && <LoadingState label="Kullanıcılar yükleniyor..." />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && (
          <EmptyState
            icon={<Users className="size-6" />}
            title="Kullanıcı bulunamadı"
            description="Arama veya filtre ölçütlerinizi değiştirmeyi deneyin."
            action={
              <Button variant="secondary" icon={<Plus className="size-4" />} onClick={() => setFormOpen(true)}>
                Hesap Ekle
              </Button>
            }
          />
        )}
        {data && data.length > 0 && (
          <div className={isFetching ? 'opacity-70 transition-opacity' : undefined}>
            <Table>
              <THead>
                <tr>
                  <TH>Ad Soyad</TH>
                  <TH>Personel No</TH>
                  <TH>Rol</TH>
                  <TH>Birim</TH>
                  <TH>Durum</TH>
                  <TH>Son Giriş</TH>
                  <TH className="text-right">İşlemler</TH>
                </tr>
              </THead>
              <TBody>
                {data.map((u) => {
                  const isMe = u._id === me?._id;
                  return (
                    <TR key={u._id}>
                      <TD>
                        <div className="font-medium text-ink">
                          {fullName(u)} {isMe && <span className="text-xs font-normal text-muted">(siz)</span>}
                        </div>
                        <div className="text-xs text-muted">{u.email}</div>
                      </TD>
                      <TD className="tabular-nums">{u.personnelNumber}</TD>
                      <TD>
                        <Badge tone={roleTone(u.role)}>{ROLE_LABELS[u.role]}</Badge>
                      </TD>
                      <TD>{typeof u.department === 'object' && u.department ? u.department.name : typeof u.faculty === 'object' && u.faculty ? u.faculty.name : '—'}</TD>
                      <TD>
                        <div className="flex flex-wrap gap-1">
                          {u.isActive ? <Badge tone="success">Aktif</Badge> : <Badge tone="danger">Pasif</Badge>}
                          {u.mustChangePassword && <Badge>Şifre değişikliği bekliyor</Badge>}
                        </div>
                      </TD>
                      <TD className="text-xs whitespace-nowrap">{formatDateTime(u.lastLoginAt)}</TD>
                      <TD>
                        <div className="flex justify-end gap-1">
                          <IconButton
                            label="Düzenle"
                            onClick={() => {
                              setEditing(u);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="size-4" />
                          </IconButton>
                          <IconButton label="Rolü değiştir" disabled={isMe || isTechnical(me) || u.role === 'BOLUM_BASKANI'} onClick={() => setRoleTarget(u)}>
                            <ShieldCheck className="size-4" />
                          </IconButton>
                          <IconButton label="Geçici şifre oluştur" onClick={() => setResetTarget(u)}>
                            <KeyRound className="size-4" />
                          </IconButton>
                          <IconButton
                            label={u.isActive ? 'Pasif yap' : 'Aktif yap'}
                            tone={u.isActive ? 'danger' : 'success'}
                            disabled={isMe}
                            onClick={() => setStatusTarget(u)}
                          >
                            <Power className="size-4" />
                          </IconButton>
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </div>
        )}
      </Card>

      <UserFormDialog open={formOpen} onClose={() => setFormOpen(false)} user={editing} />
      <RoleDialog user={roleTarget} onClose={() => setRoleTarget(null)} />

      <ConfirmDialog
        open={!!statusTarget}
        onClose={() => setStatusTarget(null)}
        title={statusTarget?.isActive ? 'Kullanıcıyı pasif yap' : 'Kullanıcıyı aktif yap'}
        description={
          statusTarget?.isActive
            ? `${statusTarget ? fullName(statusTarget) : ''} sisteme giriş yapamayacak ve açık oturumları sonlandırılacak.`
            : `${statusTarget ? fullName(statusTarget) : ''} yeniden sisteme giriş yapabilecek.`
        }
        confirmLabel={statusTarget?.isActive ? 'Pasif Yap' : 'Aktif Yap'}
        tone={statusTarget?.isActive ? 'danger' : 'primary'}
        loading={statusMutation.isPending}
        onConfirm={toggleStatus}
      />

      <ConfirmDialog
        open={!!resetTarget}
        onClose={() => setResetTarget(null)}
        title="Geçici şifre oluştur"
        description={`${resetTarget ? fullName(resetTarget) : ''} için yeni bir geçici şifre oluşturulacak. Mevcut şifresi ve açık oturumları geçersiz olacak.`}
        confirmLabel="Şifreyi Sıfırla"
        tone="danger"
        loading={resetMutation.isPending}
        onConfirm={resetPassword}
      />

      <TemporaryPasswordDialog
        open={!!tempPassword}
        onClose={() => setTempPassword(null)}
        userLabel={tempPassword ? `${fullName(tempPassword.user)} · ${tempPassword.user.email}` : ''}
        password={tempPassword?.password ?? ''}
      />
    </>
  );
}
