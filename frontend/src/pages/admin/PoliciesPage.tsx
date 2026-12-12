import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button, IconButton } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { NumberField, SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage, getFieldErrors } from '../../lib/api';
import { CANCEL_POLICY_LABELS, EXAM_LABELS } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { fullName, termName } from '../../lib/roles';
import { adminService, useAdminMutation, usePolicies, useTerms, type InstitutionPolicyInput } from '../../services/adminService';
import type { CancelPolicy, ExamType, LetterGrade, PolicyComponent } from '../../types';
import { adminCrumbs } from './AdminLayout';

const WEIGHTED_TYPES: ExamType[] = ['MIDTERM', 'FINAL', 'PROJECT', 'HOMEWORK', 'PRACTICE', 'QUIZ'];

/** Editor for weighted components, shared by the institution and course-plan forms. */
export function ComponentsEditor({ value, onChange }: { value: PolicyComponent[]; onChange: (v: PolicyComponent[]) => void }) {
  const total = Math.round(value.reduce((s, c) => s + (Number.isFinite(c.weight) ? c.weight : 0), 0) * 100) / 100;
  const unused = WEIGHTED_TYPES.filter((t) => !value.some((c) => c.examType === t));
  return (
    <div className="space-y-2">
      {value.map((c, i) => (
        <div key={c.examType} className="flex items-end gap-2">
          <SelectField
            containerClassName="flex-1"
            label={i === 0 ? 'Bileşen' : undefined}
            value={c.examType}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, examType: e.target.value as ExamType } : x)))}
          >
            {[c.examType, ...unused].map((t) => <option key={t} value={t}>{EXAM_LABELS[t]}</option>)}
          </SelectField>
          <NumberField
            containerClassName="w-32"
            label={i === 0 ? 'Ağırlık (%)' : undefined}
            aria-label="Ağırlık (%)"
            rules={{ label: 'Ağırlık', required: true, min: 0, max: 100 }}
            value={Number.isFinite(c.weight) ? c.weight : null}
            onValueChange={(v) => onChange(value.map((x, j) => (j === i ? { ...x, weight: v ?? Number.NaN } : x)))}
          />
          <IconButton label="Bileşeni kaldır" tone="danger" onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <Trash2 className="size-4" />
          </IconButton>
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <Button size="sm" variant="secondary" icon={<Plus className="size-4" />} disabled={unused.length === 0} onClick={() => onChange([...value, { examType: unused[0], weight: 0 }])}>
          Bileşen Ekle
        </Button>
        <span className={total === 100 ? 'text-sm font-medium text-success' : 'text-sm font-medium text-danger'}>Toplam: %{total}</span>
      </div>
      <p className="text-xs text-muted">Bütünleme ağırlık almaz; aşağıdaki kurala göre finalin yerine geçer. Birden fazla ödev/kısa sınav varsa ağırlık ortalamalarına uygulanır.</p>
    </div>
  );
}

export function PoliciesPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = usePolicies();
  const terms = useTerms();
  const latest = data?.[0];
  const [draft, setDraft] = useState<InstitutionPolicyInput | null>(null);
  const save = useAdminMutation((v: InstitutionPolicyInput) => adminService.savePolicy(v));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const startNew = () =>
    setDraft({
      effectiveTermId: null,
      components: latest?.components.map((c) => ({ ...c })) ?? [{ examType: 'MIDTERM', weight: 40 }, { examType: 'FINAL', weight: 60 }],
      makeupReplacesFinal: latest?.makeupReplacesFinal ?? true,
      passingScore: latest?.passingScore ?? 50,
      minFinalScore: latest?.minFinalScore ?? null,
      letterGrades: latest?.letterGrades.map((l) => ({ ...l })) ?? [],
      cancelPolicy: latest?.cancelPolicy ?? 'TAM_PUAN',
      note: '',
    });

  const setLetter = (i: number, patch: Partial<LetterGrade>) =>
    setDraft((d) => d && { ...d, letterGrades: d.letterGrades.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  const submit = async () => {
    if (!draft) return;
    try {
      const r = await save.mutateAsync({ ...draft, note: draft.note?.trim() || undefined });
      toast.success(`Kurum değerlendirme kuralı sürüm ${r.policy.version} kaydedildi.`, 'Kesinleşmiş dönem sonu sonuçları değişmez.');
      setDraft(null);
      setErrors({});
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error('Kural kaydedilemedi.', getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Değerlendirme Kuralları"
        description="Harf notu aralıkları, sınav ağırlıkları ve iptal soru kuralı. Yeni sürüm kesinleşmiş sonuçları değiştirmez."
        breadcrumbs={adminCrumbs('Değerlendirme Kuralları')}
        actions={!draft && <Button icon={<Plus className="size-4" />} onClick={startNew}>Yeni Sürüm</Button>}
      />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}

      {draft && (
        <Card className="mb-6">
          <CardHeader title="Yeni kural sürümü" description="Önceki sürümler, yürürlük dönemlerinden önceki dönemlerde kullanılmaya devam eder." />
          <CardBody className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <SelectField
                label="Yürürlük dönemi"
                value={draft.effectiveTermId ?? ''}
                onChange={(e) => setDraft({ ...draft, effectiveTermId: e.target.value || null })}
                hint="Bu dönem ve sonraki dönemlerde geçerli olur."
              >
                <option value="">Başlangıçtan itibaren</option>
                {terms.data?.terms.filter((t) => t.status !== 'ARSIV').map((t) => <option key={t._id} value={t._id}>{termName(t)}</option>)}
              </SelectField>
              <ComponentsEditor value={draft.components} onChange={(components) => setDraft({ ...draft, components })} />
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={draft.makeupReplacesFinal} onChange={(e) => setDraft({ ...draft, makeupReplacesFinal: e.target.checked })} />
                Bütünleme notu finalin yerine geçer
              </label>
              <div className="grid grid-cols-2 gap-3">
                <NumberField label="Geçme notu" rules={{ label: 'Geçme notu', required: true, min: 0, max: 100 }} value={draft.passingScore} error={errors.passingScore} onValueChange={(v) => setDraft({ ...draft, passingScore: v ?? Number.NaN })} />
                <NumberField
                  label="Final/Bütünleme alt sınırı"
                  rules={{ label: 'Alt sınır', min: 0, max: 100 }}
                  placeholder="Yok"
                  value={draft.minFinalScore}
                  onValueChange={(v) => setDraft({ ...draft, minFinalScore: v })}
                />
              </div>
              <SelectField label="İptal soru kuralı" value={draft.cancelPolicy} onChange={(e) => setDraft({ ...draft, cancelPolicy: e.target.value as CancelPolicy })}>
                {(Object.keys(CANCEL_POLICY_LABELS) as CancelPolicy[]).map((p) => <option key={p} value={p}>{CANCEL_POLICY_LABELS[p]}</option>)}
              </SelectField>
              <TextAreaField label="Değişiklik notu" value={draft.note ?? ''} onChange={(e) => setDraft({ ...draft, note: e.target.value })} maxLength={300} />
            </div>
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">Harf notu aralıkları</h3>
              <Table className="min-w-0">
                <THead><TR><TH>Harf</TH><TH>Alt sınır</TH><TH>Katsayı</TH><TH /></TR></THead>
                <TBody>
                  {draft.letterGrades.map((l, i) => (
                    <TR key={i}>
                      <TD><TextField aria-label="Harf" value={l.letter} maxLength={2} onChange={(e) => setLetter(i, { letter: e.target.value.toUpperCase() })} /></TD>
                      <TD><NumberField aria-label="Alt sınır" rules={{ label: 'Alt sınır', required: true, min: 0, max: 100 }} value={l.minScore} onValueChange={(v) => setLetter(i, { minScore: v ?? Number.NaN })} /></TD>
                      <TD><NumberField aria-label="Katsayı" rules={{ label: 'Katsayı', required: true, min: 0, max: 4 }} value={l.coefficient} onValueChange={(v) => setLetter(i, { coefficient: v ?? Number.NaN })} /></TD>
                      <TD>
                        <IconButton label="Sil" tone="danger" onClick={() => setDraft({ ...draft, letterGrades: draft.letterGrades.filter((_, j) => j !== i) })}>
                          <Trash2 className="size-4" />
                        </IconButton>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
              <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="size-4" />} onClick={() => setDraft({ ...draft, letterGrades: [...draft.letterGrades, { letter: '', minScore: 0, coefficient: 0 }] })}>
                Harf Notu Ekle
              </Button>
              {errors.letterGrades && <p className="mt-2 text-xs text-danger">{errors.letterGrades}</p>}
            </div>
          </CardBody>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
            <Button variant="secondary" onClick={() => setDraft(null)}>Vazgeç</Button>
            <Button onClick={submit} loading={save.isPending}>Yeni Sürümü Kaydet</Button>
          </div>
        </Card>
      )}

      {data && (
        <Card>
          <CardHeader title="Sürüm geçmişi" description="En son sürüm en üstte." />
          <Table>
            <THead>
              <TR><TH>Sürüm</TH><TH>Yürürlük</TH><TH>Bileşenler</TH><TH>Geçme / Final alt sınırı</TH><TH>Bütünleme</TH><TH>Kaydeden</TH></TR>
            </THead>
            <TBody>
              {data.map((p, i) => (
                <TR key={p._id}>
                  <TD><Badge tone={i === 0 ? 'gold' : 'neutral'}>v{p.version}</Badge></TD>
                  <TD>{p.effectiveTerm ? `${termName(p.effectiveTerm)} ve sonrası` : 'Başlangıçtan itibaren'}</TD>
                  <TD className="text-xs">{p.components.map((c) => `${EXAM_LABELS[c.examType]} %${c.weight}`).join(', ')}</TD>
                  <TD>{p.passingScore} / {p.minFinalScore ?? '—'}</TD>
                  <TD>{p.makeupReplacesFinal ? 'Finalin yerine geçer' : 'Geçmez'}</TD>
                  <TD className="text-xs">{p.createdBy ? fullName(p.createdBy) : '—'}<br />{formatDateTime(p.createdAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
