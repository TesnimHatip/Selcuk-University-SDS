import { Building, CalendarPlus, Pencil, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { SEASON_LABELS, TERM_STATUS_LABELS, TERM_STATUS_TONE, fullName, termName } from '../../lib/roles';
import { adminService, useAdminMutation, useFaculties, useTerms } from '../../services/adminService';
import type { AcademicTerm, Faculty, TermSeason, TermStatus } from '../../types';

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
        title="Fakülteler"
        description="Bölümleri, kuralları ve kullanıcıları her fakültenin kendi dekanlığı yönetir."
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
        description="Sınav işlemleri yalnızca açık dönemde yapılır."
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
        description="Dönem taslak olarak eklenir. Hazır olduğunda “Dönemi Aç” ile kullanıma açarsınız."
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

