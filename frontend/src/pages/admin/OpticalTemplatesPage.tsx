import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Building2, Download, Eye, FileUp, Pencil, Plus, ScanLine } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, SelectField, TextField } from '../../components/ui/FormControls';
import { Notice } from '../../components/ui/Notice';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import { adminService, useAdminMutation, useOpticalTemplates, type TemplateInput, type TemplatePreview } from '../../services/adminService';
import type { FieldRange, OpticalField, OpticalTemplate } from '../../types';

/** Same colours as on the drawn form (templateFormService.ts). */
const FIELDS: { key: OpticalField; label: string; optional: boolean; color: string; unit: string }[] = [
  { key: 'studentNumber', label: 'Öğrenci numarası', optional: false, color: '#2563EB', unit: 'hane' },
  { key: 'studentName', label: 'Ad soyad', optional: true, color: '#7C3AED', unit: 'harf' },
  { key: 'bookletType', label: 'Kitapçık', optional: true, color: '#C2410C', unit: 'sütun' },
  { key: 'examType', label: 'Sınav kodu', optional: true, color: '#0F766E', unit: 'hane' },
  { key: 'answers', label: 'Cevaplar', optional: false, color: '#A16207', unit: 'soru' },
];
const widthOf = (r: FieldRange | null) => (r && Number.isFinite(r.endIndex - r.startIndex) ? r.endIndex - r.startIndex + 1 : 0);

const emptyTemplate = (): TemplateInput => ({
  name: '',
  description: '',
  encoding: 'windows-1254',
  fields: { studentNumber: { startIndex: 1, endIndex: 10 }, studentName: { startIndex: 11, endIndex: 35 }, bookletType: { startIndex: 36, endIndex: 36 }, examType: null, answers: { startIndex: 37, endIndex: 136 } },
  answerKeyRule: { enabled: true, studentNumberPattern: '^0+$' },
  form: { optionCount: 5, bookletCount: 4 },
  isDefault: false,
  isActive: true,
  note: '',
});
function fromTemplate(t: OpticalTemplate): TemplateInput {
  const v = t.versions.find((x) => x.version === t.currentVersion) ?? t.versions[t.versions.length - 1];
  return { name: t.name, description: t.description ?? '', encoding: v.encoding, fields: { ...v.fields }, answerKeyRule: { ...v.answerKeyRule }, form: v.form ?? { optionCount: 5, bookletCount: 4 }, isDefault: t.isDefault, isActive: t.isActive, note: '' };
}

/** The reader file's line as a coloured ruler, with real lines below it once a sample file is chosen. */
function ColumnRuler({ fields, active, onHover, lines }: { fields: TemplateInput['fields']; active: OpticalField | null; onHover: (f: OpticalField | null) => void; lines: string[] }) {
  const last = Math.max(10, ...FIELDS.map((f) => fields[f.key]?.endIndex ?? 0).filter(Number.isFinite));
  const owner = (col: number) => FIELDS.filter((f) => { const r = fields[f.key]; return r && col >= r.startIndex && col <= r.endIndex; });
  const columns = Array.from({ length: Math.min(last, 400) }, (_, i) => i + 1);
  return (
    <div className="overflow-x-auto pb-2">
      <div className="inline-block min-w-full font-mono text-[11px] leading-none">
        <div className="flex text-muted" aria-hidden>
          {columns.map((c) => <span key={c} className="w-3 shrink-0 text-center">{c % 10 === 0 ? <span className="relative -left-1">{c}</span> : c % 5 === 0 ? '·' : ''}</span>)}
        </div>
        <div className="mt-1 flex" role="img" aria-label={FIELDS.filter((f) => fields[f.key]).map((f) => `${f.label} sütun ${fields[f.key]!.startIndex}–${fields[f.key]!.endIndex}`).join(', ')}>
          {columns.map((c) => {
            const o = owner(c);
            const clash = o.length > 1;
            return <span key={c} title={`${c}. sütun: ${o.map((x) => x.label).join(' + ') || 'okunmuyor'}`} onMouseEnter={() => onHover(o[0]?.key ?? null)} onMouseLeave={() => onHover(null)} className="h-6 w-3 shrink-0 border-r border-white/40" style={{ background: clash ? '#B91C1C' : o[0]?.color ?? '#E5E7EB', opacity: active && o[0]?.key !== active ? 0.35 : 1 }} />;
          })}
        </div>
        {lines.map((line, n) => (
          <div key={n} className="mt-1 flex whitespace-pre">
            {columns.map((c) => {
              const o = owner(c);
              return <span key={c} className="flex h-5 w-3 shrink-0 items-center justify-center" style={{ color: o[0]?.color ?? '#9CA3AF', fontWeight: o.length ? 600 : 400, background: o.length > 1 ? '#FEE2E2' : undefined, opacity: active && o[0]?.key !== active ? 0.35 : 1 }}>{line[c - 1] ?? ''}</span>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Drawn form; the parts of the active field stand out. */
function FormDrawing({ svg, active }: { svg: string; active: OpticalField | null }) {
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-white">
      {active && <style>{`.form-drawing [data-f]{opacity:.22} .form-drawing [data-f="${active}"]{opacity:1}`}</style>}
      {/* The drawing is produced by our own backend from numbers; its texts are escaped there. */}
      <div className="form-drawing [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}

const PRESET_NAME = 'Teknoloji Fakültesi Optik Formu';

/** The printed, scannable A4 form of a version: exactly what "Optik Form Tarama" reads. */
function ScanFormPreview({ id, version }: { id: string; version: number }) {
  const q = useQuery({ queryKey: ['admin', 'template-scan-form', id, version], queryFn: () => adminService.templateScanFormImage(id, version), staleTime: Infinity, retry: false });
  useEffect(() => () => { if (q.data) URL.revokeObjectURL(q.data); }, [q.data]);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <Notice tone="warning">Form görüntüsü oluşturulamadı: {getErrorMessage(q.error)}</Notice>;
  return <img src={q.data} alt="Taranabilir A4 optik cevap formu" className="w-full rounded-lg border border-line bg-white" />;
}

function TemplateEditor({ id, initial, onClose }: { id?: string; initial: TemplateInput; onClose: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState(initial);
  const [active, setActive] = useState<OpticalField | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [lines, setLines] = useState<string[]>([]);
  const [reading, setReading] = useState<TemplatePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const save = useAdminMutation((v: TemplateInput) => adminService.saveTemplate({ ...v, note: v.note?.trim() || undefined }, id));
  const setField = (key: OpticalField, range: FieldRange | null) => {
    setDraft((d) => ({ ...d, fields: { ...d.fields, [key]: range } }));
    setReading(null);
  };
  const form = draft.form ?? { optionCount: 5, bookletCount: 4 };

  const complete = FIELDS.every((f) => { const r = draft.fields[f.key]; return !r || (Number.isInteger(r.startIndex) && Number.isInteger(r.endIndex) && r.startIndex >= 1 && r.endIndex >= r.startIndex && r.endIndex <= 1000); }) && Number.isInteger(form.optionCount) && form.optionCount >= 2 && form.optionCount <= 5 && Number.isInteger(form.bookletCount) && form.bookletCount >= 0 && form.bookletCount <= 26;
  const drawn = useDebouncedValue(useMemo(() => JSON.stringify({ name: draft.name, fields: draft.fields, form }), [draft.name, draft.fields, form]), 250);
  const drawing = useQuery({ queryKey: ['admin', 'template-drawing', drawn], queryFn: () => adminService.illustrateTemplate(JSON.parse(drawn)), enabled: complete, placeholderData: (p) => p, staleTime: Infinity });

  const chooseFile = async (f: File | null) => {
    setFile(f);
    setReading(null);
    if (!f) return setLines([]);
    const text = new TextDecoder(draft.encoding === 'utf-8' ? 'utf-8' : 'windows-1254').decode(await f.slice(0, 20000).arrayBuffer());
    setLines(text.split(/\r\n|\r|\n/).filter((l) => l.trim()).slice(0, 4));
  };
  const read = async () => {
    if (!file) return;
    setBusy(true);
    try {
      setReading(await adminService.previewTemplate(file, { encoding: draft.encoding, fields: draft.fields, answerKeyRule: draft.answerKeyRule }));
    } catch (err) {
      toast.error('Dosya okunamadı.', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const submit = async () => {
    try {
      const r = await save.mutateAsync({ ...draft, form });
      toast.success(r.versionCreated === false ? 'Şablon bilgileri güncellendi.' : `Şablon kaydedildi (sürüm ${r.template.currentVersion}).`);
      onClose();
    } catch (err) {
      toast.error('Şablon kaydedilemedi.', getErrorMessage(err));
    }
  };
  const errors = drawing.data?.errors ?? [];

  return (
    <>
      <PageHeader
        title={id ? draft.name || 'Şablonu Düzenle' : 'Yeni Optik Şablon'}
        description="Değişiklikler sağdaki çizimde hemen görünür. Kaydedilen düzen yeni sürüm olur; eski sınavlar kendi sürümünü korur."
        actions={
          <>
            <Button variant="secondary" icon={<ArrowLeft className="size-4" />} onClick={onClose}>Vazgeç</Button>
            <Button loading={save.isPending} disabled={!complete || errors.length > 0 || draft.name.trim().length < 2} onClick={submit}>Şablonu Kaydet</Button>
          </>
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader title="Alanlar" description="Okuyucu dosyasındaki sütun numaraları (1’den başlar)." />
            <CardBody className="space-y-3">
              {FIELDS.map((f) => {
                const r = draft.fields[f.key];
                return (
                  <div key={f.key} onMouseEnter={() => setActive(f.key)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(f.key)} onBlur={() => setActive(null)} className="grid items-start gap-x-3 gap-y-2 rounded-lg px-2 py-1.5 hover:bg-page sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_7.5rem]">
                    <span className="flex items-center gap-2 pt-2 text-sm font-medium text-ink"><span className="size-3 rounded-sm" style={{ background: f.color }} aria-hidden />{f.label}</span>
                    {r ? (
                      <>
                        <NumberField aria-label={`${f.label} ilk sütun`} rules={{ label: 'İlk sütun', required: true, integer: true, min: 1, max: 1000 }} value={r.startIndex} onValueChange={(v) => setField(f.key, { ...r, startIndex: v ?? Number.NaN })} />
                        <NumberField aria-label={`${f.label} son sütun`} rules={{ label: 'Son sütun', required: true, integer: true, min: Number.isFinite(r.startIndex) ? r.startIndex : 1, max: 1000 }} value={r.endIndex} onValueChange={(v) => setField(f.key, { ...r, endIndex: v ?? Number.NaN })} />
                        <span className="flex items-center justify-between gap-2 pt-2 text-sm text-muted">{widthOf(r)} {f.unit}{f.optional && <button type="button" className="text-sm text-ink-700 underline" onClick={() => setField(f.key, null)}>Kaldır</button>}</span>
                      </>
                    ) : (
                      <Button size="sm" variant="secondary" className="justify-self-start" icon={<Plus className="size-4" />} onClick={() => { const free = Math.max(0, ...FIELDS.map((x) => draft.fields[x.key]?.endIndex ?? 0).filter(Number.isFinite)) + 1; setField(f.key, { startIndex: free, endIndex: free }); }}>Formda var</Button>
                    )}
                  </div>
                );
              })}
            </CardBody>
            <CardBody className="border-t border-line">
              <ColumnRuler fields={draft.fields} active={active} onHover={setActive} lines={lines} />
              {errors.map((e) => <Notice key={e} tone="danger" className="mt-3">{e}</Notice>)}
              {!errors.length && drawing.data?.warnings.map((w) => <Notice key={w} tone="warning" className="mt-3">{w}</Notice>)}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Form bilgileri" />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <TextField label="Şablon adı" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              <TextField label="Form başlığı (isteğe bağlı)" hint="Ör. Selçuk Üniversitesi Teknoloji Fakültesi" value={form.title ?? ''} maxLength={100} onChange={(e) => setDraft({ ...draft, form: { ...form, title: e.target.value } })} />
              <TextField label="İkinci başlık satırı (isteğe bağlı)" hint="Ör. Bilgisayar Mühendisliği Bölümü · Optik Cevap Formu" value={form.subtitle ?? ''} maxLength={100} onChange={(e) => setDraft({ ...draft, form: { ...form, subtitle: e.target.value } })} />
              <NumberField label="Şık sayısı" rules={{ label: 'Şık sayısı', required: true, integer: true, min: 2, max: 5 }} value={form.optionCount} onValueChange={(v) => setDraft({ ...draft, form: { ...form, optionCount: v ?? Number.NaN } })} />
              <NumberField label="Formdaki kitapçık kodu sayısı" hint="4 ise A, B, C, D" rules={{ label: 'Kitapçık sayısı', required: true, integer: true, min: 0, max: 26 }} value={form.bookletCount} onValueChange={(v) => setDraft({ ...draft, form: { ...form, bookletCount: v ?? Number.NaN } })} />
              <TextField label="Açıklama" value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              <TextField label="Sürüm notu" value={draft.note ?? ''} maxLength={300} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
              <div className="space-y-3 text-sm text-ink sm:col-span-2">
                <label className="flex items-start gap-3"><input type="checkbox" className="mt-0.5 size-4 accent-ink" checked={draft.answerKeyRule.enabled} onChange={(e) => setDraft({ ...draft, answerKeyRule: { ...draft.answerKeyRule, enabled: e.target.checked } })} /><span>Numarası yalnızca sıfır olan satırı cevap anahtarı adayı say<span className="block text-muted">Aday, öğretim elemanı onaylamadan kullanılmaz.</span></span></label>
                <label className="flex items-center gap-3"><input type="checkbox" className="size-4 accent-ink" checked={!!draft.isDefault} onChange={(e) => setDraft({ ...draft, isDefault: e.target.checked })} />Yeni sınavlarda varsayılan olsun</label>
                <label className="flex items-center gap-3"><input type="checkbox" className="size-4 accent-ink" checked={draft.isActive !== false} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} />Kullanımda</label>
                <details>
                  <summary className="cursor-pointer text-ink-700">Gelişmiş ayarlar</summary>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <SelectField label="Karakter kodlaması" value={draft.encoding} onChange={(e) => setDraft({ ...draft, encoding: e.target.value as TemplateInput['encoding'] })}><option value="windows-1254">Windows-1254 (Türkçe)</option><option value="utf-8">UTF-8</option></SelectField>
                    <TextField label="Cevap anahtarı satırı kuralı" disabled={!draft.answerKeyRule.enabled} value={draft.answerKeyRule.studentNumberPattern} onChange={(e) => setDraft({ ...draft, answerKeyRule: { ...draft.answerKeyRule, studentNumberPattern: e.target.value } })} hint="Numara alanına uygulanan düzenli ifade" />
                  </div>
                </details>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Örnek dosyayla dene" description="Dosya kaydedilmez; satırları yukarıdaki cetvelde, okuma sonucu burada görünür." />
            <CardBody>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-medium text-ink hover:bg-page focus-within:outline-2 focus-within:outline-gold-500"><FileUp className="size-4" />{file ? file.name : 'TXT dosyası seç'}<input type="file" accept=".txt" className="sr-only" onChange={(e) => void chooseFile(e.target.files?.[0] ?? null)} /></label>
                <Button variant="dark" disabled={!file || !complete || errors.length > 0} loading={busy} onClick={read}>Dosyayı Oku</Button>
              </div>
              {reading && !reading.ok && <Notice tone="danger" className="mt-4">{reading.message}</Notice>}
              {reading?.ok && (
                <div className="mt-4 space-y-3 text-sm">
                  <p className="text-ink">{reading.recordCount} öğrenci satırı, en fazla {reading.maxAnswerCount} cevap{reading.answerKeyCandidates?.length ? `, ${reading.answerKeyCandidates.length} cevap anahtarı adayı` : ''}.</p>
                  {reading.encoding !== reading.configuredEncoding && <Notice tone="warning">{reading.encodingNote}</Notice>}
                  {reading.warnings?.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
                  <Table className="text-xs">
                    <THead><TR><TH>Numara</TH><TH>Ad soyad</TH><TH>Kitapçık</TH><TH>Kod</TH><TH>Cevaplar</TH></TR></THead>
                    <TBody>{reading.sample?.slice(0, 6).map((r) => <TR key={r.lineNumber}><TD className="font-mono">{r.studentNumber}</TD><TD>{r.studentName}</TD><TD>{r.bookletType}</TD><TD>{r.examTypeCode}</TD><TD className="font-mono tracking-wider">{r.answers.map((a) => a || '·').join('')}</TD></TR>)}</TBody>
                  </Table>
                </div>
              )}
            </CardBody>
          </Card>
        </div>

        <div className="min-w-0 xl:sticky xl:top-24 xl:self-start">
          <h2 className="mb-2 text-sm font-semibold text-ink">Formun görünümü</h2>
          {drawing.data ? <FormDrawing svg={drawing.data.svg} active={active} /> : drawing.error ? <Card><ErrorState error={drawing.error} /></Card> : <Card><LoadingState /></Card>}
          <p className="mt-2 text-xs text-muted">Okuyucu dosyasının sütunlarını gösteren temsili çizimdir. Alanın üzerine gelince formdaki yeri belirginleşir.</p>
          <Notice tone="info" className="mt-3">Kaydedilen her sürüm, aynı alanlardan üretilen köşe işaretli bir A4 cevap formu da içerir. Bu form basılır ve “Optik Form Tarama” ekranında görüntüden okunur. Sınırlar: öğrenci numarası en çok 12, sınav kodu en çok 3 hane, en çok 100 soru, en çok 4 kitapçık (A–D). Soru sayısını her sınavda öğretim elemanı belirler.</Notice>
        </div>
      </div>
    </>
  );
}

export function OpticalTemplatesPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useOpticalTemplates();
  const [editing, setEditing] = useState<{ id?: string; initial: TemplateInput } | null>(null);
  const [view, setView] = useState<{ template: OpticalTemplate; version: number } | null>(null);
  const shown = useQuery({ queryKey: ['admin', 'template-form', view?.template._id, view?.version], queryFn: () => adminService.templateForm(view!.template._id, view!.version), enabled: !!view });
  const [preset, setPreset] = useState(false);
  const [presetDefault, setPresetDefault] = useState(true);
  const addPreset = useAdminMutation((isDefault: boolean) => adminService.addPresetTemplate('teknoloji-fakultesi', isDefault));
  const hasPreset = !!data?.some((t) => t.name === PRESET_NAME);
  const viewedVersion = view?.template.versions.find((v) => v.version === view.version);
  const createPreset = async () => {
    try {
      const r = await addPreset.mutateAsync(presetDefault);
      toast.success(`"${r.template.name}" eklendi (sürüm ${r.template.currentVersion}).`);
      setPreset(false);
      await refetch();
    } catch (err) {
      toast.error('Şablon eklenemedi.', getErrorMessage(err));
    }
  };

  if (editing) return <TemplateEditor id={editing.id} initial={editing.initial} onClose={() => setEditing(null)} />;

  const download = (t: OpticalTemplate, version: number) => adminService.templateFormPdf(t._id, version).catch((e) => toast.error('Form indirilemedi.', getErrorMessage(e)));
  const downloadA4 = (t: OpticalTemplate, version: number) => adminService.templateScanFormPdf(t._id, version).catch((e) => toast.error('Form indirilemedi.', getErrorMessage(e)));
  return (
    <>
      <PageHeader
        title="Optik Form Şablonları"
        description="Optik okuyucu dosyalarının hangi sütununda ne olduğunu ve basılan A4 cevap formunu tanımlar. Öğretim elemanları sınavlarında kullanımdaki şablonları kullanır."
        actions={
          <>
            {data && !hasPreset && <Button variant="secondary" icon={<Building2 className="size-4" />} onClick={() => setPreset(true)}>Hazır Şablon: Teknoloji Fakültesi</Button>}
            <Button icon={<Plus className="size-4" />} onClick={() => setEditing({ initial: emptyTemplate() })}>Yeni Şablon</Button>
          </>
        }
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<ScanLine className="size-6" />} title="Henüz şablon yok" description="İlk şablonu ekleyin; formun çizimini düzenlerken görürsünüz." action={<Button onClick={() => setEditing({ initial: emptyTemplate() })}>Yeni Şablon</Button>} />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Şablon</TH><TH>Soru</TH><TH>Sürüm</TH><TH>A4 form</TH><TH>Durum</TH><TH className="text-right">İşlemler</TH></TR></THead>
            <TBody>
              {data.map((t) => {
                const v = t.versions.find((x) => x.version === t.currentVersion);
                return (
                  <TR key={t._id}>
                    <TD><span className="font-semibold text-ink">{t.name}</span>{t.description && <span className="block max-w-md text-xs text-muted">{t.description}</span>}</TD>
                    <TD className="tabular-nums">{v ? widthOf(v.fields.answers) : '—'}</TD>
                    <TD className="tabular-nums">{t.currentVersion}</TD>
                    <TD>{v?.omrLayout ? <Badge tone="success">Görüntüden okunur</Badge> : <Badge tone="neutral">Yalnızca okuyucu dosyası</Badge>}</TD>
                    <TD><span className="flex flex-wrap gap-1">{t.isDefault && <Badge tone="gold">Varsayılan</Badge>}<Badge tone={t.isActive ? 'success' : 'neutral'}>{t.isActive ? 'Kullanımda' : 'Kullanılmıyor'}</Badge></span></TD>
                    <TD><div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="secondary" icon={<Eye className="size-4" />} onClick={() => setView({ template: t, version: t.currentVersion })}>Önizle</Button>
                      <Button size="sm" variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEditing({ id: t._id, initial: fromTemplate(t) })}>Düzenle</Button>
                    </div></TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog
        open={!!view}
        onClose={() => setView(null)}
        size="lg"
        title={view?.template.name ?? ''}
        footer={view && <><Button variant="secondary" onClick={() => setView(null)}>Kapat</Button><Button variant="secondary" icon={<Download className="size-4" />} onClick={() => download(view.template, view.version)}>Sütun Çizimi (PDF)</Button>{viewedVersion?.omrLayout && <Button icon={<Download className="size-4" />} onClick={() => downloadA4(view.template, view.version)}>A4 Cevap Formu (PDF)</Button>}</>}
      >
        {view && (
          <div className="space-y-4">
            <SelectField label="Sürüm" value={view.version} onChange={(e) => setView({ ...view, version: Number(e.target.value) })}>
              {view.template.versions.slice().reverse().map((v) => <option key={v.version} value={v.version}>Sürüm {v.version}{v.version === view.template.currentVersion ? ' (geçerli)' : ''}, {formatDateTime(v.createdAt)}{typeof v.createdBy === 'object' ? `, ${fullName(v.createdBy)}` : ''}</option>)}
            </SelectField>
            <section aria-label="Taranabilir A4 form" className="space-y-2">
              <h3 className="text-sm font-semibold text-ink">Basılan ve görüntüden okunan A4 form</h3>
              {viewedVersion?.omrLayout ? (
                <>
                  <p className="text-xs text-muted">
                    Öğrenci numarası {viewedVersion.omrLayout.studentNumber.digits} hane{viewedVersion.omrLayout.nameBox ? ', ad soyad ve imza kutusu' : ''}{viewedVersion.omrLayout.booklet ? `, kitapçık (${viewedVersion.omrLayout.booklet.codes.join('/')})` : ''}{viewedVersion.omrLayout.examCode ? `, sınav kodu ${viewedVersion.omrLayout.examCode.digits} hane` : ''}, en çok {viewedVersion.omrLayout.answers.questions} soru, {viewedVersion.omrLayout.answers.options.length} şık. Dört köşe işareti ve üst ortadaki yön çubuğu formun hizalanmasını ve ters taranmasını algılar.
                  </p>
                  <ScanFormPreview id={view.template._id} version={view.version} />
                </>
              ) : (
                <Notice tone="warning">Bu sürüm taranabilir form özelliğinden önce kaydedilmiş veya sınırların dışında. Şablonu düzenleyip kaydedin; yeni sürüm A4 formu da içerir.</Notice>
              )}
            </section>
            {shown.isLoading && <LoadingState />}
            {shown.error && <ErrorState error={shown.error} />}
            {shown.data && (
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-ink">Okuyucu dosyasının sütunları</summary>
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-700">
                  {FIELDS.map((f) => { const r = view.template.versions.find((v) => v.version === view.version)?.fields[f.key]; return r && <li key={f.key} className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: f.color }} aria-hidden />{f.label}: {r.startIndex}–{r.endIndex}</li>; })}
                </ul>
                <div className="mt-3"><FormDrawing svg={shown.data.svg} active={null} /></div>
              </details>
            )}
          </div>
        )}
      </Dialog>

      <Dialog
        open={preset}
        onClose={() => setPreset(false)}
        title="Hazır şablon: Teknoloji Fakültesi Optik Formu"
        footer={<><Button variant="secondary" onClick={() => setPreset(false)}>Vazgeç</Button><Button loading={addPreset.isPending} onClick={createPreset}>Şablonu Ekle</Button></>}
      >
        <div className="space-y-3 text-sm text-ink-700">
          <p>Selçuk Üniversitesi Teknoloji Fakültesi Bilgisayar Mühendisliği Bölümü için resmî optik cevap formu, sürüm 1 olarak kaydedilir. Var olan şablonlar ve sınavlar değişmez.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Öğrenci numarası 10 hane (sütun 1–10), ad soyad 25 harf (11–35), kitapçık A–D (36), sınav kodu 2 hane (37–38), en çok 100 soru (39–138), 5 şık (A–E).</li>
            <li>Köşe işaretli, yön çubuklu, yazdırmaya hazır A4 form; “Optik Form Tarama” bu formu görüntüden okur.</li>
            <li>Soru sayısını her sınavda öğretim elemanı belirler; form o sayıda soruyla basılır.</li>
          </ul>
          <label className="flex items-center gap-3 text-ink"><input type="checkbox" className="size-4 accent-ink" checked={presetDefault} onChange={(e) => setPresetDefault(e.target.checked)} />Fakültenin varsayılan formu olsun (önceki varsayılan şablon kullanımda kalır)</label>
        </div>
      </Dialog>
    </>
  );
}
