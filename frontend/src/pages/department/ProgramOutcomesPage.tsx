import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { api, getErrorMessage, unwrap } from '../../lib/api';
import { isNumericDraft, parseDecimal } from '../../lib/number';
import { formatDateTime } from '../../lib/format';
import { useTerms } from '../../services/adminService';
import { departmentService } from '../../services/departmentService';
import { useDepartmentContext } from './DepartmentLayout';

type PcSet = { _id: string; version: number; outcomes: { code: string; description: string }[]; note?: string; createdByName: string; createdAt: string; effectiveTerm: { academicYear: string; season: string } | null };
type Row = { courseOutcome: string; programOutcome: string; weight: number };
type MapDoc = { _id: string; version: number; definitionVersion: number; programOutcomeSetVersion: number; rows: Row[]; createdByName: string; createdAt: string; note?: string };

const pcApi = {
  sets: (d: string) => unwrap<{ sets: PcSet[] }>(api.get(`/program-outcomes/departments/${d}/sets`)).then((r) => r.sets),
  createSet: (d: string, body: unknown) => unwrap(api.post(`/program-outcomes/departments/${d}/sets`, body)),
  mappings: (d: string, def: string) => unwrap<{ definition: { code: string; name: string; version: number; outcomes: { code: string; description: string }[] }; maps: MapDoc[] }>(api.get(`/program-outcomes/departments/${d}/mappings/${def}`)),
  saveMapping: (d: string, def: string, body: unknown) => unwrap(api.put(`/program-outcomes/departments/${d}/mappings/${def}`, body)),
};

/** /bolum/program-ciktilari — program outcomes (PÇ) and ÖÇ→PÇ shares, entered by the department head. */
export function ProgramOutcomesPage() {
  const { department } = useDepartmentContext();
  const toast = useToast();
  const qc = useQueryClient();
  const terms = useTerms();
  const sets = useQuery({ queryKey: ['pc', department._id, 'sets'], queryFn: () => pcApi.sets(department._id) });
  const defs = useQuery({ queryKey: ['department', department._id, 'definitions'], queryFn: () => departmentService.definitions(department._id) });
  const [setText, setSetText] = useState('');
  const [termId, setTermId] = useState('');
  const [note, setNote] = useState('');
  const [definitionId, setDefinitionId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const mapping = useQuery({ queryKey: ['pc', department._id, 'map', definitionId], queryFn: () => pcApi.mappings(department._id, definitionId), enabled: !!definitionId });
  const latest = sets.data?.[0] ?? null;
  const [grid, setGrid] = useState<Record<string, Record<string, string>>>({});

  useEffect(() => {
    const m = mapping.data?.maps.find((x) => x.programOutcomeSetVersion === latest?.version && x.definitionVersion === mapping.data?.definition.version) ?? null;
    const g: Record<string, Record<string, string>> = {};
    for (const r of m?.rows ?? []) (g[r.courseOutcome] ??= {})[r.programOutcome] = String(Math.round(r.weight * 10000) / 100);
    setGrid(g);
  }, [mapping.data, latest?.version]);

  const rowSum = (o: string) => Object.values(grid[o] ?? {}).reduce((s, v) => s + (parseDecimal(v) || 0), 0);
  const problems = useMemo(() => {
    const out: string[] = [];
    for (const o of Object.keys(grid)) {
      for (const [p, v] of Object.entries(grid[o] ?? {})) {
        const n = parseDecimal(v);
        if (n !== null && (Number.isNaN(n) || n < 0 || n > 100)) out.push(`${o} → ${p}: pay 0 ile 100 arasında bir sayı olmalıdır.`);
      }
      const s = Math.round(rowSum(o) * 100) / 100;
      if (s > 0 && Math.abs(s - 100) > 0.05) out.push(`${o}: paylar toplamı %${s}; %100 olmalı (veya satırı boş bırakın).`);
    }
    return out;
  }, [grid]); // eslint-disable-line react-hooks/exhaustive-deps

  const parsedSet = setText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = /^([^:]+):\s*(.+)$/.exec(l);
      return m ? { code: m[1].trim(), description: m[2].trim() } : null;
    });

  const saveSet = async () => {
    setBusy('set');
    try {
      await pcApi.createSet(department._id, { outcomes: parsedSet, effectiveTermId: termId || null, note: note || undefined });
      toast.success('Program çıktıları yeni sürüm olarak kaydedildi.');
      setSetText('');
      qc.invalidateQueries({ queryKey: ['pc', department._id, 'sets'] });
    } catch (e) {
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const saveMap = async () => {
    if (!latest || !mapping.data) return;
    const rows: Row[] = [];
    for (const [o, cols] of Object.entries(grid)) for (const [p, v] of Object.entries(cols)) {
      const w = parseDecimal(v) ?? 0;
      if (w > 0) rows.push({ courseOutcome: o, programOutcome: p, weight: w / rowSum(o) });
    }
    setBusy('map');
    try {
      await pcApi.saveMapping(department._id, definitionId, { definitionVersion: mapping.data.definition.version, programOutcomeSetVersion: latest.version, rows });
      toast.success('ÖÇ→PÇ eşleştirmesi yeni sürüm olarak kaydedildi.');
      qc.invalidateQueries({ queryKey: ['pc', department._id, 'map', definitionId] });
    } catch (e) {
      toast.error('Kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Program Çıktıları"
        description="Program çıktıları (PÇ) ve ÖÇ katkı payları resmî tanımlardan girilir. Bir ÖÇ’nün payları toplamı %100’dür."
      />
      <div className="space-y-5">
        <Card>
          <CardHeader title="Program çıktısı sürümleri" description={latest ? `Güncel: sürüm ${latest.version} (${latest.outcomes.length} PÇ)` : 'Henüz program çıktısı tanımlanmadı.'} />
          <CardBody className="space-y-3">
            {sets.isLoading && <LoadingState />}
            {!!sets.error && <ErrorState error={sets.error} />}
            {sets.data?.map((s) => (
              <details key={s._id} className="rounded-md border border-line p-3 text-sm" open={s === latest}>
                <summary className="cursor-pointer">Sürüm {s.version} · {s.outcomes.length} PÇ · {s.createdByName} · {formatDateTime(s.createdAt)}{s.effectiveTerm ? ` · yürürlük ${s.effectiveTerm.academicYear} ${s.effectiveTerm.season === 'GUZ' ? 'Güz' : 'Bahar'}` : ''}</summary>
                <ul className="mt-2 space-y-1">{s.outcomes.map((o) => <li key={o.code}><strong>{o.code}</strong> {o.description}</li>)}</ul>
              </details>
            ))}
            <div className="grid gap-3 border-t border-line pt-3 md:grid-cols-2">
              <TextAreaField className="md:col-span-2" label="Yeni sürüm (her satıra “KOD: açıklama”)" rows={5} placeholder={'PÇ1: …\nPÇ2: …'} value={setText} onChange={(e) => setSetText(e.target.value)} hint="Resmî program çıktılarını aynen girin." />
              <SelectField label="Yürürlük dönemi (isteğe bağlı)" value={termId} onChange={(e) => setTermId(e.target.value)}>
                <option value="">Belirtilmedi</option>
                {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{t.academicYear} {t.season === 'GUZ' ? 'Güz' : 'Bahar'}</option>)}
              </SelectField>
              <TextField label="Not (ör. kurul kararı)" value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            {parsedSet.some((x) => x === null) && <p className="text-sm text-danger">Her satır “KOD: açıklama” biçiminde olmalıdır.</p>}
            <div className="flex justify-end">
              <Button icon={<Save className="size-4" />} loading={busy === 'set'} disabled={!parsedSet.length || parsedSet.some((x) => x === null)} onClick={saveSet}>Yeni Sürüm Olarak Kaydet</Button>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Ders ÖÇ → PÇ katkı payları" description="Pay girilmeyen ÖÇ, PÇ hesabına katılmaz." />
          <CardBody className="space-y-3">
            <SelectField containerClassName="max-w-md" label="Ders" value={definitionId} onChange={(e) => setDefinitionId(e.target.value)}>
              <option value="">Seçin</option>
              {defs.data?.map((d) => <option key={d._id} value={d._id}>{d.code} — {d.name} (v{d.version})</option>)}
            </SelectField>
            {!latest && <EmptyState title="Önce program çıktısı sürümü oluşturun" />}
            {mapping.data && latest && (
              <>
                <div className="overflow-x-auto">
                  <Table>
                    <THead>
                      <TR>
                        <TH>ÖÇ (Bologna v{mapping.data.definition.version})</TH>
                        {latest.outcomes.map((p) => <TH key={p.code} title={p.description}>{p.code}</TH>)}
                        <TH>Toplam</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {mapping.data.definition.outcomes.map((o) => (
                        <TR key={o.code}>
                          <TD className="max-w-xs"><strong>{o.code}</strong> <span className="text-xs text-muted">{o.description}</span></TD>
                          {latest.outcomes.map((p) => (
                            <TD key={p.code}>
                              <input
                                aria-label={`${o.code} → ${p.code} pay (%)`}
                                className="h-8 w-16 rounded-md border border-line px-1 text-sm tabular-nums"
                                inputMode="decimal"
                                value={grid[o.code]?.[p.code] ?? ''}
                                onChange={(e) => isNumericDraft(e.target.value) && setGrid((g) => ({ ...g, [o.code]: { ...(g[o.code] ?? {}), [p.code]: e.target.value } }))}
                              />
                            </TD>
                          ))}
                          <TD className="tabular-nums">{rowSum(o.code) ? `%${Math.round(rowSum(o.code) * 100) / 100}` : '—'}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </div>
                {problems.map((p) => <p key={p} className="text-sm text-danger">{p}</p>)}
                <div className="flex justify-end">
                  <Button icon={<Save className="size-4" />} loading={busy === 'map'} disabled={problems.length > 0 || !Object.values(grid).some((c) => Object.values(c).some((v) => (parseDecimal(v) ?? 0) > 0))} onClick={saveMap}>Eşleştirmeyi Kaydet</Button>
                </div>
                <div className="text-sm">
                  <p className="font-medium text-ink">Sürüm geçmişi</p>
                  {mapping.data.maps.length ? mapping.data.maps.map((m) => (
                    <p key={m._id} className="text-muted">Sürüm {m.version} · Bologna v{m.definitionVersion} · PÇ v{m.programOutcomeSetVersion} · {m.rows.length} bağlantı · {m.createdByName} · {formatDateTime(m.createdAt)} {m.definitionVersion !== mapping.data!.definition.version && <Badge tone="gold">eski Bologna sürümü</Badge>}</p>
                  )) : <p className="text-muted">Henüz eşleştirme yok.</p>}
                </div>
              </>
            )}
          </CardBody>
        </Card>
      </div>
    </>
  );
}
