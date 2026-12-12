import { Eye, Pencil, Plus, ScanLine } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { fullName } from '../../lib/roles';
import { adminService, useAdminMutation, useOpticalTemplates, type TemplateInput, type TemplatePreview } from '../../services/adminService';
import type { FieldRange, OpticalField, OpticalTemplate } from '../../types';
import { adminCrumbs } from './AdminLayout';

const FIELDS: { key: OpticalField; label: string; optional: boolean }[] = [
  { key: 'studentNumber', label: 'Öğrenci numarası', optional: false },
  { key: 'studentName', label: 'Ad soyad', optional: true },
  { key: 'bookletType', label: 'Kitapçık', optional: true },
  { key: 'examType', label: 'Sınav türü / kodu', optional: true },
  { key: 'answers', label: 'Cevaplar', optional: false },
];

function overlaps(fields: TemplateInput['fields']): string | null {
  const entries = FIELDS.map((f) => [f.label, fields[f.key]] as const).filter((e): e is [string, FieldRange] => !!e[1]);
  for (let i = 0; i < entries.length; i++) {
    const [la, a] = entries[i];
    if (a.endIndex < a.startIndex) return `${la}: bitiş sütunu başlangıçtan küçük olamaz.`;
    for (let j = i + 1; j < entries.length; j++) {
      const [lb, b] = entries[j];
      if (a.startIndex <= b.endIndex && b.startIndex <= a.endIndex) return `${la} ve ${lb} alanlarının sütun aralıkları çakışıyor.`;
    }
  }
  return null;
}

const emptyTemplate = (): TemplateInput => ({
  name: '',
  description: '',
  encoding: 'windows-1254',
  fields: {
    studentNumber: { startIndex: 1, endIndex: 10 },
    studentName: { startIndex: 11, endIndex: 35 },
    bookletType: { startIndex: 36, endIndex: 36 },
    examType: null,
    answers: { startIndex: 38, endIndex: 137 },
  },
  answerKeyRule: { enabled: false, studentNumberPattern: '^0+$' },
  isDefault: false,
  isActive: true,
  note: '',
});

function fromTemplate(t: OpticalTemplate): TemplateInput {
  const v = t.versions.find((x) => x.version === t.currentVersion) ?? t.versions[t.versions.length - 1];
  return { name: t.name, description: t.description ?? '', encoding: v.encoding, fields: { ...v.fields }, answerKeyRule: { ...v.answerKeyRule }, isDefault: t.isDefault, isActive: t.isActive, note: '' };
}

export function OpticalTemplatesPage() {
  const toast = useToast();
  const { data, isLoading, error, refetch } = useOpticalTemplates();
  const [editing, setEditing] = useState<{ id?: string; draft: TemplateInput } | null>(null);
  const [history, setHistory] = useState<OpticalTemplate | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const save = useAdminMutation((v: { id?: string; draft: TemplateInput }) => adminService.saveTemplate({ ...v.draft, note: v.draft.note?.trim() || undefined }, v.id));

  const draft = editing?.draft;
  const overlapError = draft ? overlaps(draft.fields) : null;
  const update = (patch: Partial<TemplateInput>) => setEditing((e) => e && { ...e, draft: { ...e.draft, ...patch } });
  const setField = (key: OpticalField, range: FieldRange | null) => setEditing((e) => e && { ...e, draft: { ...e.draft, fields: { ...e.draft.fields, [key]: range } } });

  const runPreview = async () => {
    if (!draft || !previewFile) return;
    setPreviewing(true);
    try {
      setPreview(await adminService.previewTemplate(previewFile, { encoding: draft.encoding, fields: draft.fields, answerKeyRule: draft.answerKeyRule }));
    } catch (err) {
      toast.error('Önizleme yapılamadı.', getErrorMessage(err));
    } finally {
      setPreviewing(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Optik Form Şablonları"
        description="Optik okuyucu dosyalarının sütun düzeni. Alan düzeni değişince yeni sürüm oluşur; sınavlar kendi sürümünü korur."
        breadcrumbs={adminCrumbs('Optik Form Şablonları')}
        actions={<Button icon={<Plus className="size-4" />} onClick={() => { setEditing({ draft: emptyTemplate() }); setPreview(null); }}>Yeni Şablon</Button>}
      />
      <Card>
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && <EmptyState icon={<ScanLine className="size-6" />} title="Henüz optik şablon yok" description="Sınavlar, şablon tanımlanana kadar sistem ayarlarındaki düzenle okunur." />}
        {data && data.length > 0 && (
          <Table>
            <THead><TR><TH>Şablon</TH><TH>Sürüm</TH><TH>Cevap anahtarı satırı</TH><TH>Durum</TH><TH className="text-right">İşlem</TH></TR></THead>
            <TBody>
              {data.map((t) => {
                const v = t.versions.find((x) => x.version === t.currentVersion);
                return (
                  <TR key={t._id}>
                    <TD>
                      <div className="font-semibold text-ink">{t.name}</div>
                      {t.description && <div className="text-xs text-muted">{t.description}</div>}
                    </TD>
                    <TD><span className="font-semibold">v{t.currentVersion}</span> <span className="text-xs text-muted">geçerli · {t.versions.length} sürüm</span></TD>
                    <TD className="text-xs">{v?.answerKeyRule.enabled ? `Açık (numara: ${v.answerKeyRule.studentNumberPattern})` : 'Kapalı'}</TD>
                    <TD className="space-x-1">
                      {t.isDefault && <Badge tone="gold">Varsayılan</Badge>}
                      <Badge tone={t.isActive ? 'success' : 'neutral'}>{t.isActive ? 'Aktif' : 'Pasif'}</Badge>
                    </TD>
                    <TD className="space-x-2 text-right">
                      <Button size="sm" variant="ghost" icon={<Eye className="size-4" />} onClick={() => setHistory(t)}>Sürümler</Button>
                      <Button size="sm" variant="secondary" icon={<Pencil className="size-4" />} onClick={() => { setEditing({ id: t._id, draft: fromTemplate(t) }); setPreview(null); }}>Düzenle</Button>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing?.id ? 'Şablonu Düzenle (yeni sürüm)' : 'Yeni Optik Şablon'}
        busy={save.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>Vazgeç</Button>
            <Button
              loading={save.isPending}
              disabled={!!overlapError || !draft?.name.trim()}
              onClick={async () => {
                try {
                  const r = await save.mutateAsync(editing!);
                  toast.success(r.versionCreated === false ? 'Şablon bilgileri güncellendi.' : `Optik şablon kaydedildi (v${r.template.currentVersion}).`, r.versionCreated === false ? 'Alan düzeni değişmediği için yeni sürüm oluşturulmadı.' : undefined);
                  setEditing(null);
                } catch (err) {
                  toast.error('Şablon kaydedilemedi.', getErrorMessage(err));
                }
              }}
            >
              Kaydet
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Şablon adı" value={draft.name} onChange={(e) => update({ name: e.target.value })} required />
              <SelectField label="Karakter kodlaması (UTF-8 değilse)" value={draft.encoding} onChange={(e) => update({ encoding: e.target.value as TemplateInput['encoding'] })}>
                <option value="windows-1254">Windows-1254 (Türkçe)</option>
                <option value="utf-8">UTF-8</option>
              </SelectField>
            </div>
            <TextField label="Açıklama" value={draft.description ?? ''} onChange={(e) => update({ description: e.target.value })} />
            <div>
              <h3 className="mb-2 text-sm font-semibold text-ink">Alan konumları (1'den başlayan sütun numaraları, uçlar dahil)</h3>
              <div className="space-y-2">
                {FIELDS.map((f) => {
                  const r = draft.fields[f.key];
                  return (
                    <div key={f.key} className="flex flex-wrap items-center gap-2">
                      <span className="w-40 text-sm text-ink">{f.label}</span>
                      {f.optional && (
                        <label className="flex items-center gap-1 text-xs text-muted">
                          <input type="checkbox" checked={!!r} onChange={(e) => setField(f.key, e.target.checked ? { startIndex: 1, endIndex: 1 } : null)} /> Var
                        </label>
                      )}
                      {r && (
                        <>
                          <NumberField aria-label={`${f.label} başlangıç`} containerClassName="w-28" rules={{ label: 'Başlangıç', required: true, integer: true, min: 1, max: 2000 }} value={r.startIndex} onValueChange={(v) => setField(f.key, { ...r, startIndex: v ?? Number.NaN })} />
                          <span className="text-muted">–</span>
                          <NumberField aria-label={`${f.label} bitiş`} containerClassName="w-28" rules={{ label: 'Bitiş', required: true, integer: true, min: Number.isFinite(r.startIndex) ? r.startIndex : 1, max: 2000 }} value={r.endIndex} onValueChange={(v) => setField(f.key, { ...r, endIndex: v ?? Number.NaN })} />
                          {f.key === 'answers' && Number.isFinite(r.endIndex - r.startIndex) && <span className="text-xs text-muted">{r.endIndex - r.startIndex + 1} soru</span>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {overlapError && <p className="mt-2 text-xs font-medium text-danger">{overlapError}</p>}
            </div>
            <div className="rounded-lg border border-line p-3">
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" checked={draft.answerKeyRule.enabled} onChange={(e) => update({ answerKeyRule: { ...draft.answerKeyRule, enabled: e.target.checked } })} />
                Cevap anahtarı satırlarını ayır
              </label>
              <p className="mt-1 text-xs text-muted">Öğrenci numarası bu kurala uyan satırlar öğrenci sayılmaz; öğretim elemanına "cevap anahtarı adayı" olarak gösterilir ve onaylanmadan kullanılmaz.</p>
              {draft.answerKeyRule.enabled && (
                <TextField className="mt-2" label="Öğrenci numarası kuralı (düzenli ifade)" value={draft.answerKeyRule.studentNumberPattern} onChange={(e) => update({ answerKeyRule: { ...draft.answerKeyRule, studentNumberPattern: e.target.value } })} hint="Örnek: ^0+$ (yalnızca sıfırlardan oluşan numaralar)" />
              )}
            </div>
            <div className="flex flex-wrap gap-4 text-sm text-ink">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!draft.isDefault} onChange={(e) => update({ isDefault: e.target.checked })} /> Varsayılan şablon</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={draft.isActive !== false} onChange={(e) => update({ isActive: e.target.checked })} /> Aktif</label>
            </div>
            <TextAreaField label="Sürüm notu" value={draft.note ?? ''} onChange={(e) => update({ note: e.target.value })} maxLength={300} />

            <div className="rounded-lg border border-gold-200 bg-gold-50/40 p-3">
              <h3 className="text-sm font-semibold text-ink">Ayrıştırma önizlemesi</h3>
              <p className="text-xs text-muted">Örnek bir optik .txt dosyası seçin; dosya kaydedilmez, yalnızca bu ayarlarla nasıl okunacağı gösterilir.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input type="file" accept=".txt" onChange={(e) => setPreviewFile(e.target.files?.[0] ?? null)} className="text-sm" />
                <Button size="sm" variant="dark" disabled={!previewFile || !!overlapError} loading={previewing} onClick={runPreview}>Önizle</Button>
              </div>
              {preview && !preview.ok && <p className="mt-2 text-sm text-danger">{preview.message} (satır sayısı {preview.lineCount}, en uzun satır {preview.maxLineLength} karakter)</p>}
              {preview?.ok && (
                <div className="mt-3 space-y-2 text-sm">
                  <p>
                    {preview.recordCount} öğrenci kaydı · en fazla {preview.maxAnswerCount} cevap · okunan kodlama {preview.encoding} · en uzun satır {preview.maxLineLength} karakter
                    {preview.answerKeyCandidates?.length ? ` · ${preview.answerKeyCandidates.length} cevap anahtarı adayı` : ''}
                  </p>
                  {preview.encodingNote && <p className={preview.encoding === preview.configuredEncoding ? 'text-xs text-muted' : 'text-xs font-medium text-gold-700'}>{preview.encodingNote}</p>}
                  {preview.answerKeyCandidates?.map((c) => (
                    <p key={c.lineNumber} className="font-mono text-xs">Satır {c.lineNumber}: anahtar adayı, kitapçık {c.bookletType || '?'} — {c.answers.map((a) => a || '·').join('')}</p>
                  ))}
                  <Table className="min-w-0 text-xs">
                    <THead><TR><TH>Satır</TH><TH>Numara</TH><TH>Ad soyad</TH><TH>Kit.</TH><TH>Kod</TH><TH>Cevaplar</TH></TR></THead>
                    <TBody>
                      {preview.sample?.slice(0, 8).map((r) => (
                        <TR key={r.lineNumber}>
                          <TD>{r.lineNumber}</TD><TD className="font-mono">{r.studentNumber}</TD><TD>{r.studentName}</TD><TD>{r.bookletType}</TD><TD>{r.examTypeCode}</TD>
                          <TD className="font-mono">{r.answers.map((a) => a || '·').join('')}</TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                  {preview.warnings?.map((w) => <p key={w} className="text-xs text-danger">{w}</p>)}
                </div>
              )}
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!history} onClose={() => setHistory(null)} size="lg" title={`${history?.name ?? ''} — Sürüm geçmişi`}>
        <div className="space-y-3">
          {history?.versions.slice().reverse().map((v) => (
            <Card key={v.version}>
              <CardBody className="space-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <Badge tone={v.version === history.currentVersion ? 'gold' : 'neutral'}>v{v.version}</Badge>
                  <span className="text-xs text-muted">{formatDateTime(v.createdAt)} · {typeof v.createdBy === 'object' ? fullName(v.createdBy) : ''}</span>
                </div>
                <p className="font-mono text-xs">
                  {FIELDS.map((f) => {
                    const r = v.fields[f.key];
                    return `${f.label}: ${r ? `${r.startIndex}-${r.endIndex}` : 'yok'}`;
                  }).join(' · ')}
                </p>
                <p className="text-xs text-muted">Kodlama: {v.encoding} · Anahtar satırı: {v.answerKeyRule.enabled ? v.answerKeyRule.studentNumberPattern : 'kapalı'}{v.note ? ` · Not: ${v.note}` : ''}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      </Dialog>
      <Card className="mt-6">
        <CardHeader title="Örnek: Teknoloji Fakültesi optik çıktısı" />
        <CardBody className="text-sm text-ink-700">
          Hocanın örnek dosyasında öğrenci numarası 1–9, kitapçık 21, ad soyad 22–42 ve cevaplar 43–67. sütunlardadır (25 soru). 19. sütunda bir
          kod bulunur; anlamı belgede tanımlı olmadığı için yalnızca "Sınav türü / kodu" alanına okunur, puanlamada kullanılmaz. Numarası 000000000 olan
          satırlar cevap anahtarı adayıdır.
        </CardBody>
      </Card>
    </>
  );
}
