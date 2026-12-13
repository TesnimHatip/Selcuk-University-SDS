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
import { CANCEL_POLICY_LABELS } from '../../lib/exams';
import { PlanEditor, PlanSummary, draftOf, planBody, planProblems, type PlanDraft } from '../../components/PlanEditor';
import { formatDateTime } from '../../lib/format';
import { fullName, termName } from '../../lib/roles';
import { adminService, useAdminMutation, usePolicies, useTerms, type InstitutionPolicyInput } from '../../services/adminService';
import { AnalysisThresholdsCard } from './AnalysisThresholdsCard';
import type { CancelPolicy, LetterGrade } from '../../types';

export function PoliciesPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = usePolicies();
  const terms = useTerms();
  const latest = data?.[0];
  const [draft, setDraft] = useState<Omit<InstitutionPolicyInput, 'components' | 'groups' | 'bonusRule' | 'makeupReplacesFinal'> | null>(null);
  const [plan, setPlan] = useState<PlanDraft | null>(null);
  const save = useAdminMutation((v: InstitutionPolicyInput) => adminService.savePolicy(v));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const startNew = () => {
    setPlan(draftOf(latest ?? { components: [{ examType: 'MIDTERM', weight: 40 }, { examType: 'FINAL', weight: 60 }], makeupReplacesFinal: true }));
    setDraft({
      effectiveTermId: null,
      passingScore: latest?.passingScore ?? 50,
      minFinalScore: latest?.minFinalScore ?? null,
      letterGrades: latest?.letterGrades.map((l) => ({ ...l })) ?? [],
      cancelPolicy: latest?.cancelPolicy ?? 'TAM_PUAN',
      note: '',
    });
  };

  const setLetter = (i: number, patch: Partial<LetterGrade>) =>
    setDraft((d) => d && { ...d, letterGrades: d.letterGrades.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  const submit = async () => {
    if (!draft || !plan) return;
    try {
      const r = await save.mutateAsync({ ...draft, ...planBody(plan), note: draft.note?.trim() || undefined });
      toast.success(`Değerlendirme kuralı sürüm ${r.policy.version} kaydedildi.`);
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
        description="Fakültedeki dersler, kendi planı yoksa bu kuralı kullanır. Yeni sürüm kesinleşmiş notları değiştirmez."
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
              {plan && <PlanEditor value={plan} onChange={setPlan} />}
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
              <Table className="min-w-0!">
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
            <Button onClick={submit} loading={save.isPending} disabled={!plan || planProblems(plan).length > 0}>Yeni Sürümü Kaydet</Button>
          </div>
        </Card>
      )}

      {data && (
        <Card>
          <CardHeader title="Kurallar" />
          <Table className="min-w-0!">
            <THead>
              <TR><TH>Sürüm</TH><TH>Yürürlük</TH><TH>Ağırlıklar</TH><TH>Geçme notu</TH><TH>Kaydeden</TH></TR>
            </THead>
            <TBody>
              {data.map((p, i) => (
                <TR key={p._id}>
                  <TD><Badge tone={i === 0 ? 'gold' : 'neutral'}>{i === 0 ? `Geçerli (${p.version})` : p.version}</Badge></TD>
                  <TD>{p.effectiveTerm ? `${termName(p.effectiveTerm)} ve sonrası` : 'Başlangıçtan itibaren'}</TD>
                  <TD className="min-w-64"><PlanSummary plan={p} /></TD>
                  <TD>{p.passingScore}{p.minFinalScore !== null && <span className="block text-xs text-muted">Final en az {p.minFinalScore}</span>}</TD>
                  <TD className="text-xs">{p.createdBy ? fullName(p.createdBy) : '—'}<br />{formatDateTime(p.createdAt)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <AnalysisThresholdsCard className="mt-6" />
    </>
  );
}
