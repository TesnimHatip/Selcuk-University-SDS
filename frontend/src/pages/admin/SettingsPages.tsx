import { Plus, Save, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { SelectField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { isValidAcademicYear } from '../../lib/format';
import { adminCrumbs } from './AdminLayout';
import { useSettingsForm } from './useSettingsForm';

function SaveBar({ dirty, saving, onSave, onReset }: { dirty: boolean; saving: boolean; onSave: () => void; onReset: () => void }) {
  return (
    <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
      {dirty && <span className="text-sm text-muted sm:mr-auto">Kaydedilmemiş değişiklikler var.</span>}
      <Button variant="secondary" onClick={onReset} disabled={!dirty || saving}>
        Değişiklikleri Geri Al
      </Button>
      <Button icon={<Save className="size-4" />} onClick={onSave} loading={saving} disabled={!dirty}>
        Kaydet
      </Button>
    </div>
  );
}

function SettingsShell({
  title,
  description,
  query,
  children,
}: {
  title: string;
  description: string;
  query: { isLoading: boolean; error: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader breadcrumbs={adminCrumbs(title)} title={title} description={description} />
      {query.isLoading && <LoadingState />}
      {!!query.error && <ErrorState error={query.error} onRetry={() => query.refetch()} />}
      {children}
    </>
  );
}

export function SystemSettingsPage() {
  const form = useSettingsForm((s) => ({
    institutionName: s.institutionName,
    activeAcademicYear: s.activeAcademicYear,
    academicYears: s.academicYears,
  }));
  const draft = form.draft;
  const [newYear, setNewYear] = useState('');
  const [yearError, setYearError] = useState('');

  const addYear = () => {
    const value = newYear.trim();
    if (!isValidAcademicYear(value)) return setYearError('Akademik yıl 2027-2028 biçiminde olmalıdır.');
    if (draft!.academicYears.includes(value)) return setYearError('Bu akademik yıl zaten tanımlı.');
    form.setDraft((d) => (d ? { ...d, academicYears: [...d.academicYears, value].sort() } : d));
    setNewYear('');
    setYearError('');
  };

  return (
    <SettingsShell
      title="Sistem Ayarları"
      description="Kurum bilgisi ve akademik yıl tanımları."
      query={form.query}
    >
      {draft && (
        <>
          <Card>
            <CardHeader title="Genel" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Kurum Adı"
                value={draft.institutionName}
                onChange={(e) => form.setDraft((d) => (d ? { ...d, institutionName: e.target.value } : d))}
                error={form.errors.institutionName}
              />
              <SelectField
                label="Aktif Akademik Yıl"
                value={draft.activeAcademicYear}
                onChange={(e) => form.setDraft((d) => (d ? { ...d, activeAcademicYear: e.target.value } : d))}
                error={form.errors.activeAcademicYear}
                hint="Öğretim üyelerine varsayılan olarak bu yıl gösterilir."
              >
                {draft.academicYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </SelectField>
            </CardBody>
          </Card>

          <Card className="mt-6">
            <CardHeader title="Akademik Yıllar" description="Ders oluştururken seçilebilecek akademik yıllar." />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {draft.academicYears.map((y) => (
                  <Badge key={y} tone={y === draft.activeAcademicYear ? 'gold' : 'neutral'} className="py-1 pr-1 pl-3 text-sm">
                    {y}
                    <button
                      type="button"
                      aria-label={`${y} akademik yılını kaldır`}
                      disabled={y === draft.activeAcademicYear}
                      onClick={() =>
                        form.setDraft((d) => (d ? { ...d, academicYears: d.academicYears.filter((x) => x !== y) } : d))
                      }
                      className="ml-1 rounded-full p-0.5 hover:bg-ink/10 disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <X className="size-3.5" />
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="flex max-w-md items-start gap-2">
                <TextField
                  aria-label="Yeni akademik yıl"
                  placeholder="2027-2028"
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addYear();
                    }
                  }}
                  error={yearError || form.errors.academicYears}
                  containerClassName="flex-1"
                />
                <Button variant="secondary" icon={<Plus className="size-4" />} onClick={addYear}>
                  Ekle
                </Button>
              </div>
            </CardBody>
          </Card>
          <SaveBar dirty={form.dirty} saving={form.saving} onSave={form.save} onReset={form.reset} />
        </>
      )}
    </SettingsShell>
  );
}
