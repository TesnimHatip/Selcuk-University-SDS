import { Layers, Plus, Trash2 } from 'lucide-react';
import { EXAM_LABELS } from '../lib/exams';
import type { BonusRule, ExamType, PolicyComponent, PolicyGroup, ResolvedPolicy } from '../types';
import { Button, IconButton } from './ui/Button';
import { NumberField, SelectField, TextField } from './ui/FormControls';

const WEIGHTED_TYPES: ExamType[] = ['MIDTERM', 'QUIZ', 'PROJECT', 'HOMEWORK', 'PRACTICE', 'FINAL'];
const COLORS = ['bg-gold-500', 'bg-ink', 'bg-gold-300', 'bg-ink-700', 'bg-gold-700', 'bg-line-strong'];
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => (Number.isFinite(n) ? r2(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) : '?');
const total = (list: { weight: number }[]) => r2(list.reduce((s, c) => s + (Number.isFinite(c.weight) ? c.weight : 0), 0));

/** Editable plan: either flat components or groups with their own inner weights. */
export interface PlanDraft {
  components: PolicyComponent[];
  groups: PolicyGroup[];
  makeupReplacesFinal: boolean;
  bonus: BonusRule;
}

export const draftOf = (p: Pick<ResolvedPolicy, 'components' | 'makeupReplacesFinal'> & { groups?: PolicyGroup[]; bonusRule?: BonusRule | null }): PlanDraft => ({
  components: p.components.map((c) => ({ ...c })),
  groups: (p.groups ?? []).map((g) => ({ ...g, components: g.components.map((c) => ({ ...c })) })),
  makeupReplacesFinal: p.makeupReplacesFinal,
  bonus: p.bonusRule ?? { enabled: false, maxPoints: 5 },
});
/** Request body: only the form that is being edited is sent. */
export const planBody = (d: PlanDraft) => ({
  ...(d.groups.length ? { groups: d.groups } : { components: d.components }),
  makeupReplacesFinal: d.makeupReplacesFinal,
  bonusRule: d.bonus.enabled ? d.bonus : null,
});

export function planProblems(d: PlanDraft): string[] {
  const out: string[] = [];
  if (d.groups.length) {
    for (const g of d.groups) {
      if (!g.label.trim()) out.push('Her grubun bir adı olmalıdır.');
      if (!g.components.length) out.push(`${g.label || 'Grup'} için en az bir bileşen ekleyin.`);
      else if (total(g.components) !== 100) out.push(`${g.label || 'Grup'} iç ağırlıkları ${num(total(g.components))}, toplam 100 olmalı.`);
    }
    if (total(d.groups) !== 100) out.push(`Grup ağırlıkları ${num(total(d.groups))}, toplam 100 olmalı.`);
  } else if (total(d.components) !== 100) out.push(`Ağırlıklar ${num(total(d.components))}, toplam 100 olmalı.`);
  if ([...d.components, ...d.groups, ...d.groups.flatMap((g) => g.components)].some((x) => !Number.isFinite(x.weight)) && (d.groups.length ? d.groups.some((g) => !Number.isFinite(g.weight) || g.components.some((c) => !Number.isFinite(c.weight))) : d.components.some((c) => !Number.isFinite(c.weight)))) out.push('Boş bırakılan ağırlık var.');
  if (d.bonus.enabled && !(d.bonus.maxPoints > 0 && d.bonus.maxPoints <= 100)) out.push('Bonus üst sınırı 0’dan büyük ve en fazla 100 olmalı.');
  return [...new Set(out)];
}

/** Share of every component in the term score. */
export function effectiveWeights(p: { components: PolicyComponent[]; groups?: PolicyGroup[] }) {
  return p.groups?.length ? p.groups.flatMap((g) => g.components.map((c) => ({ examType: c.examType, weight: (g.weight * c.weight) / 100, group: g.label }))) : p.components.map((c) => ({ ...c, group: undefined as string | undefined }));
}

/** Reads a plan at a glance: groups, inner weights and what each component is worth in the end. */
export function PlanSummary({ plan }: { plan: { components: PolicyComponent[]; groups?: PolicyGroup[]; bonusRule?: BonusRule | null } }) {
  const rows = effectiveWeights(plan);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex h-3 overflow-hidden rounded-full bg-line" role="img" aria-label={rows.map((r) => `${EXAM_LABELS[r.examType]} yüzde ${num(r.weight)}`).join(', ')}>
        {rows.map((r, i) => <span key={r.examType} className={COLORS[i % COLORS.length]} style={{ width: `${r.weight}%` }} />)}
      </div>
      {plan.groups?.length ? (
        plan.groups.map((g) => (
          <div key={g.code ?? g.label}>
            <p className="flex justify-between font-medium text-ink"><span>{g.label}</span><span className="tabular-nums">%{num(g.weight)}</span></p>
            <ul className="mt-1 space-y-1 border-l-2 border-line pl-3">
              {g.components.map((c) => (
                <li key={c.examType} className="flex justify-between gap-3 text-ink-700">
                  <span>{EXAM_LABELS[c.examType]} <span className="text-muted">(grup içinde %{num(c.weight)})</span></span>
                  <span className="tabular-nums">{num((g.weight * c.weight) / 100)} puan</span>
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <ul className="space-y-1">{rows.map((r) => <li key={r.examType} className="flex justify-between text-ink-700"><span>{EXAM_LABELS[r.examType]}</span><span className="tabular-nums">%{num(r.weight)}</span></li>)}</ul>
      )}
      {plan.bonusRule?.enabled && <p className="text-ink-700">Bonus: en fazla {num(plan.bonusRule.maxPoints)} puan, ağırlıklı nota sonradan eklenir.</p>}
    </div>
  );
}

function ComponentRows({ value, onChange, used, label }: { value: PolicyComponent[]; onChange: (v: PolicyComponent[]) => void; used: ExamType[]; label: string }) {
  const free = WEIGHTED_TYPES.filter((t) => !used.includes(t));
  const sum = total(value);
  return (
    <div className="space-y-2">
      {value.map((c, i) => (
        <div key={c.examType} className="flex items-start gap-2">
          <SelectField aria-label={`${label} bileşeni`} containerClassName="min-w-0 flex-1" value={c.examType} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, examType: e.target.value as ExamType } : x)))}>
            {[c.examType, ...free].map((t) => <option key={t} value={t}>{EXAM_LABELS[t]}</option>)}
          </SelectField>
          <NumberField aria-label={`${EXAM_LABELS[c.examType]} ağırlığı`} containerClassName="w-28" icon="%" rules={{ label: 'Ağırlık', required: true, min: 0.01, max: 100 }} value={Number.isFinite(c.weight) ? c.weight : null} onValueChange={(v) => onChange(value.map((x, j) => (j === i ? { ...x, weight: v ?? Number.NaN } : x)))} />
          <IconButton label={`${EXAM_LABELS[c.examType]} bileşenini kaldır`} tone="danger" className="mt-1" onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 className="size-4" /></IconButton>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} disabled={!free.length} onClick={() => onChange([...value, { examType: free[0], weight: Math.max(0, r2(100 - sum)) || Number.NaN }])}>Bileşen Ekle</Button>
        <span className={`text-sm font-medium tabular-nums ${sum === 100 ? 'text-success' : 'text-danger'}`}>Toplam {num(sum)} / 100</span>
      </div>
    </div>
  );
}

export function PlanEditor({ value, onChange, maxBonus }: { value: PlanDraft; onChange: (v: PlanDraft) => void; maxBonus?: number | null }) {
  const grouped = value.groups.length > 0;
  const usedTypes = grouped ? value.groups.flatMap((g) => g.components.map((c) => c.examType)) : value.components.map((c) => c.examType);
  const setGroup = (i: number, patch: Partial<PolicyGroup>) => onChange({ ...value, groups: value.groups.map((g, j) => (j === i ? { ...g, ...patch } : g)) });
  const problems = planProblems(value);

  const toGroups = () => {
    const inner = value.components.filter((c) => c.examType !== 'FINAL');
    const final = value.components.filter((c) => c.examType === 'FINAL');
    const sum = total(inner);
    onChange({
      ...value,
      groups: [
        { code: 'DONEM_ICI', label: 'Dönem içi', weight: inner.length ? sum : 40, components: inner.length ? inner.map((c) => ({ ...c, weight: r2((c.weight / sum) * 100) })) : [{ examType: 'MIDTERM', weight: 100 }] },
        { code: 'DONEM_SONU', label: 'Dönem sonu', weight: final.length ? final[0].weight : 60, components: [{ examType: 'FINAL', weight: 100 }] },
      ],
    });
  };
  const toFlat = () => onChange({ ...value, groups: [], components: effectiveWeights(value).map(({ examType, weight }) => ({ examType, weight: Math.round(weight * 10000) / 10000 })) });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-700">{grouped ? 'Önce grupların, sonra grup içindeki bileşenlerin ağırlığını girin.' : 'Her bileşenin dönem notundaki ağırlığını girin.'}</p>
        <Button size="sm" variant="secondary" icon={<Layers className="size-4" />} onClick={grouped ? toFlat : toGroups}>{grouped ? 'Tek Düzeye Çevir' : 'Dönem İçi / Dönem Sonu Gruplarına Ayır'}</Button>
      </div>

      {grouped ? (
        <>
          {value.groups.map((g, i) => (
            <fieldset key={g.code ?? i} className="rounded-xl border border-line p-4">
              <legend className="sr-only">{g.label}</legend>
              <div className="mb-3 flex items-start gap-2 border-b border-line pb-3">
                <TextField label="Grup adı" containerClassName="min-w-0 flex-1" value={g.label} maxLength={60} onChange={(e) => setGroup(i, { label: e.target.value })} />
                <NumberField label="Dönem notundaki payı" containerClassName="w-44" icon="%" rules={{ label: 'Grup ağırlığı', required: true, min: 0.01, max: 100 }} value={Number.isFinite(g.weight) ? g.weight : null} onValueChange={(v) => setGroup(i, { weight: v ?? Number.NaN })} />
                {value.groups.length > 1 && <IconButton label={`${g.label} grubunu kaldır`} tone="danger" className="mt-7" onClick={() => onChange({ ...value, groups: value.groups.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></IconButton>}
              </div>
              <ComponentRows label={g.label} value={g.components} used={usedTypes} onChange={(components) => setGroup(i, { components })} />
            </fieldset>
          ))}
          <div className="flex items-center justify-between">
            <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} disabled={value.groups.length >= 6 || usedTypes.length >= WEIGHTED_TYPES.length} onClick={() => onChange({ ...value, groups: [...value.groups, { code: `GRUP_${Date.now()}`, label: 'Yeni grup', weight: Math.max(0, r2(100 - total(value.groups))) || Number.NaN, components: [{ examType: WEIGHTED_TYPES.find((t) => !usedTypes.includes(t))!, weight: 100 }] }] })}>Grup Ekle</Button>
            <span className={`text-sm font-medium tabular-nums ${total(value.groups) === 100 ? 'text-success' : 'text-danger'}`}>Grup toplamı {num(total(value.groups))} / 100</span>
          </div>
        </>
      ) : (
        <ComponentRows label="Dönem notu" value={value.components} used={usedTypes} onChange={(components) => onChange({ ...value, components })} />
      )}

      {problems.length === 0 && (
        <div className="rounded-xl bg-page p-4">
          <p className="mb-2 text-sm font-medium text-ink">Dönem notuna etkisi</p>
          <PlanSummary plan={value} />
        </div>
      )}
      <div className="space-y-3 border-t border-line pt-4">
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={value.makeupReplacesFinal} onChange={(e) => onChange({ ...value, makeupReplacesFinal: e.target.checked })} />
          <span className="text-ink">Bütünleme notu finalin yerine geçer</span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={value.bonus.enabled} onChange={(e) => onChange({ ...value, bonus: { ...value.bonus, enabled: e.target.checked } })} />
          <span><span className="text-ink">Dönem bonusu verilebilir</span><span className="block text-muted">Ağırlıklı not hesaplandıktan sonra eklenir, ağırlıkları değiştirmez, toplam 100’ü geçemez.</span></span>
        </label>
        {value.bonus.enabled && (
          <NumberField label="Öğrenci başına en fazla bonus" containerClassName="ml-7 w-60" rules={{ label: 'Bonus üst sınırı', required: true, min: 0.5, max: maxBonus ?? 100 }} hint={maxBonus ? `Fakülte sınırı ${num(maxBonus)} puan` : undefined} value={Number.isFinite(value.bonus.maxPoints) ? value.bonus.maxPoints : null} onValueChange={(v) => onChange({ ...value, bonus: { ...value.bonus, maxPoints: v ?? Number.NaN } })} />
        )}
      </div>
      {problems.length > 0 && <ul role="alert" className="space-y-1 text-sm text-danger">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
    </div>
  );
}
