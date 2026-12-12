import { Check, Download, FileSearch, Shuffle, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { NumberField, TextField } from '../../../components/ui/FormControls';
import { Notice } from '../../../components/ui/Notice';
import { Tabs } from '../../../components/ui/Tabs';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { bookletCodes } from '../../../lib/exams';
import { examService } from '../../../services/examService';
import { p4 } from '../../../services/phase4Service';
import type { Exam } from '../../../types';
import type { GeneratedBooklets, MappingSuggestion } from '../../../types/phase4';

interface RowState {
  position: number;
  /** Letters printed in this booklet for A, B, C… of booklet A; '' = not defined. */
  options: string;
}
type MapState = Record<string, RowState[]>;
const LETTERS = 'ABCDE';
const validOrder = (o: string) => o.length >= 2 && o.length <= 5 && new Set(o).size === o.length && [...o].every((l) => LETTERS.indexOf(l) >= 0 && LETTERS.indexOf(l) < o.length);

/**
 * "Kitapçıklar": which question and which option of booklet A stands where in B, C, D… The mapping
 * may come from the booklet's own document, from generation or by hand; it is saved only when the
 * instructor confirms it. With the option order known, the booklet's key follows from booklet A.
 */
export function CanonicalMapPanel({ exam, bookletCount, onSaved }: { exam: Exam; bookletCount: number; onSaved: (exam: Exam) => void }) {
  const toast = useToast();
  const n = exam.questionCount ?? 0;
  // The number of booklets may have been raised on the page; it is saved together with the mapping.
  const others = bookletCodes(bookletCount).filter((c) => c !== 'A');
  const countChanged = bookletCount !== exam.bookletCount;
  const initial = useMemo<MapState>(
    () =>
      Object.fromEntries(
        others.map((b) => {
          const m = exam.canonicalMap.find((x) => x.booklet === b);
          return [b, Array.from({ length: n }, (_, i) => ({ position: m?.positions[i] ?? 0, options: m?.options?.[i] ?? '' }))];
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exam.canonicalMap, n, bookletCount],
  );
  const [map, setMap] = useState<MapState>(initial);
  const [booklet, setBooklet] = useState(others[0]);
  const [suggestion, setSuggestion] = useState<MappingSuggestion | null>(null);
  const [derive, setDerive] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'save' | 'compare' | null>(null);
  useEffect(() => setMap(initial), [initial]);
  useEffect(() => {
    if (window.location.hash === '#kitapcik-esleme') document.getElementById('kitapcik-esleme')?.scrollIntoView({ behavior: 'smooth' });
  }, []);
  const active = others.includes(booklet) ? booklet : others[0];
  const rows = map[active] ?? [];

  const state = (b: string) => {
    const r = map[b] ?? [];
    const positions = r.map((x) => x.position);
    const missing = positions.filter((p) => !p).length;
    const duplicate = new Set(positions.filter(Boolean).filter((p, i, a) => a.indexOf(p) !== i));
    const withOptions = r.filter((x) => validOrder(x.options)).length;
    return { missing, duplicate, positionsOk: missing === 0 && duplicate.size === 0, optionsOk: withOptions === n, partialOptions: r.some((x) => x.options) && withOptions !== n };
  };
  const key = (code: string) => exam.booklets.find((b) => b.code === code)?.answerKey ?? [];
  const keyA = key('A');
  const keyB = key(active);
  const cur = state(active);
  const update = (k: number, patch: Partial<RowState>) => setMap({ ...map, [active]: rows.map((r, i) => (i === k ? { ...r, ...patch } : r)) });

  const ready = others.filter((b) => state(b).positionsOk && !state(b).partialOptions);
  const keyAComplete = keyA.length === n && keyA.every((k) => k.accepted.length > 0);
  const allOptions = ready.length > 0 && keyAComplete && ready.every((b) => state(b).optionsOk);
  const deriving = (derive || countChanged) && allOptions;
  const payload = ready.map((b) => ({ booklet: b, positions: map[b].map((r) => r.position), options: state(b).optionsOk ? map[b].map((r) => r.options) : null }));
  const changesSaved = exam.canonicalMap.some((m) => {
    const p = payload.find((x) => x.booklet === m.booklet);
    return !p || p.positions.join() !== m.positions.join() || (!!m.options?.length && (p.options ?? []).join() !== m.options.join());
  });
  const overwrites = deriving && payload.some((p) => p.positions.some((pos, k) => {
    const now = key(p.booklet)[pos - 1]?.accepted ?? [];
    const next = (keyA[k]?.accepted ?? []).map((l) => p.options![k][LETTERS.indexOf(l)]).sort();
    return now.length > 0 && now.join() !== next.join();
  }));
  const needsReason = changesSaved || overwrites;

  const compare = async (file: File | undefined) => {
    if (!file) return;
    setBusy('compare');
    try {
      const s = await p4.suggestMapping(exam._id, active, file);
      setSuggestion(s);
      setMap({ ...map, [active]: s.rows.map((r) => ({ position: r.position ?? 0, options: r.options ?? '' })) });
      const sure = s.rows.filter((r) => r.status === 'KESIN').length;
      toast.success(`${s.rows.length} sorudan ${sure} tanesi birebir eşleşti.`, 'Kontrol edip kaydedin.');
    } catch (e) {
      toast.error('Kitapçık karşılaştırılamadı.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    setBusy('save');
    try {
      onSaved(await examService.saveCanonicalMap(exam._id, payload, { reason: reason.trim() || undefined, deriveKeys: deriving || undefined, ...(countChanged && { bookletCount }) }));
      setReason('');
      setSuggestion(null);
      toast.success(deriving ? 'Eşleme ve cevap anahtarları kaydedildi.' : 'Kitapçık eşlemesi kaydedildi.');
    } catch (e) {
      toast.error('Eşleme kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const note = (k: number) => (suggestion?.booklet === active ? suggestion.rows[k] : undefined);

  return (
    <Card id="kitapcik-esleme" className="mt-6 scroll-mt-24">
      <CardHeader title="Kitapçık eşlemesi" description="A kitapçığındaki soru ve şıkların diğer kitapçıklardaki yeri. Analiz aynı soruyu kitapçıktan bağımsız birlikte değerlendirir." />
      <div className="px-3 pt-1">
        <Tabs label="Kitapçıklar" value={active} onChange={setBooklet} items={others.map((b) => {
          const s = state(b);
          const saved = exam.canonicalMap.some((m) => m.booklet === b);
          return { id: b, label: <>Kitapçık {b} {saved && s.positionsOk ? <Check className="size-4 text-success" aria-label="kayıtlı" /> : <span className="size-2 rounded-full bg-gold-500" aria-label="eksik" />}</> };
        })} />
      </div>
      <CardBody>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label className={cn('inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg bg-gold-500 px-4 text-sm font-medium text-ink hover:bg-gold-400 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink', busy && 'pointer-events-none opacity-60')}>
            <FileSearch className="size-4" /> {busy === 'compare' ? 'Karşılaştırılıyor...' : `${active} Kitapçığını Yükle ve Karşılaştır`}
            <input type="file" accept=".pdf,.docx" className="sr-only" disabled={!!busy} onChange={(e) => { void compare(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <Button variant="secondary" onClick={() => setMap({ ...map, [active]: Array.from({ length: n }, (_, i) => ({ position: i + 1, options: LETTERS })) })}>A ile Aynı Sırada</Button>
          <Button variant="ghost" onClick={() => setMap({ ...map, [active]: Array.from({ length: n }, () => ({ position: 0, options: '' })) })}>Temizle</Button>
        </div>
        {suggestion?.booklet === active && suggestion.warnings.map((w) => <Notice key={w} tone="warning" className="mb-3">{w}</Notice>)}

        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-page text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">A sorusu</th><th className="px-3 py-2 font-medium">A’da doğru</th><th className="px-3 py-2 font-medium">{active}’deki numarası</th><th className="px-3 py-2 font-medium">A, B, C, D, E şıklarının {active}’deki harfleri</th><th className="px-3 py-2 font-medium">{active}’de doğru olması gereken</th><th className="px-3 py-2 font-medium">{active} anahtarı</th></tr></thead>
            <tbody className="divide-y divide-line">
              {rows.map((r, k) => {
                const s = note(k);
                const a = keyA[k]?.accepted ?? [];
                const expected = validOrder(r.options) ? a.map((l) => r.options[LETTERS.indexOf(l)]).filter(Boolean).sort() : null;
                const current = r.position ? keyB[r.position - 1]?.accepted ?? [] : [];
                const same = expected && current.length > 0 && expected.join() === current.join();
                const unsure = s && s.status !== 'KESIN';
                return (
                  <tr key={k} className={unsure ? 'bg-gold-50' : undefined}>
                    <td className="px-3 py-1.5 font-semibold text-ink tabular-nums">{k + 1}{unsure && <span className="block text-xs font-normal text-gold-700">{s.note ?? 'Kontrol edin'}</span>}</td>
                    <td className="px-3 py-1.5">{a.join('/') || '—'}</td>
                    <td className="px-3 py-1.5">
                      <select aria-label={`A ${k + 1}. sorunun ${active} kitapçığındaki numarası`} value={r.position} onChange={(e) => update(k, { position: Number(e.target.value) })} className={cn('h-9 rounded-md border bg-white px-2', cur.duplicate.has(r.position) ? 'border-danger text-danger' : !r.position ? 'border-gold-500' : 'border-line')}>
                        <option value={0}>Seçin</option>
                        {Array.from({ length: n }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-1.5">
                      <input aria-label={`A ${k + 1}. sorunun şık sırası`} value={r.options} maxLength={5} placeholder="ör. CABDE" onChange={(e) => update(k, { options: e.target.value.toUpperCase().replace(/[^A-E]/g, '') })} className={cn('h-9 w-28 rounded-md border px-2 font-mono tracking-widest', r.options && !validOrder(r.options) ? 'border-danger' : 'border-line')} />
                    </td>
                    <td className="px-3 py-1.5 font-semibold text-ink">{expected?.join('/') || '—'}</td>
                    <td className="px-3 py-1.5"><span className="flex items-center gap-1.5">{current.join('/') || '—'}{expected && current.length > 0 && (same ? <Check className="size-4 text-success" aria-label="uyumlu" /> : <X className="size-4 text-danger" aria-label="uyumsuz" />)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-4 space-y-3">
          {!cur.positionsOk && <p className="text-sm text-muted">{cur.missing ? `${cur.missing} sorunun numarası seçilmedi. ` : ''}{cur.duplicate.size ? `Aynı numara birden fazla kez seçildi: ${[...cur.duplicate].join(', ')}.` : ''}</p>}
          <label className={cn('flex items-start gap-3 text-sm', !allOptions && 'opacity-60')}>
            <input type="checkbox" className="mt-0.5 size-4 accent-ink" disabled={!allOptions || countChanged} checked={deriving} onChange={(e) => setDerive(e.target.checked)} />
            <span className="text-ink">Bu kitapçıkların cevap anahtarını A kitapçığından oluştur<span className="block text-muted">{allOptions ? 'Eşleme kaydedilirken anahtarlar da yazılır.' : !keyAComplete ? 'Önce A kitapçığının anahtarını tamamlayıp kaydedin.' : 'Bunun için şık harfleri her soruda dolu olmalı.'}</span></span>
          </label>
          <div className="flex flex-wrap items-end justify-end gap-3">
            {needsReason && <TextField label="Değişiklik gerekçesi" required containerClassName="w-full max-w-sm" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} hint={overwrites ? 'Mevcut cevap anahtarı değişecek.' : 'Kayıtlı eşleme değişecek.'} />}
            {countChanged && ready.length < others.length && <p className="w-full text-right text-sm text-muted">Kaydetmek için {others.filter((b) => !ready.includes(b)).join(', ')} kitapçığının eşlemesini de tamamlayın.</p>}
            <Button disabled={!ready.length || !!busy || (countChanged && (!allOptions || ready.length < others.length)) || (needsReason && reason.trim().length < 3)} loading={busy === 'save'} onClick={save}>Eşlemeyi Kaydet</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}

/** Produces further booklets from booklet A: preview first, then keys, mapping and Word files in one step. */
export function GenerateBooklets({ exam, onSaved }: { exam: Exam; onSaved: (exam: Exam) => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(Math.max(2, exam.bookletCount));
  const [questions, setQuestions] = useState(true);
  const [options, setOptions] = useState(true);
  const [preview, setPreview] = useState<GeneratedBooklets | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const n = exam.questionCount ?? 0;
  const approved = (exam.questions ?? []).filter((q) => q.format === 'COKTAN_SECMELI' && q.options.length >= 2).length;
  const hasTexts = n > 0 && approved === n;
  const keyReady = !!exam.booklets.find((b) => b.code === 'A') && exam.booklets.find((b) => b.code === 'A')!.answerKey.every((k) => k.accepted.length);
  const applied = exam.opticalRecords.length > 0 && exam.bookletCount > 1;
  const blocked = !hasTexts ? 'Önce soru kitapçığını yükleyip soruları onaylayın.' : !keyReady ? 'Önce A kitapçığının cevap anahtarını tamamlayın.' : applied ? 'Optik kayıtlar yüklendiği için bu sınavın kitapçıkları yeniden üretilemez.' : exam.cancelledQuestions.length ? 'İptal edilmiş soru varken kitapçık üretilemez.' : null;
  const body = { bookletCount: count, shuffleQuestions: questions, shuffleOptions: options };
  const valid = Number.isInteger(count) && count >= 2 && count <= 10 && (questions || options);

  const run = async (kind: string, f: () => Promise<void>) => {
    setBusy(kind);
    try {
      await f();
    } catch (e) {
      toast.error('İşlem yapılamadı.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const documents = hasTexts && exam.bookletCount > 1 ? bookletCodes(exam.bookletCount).filter((c) => c === 'A' || exam.canonicalMap.some((m) => m.booklet === c)) : [];

  return (
    <Card className="mt-6">
      <CardHeader title="Kitapçık üret" description="A kitapçığından soru ve şık sırası farklı B, C, D… kitapçıkları hazırlanır; cevap anahtarları birlikte oluşur." actions={<Button variant="secondary" icon={<Shuffle className="size-4" />} disabled={!!blocked} onClick={() => { setPreview(null); setOpen(true); }}>Kitapçık Üret</Button>} />
      {(blocked || documents.length > 0) && (
        <CardBody className="flex flex-wrap items-center gap-2 text-sm">
          {blocked && <p className="text-muted">{blocked}</p>}
          {documents.map((c) => <Button key={c} size="sm" variant="ghost" icon={<Download className="size-4" />} loading={busy === c} onClick={() => run(c, () => p4.bookletDocument(exam._id, c))}>Kitapçık {c} (Word)</Button>)}
        </CardBody>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Kitapçık üret"
        busy={busy === 'apply'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Vazgeç</Button>
            <Button variant={preview ? 'secondary' : 'primary'} disabled={!valid || !!busy} loading={busy === 'preview'} onClick={() => run('preview', async () => setPreview(await p4.previewBooklets(exam._id, body)))}>{preview ? 'Yeniden Karıştır' : 'Önizle'}</Button>
            {preview && <Button loading={busy === 'apply'} disabled={!!busy} onClick={() => run('apply', async () => {
              const r = await p4.applyBooklets(exam._id, { ...body, seed: preview.seed });
              onSaved(r.exam);
              setOpen(false);
              toast.success(`${preview.booklets.length} kitapçık oluşturuldu.`, 'Word dosyalarını bu sayfadan indirebilirsiniz.');
            })}>Kitapçıkları Oluştur</Button>}
          </>
        }
      >
        <div className="space-y-4">
          <NumberField label="Toplam kitapçık sayısı (A dahil)" containerClassName="w-60" rules={{ label: 'Kitapçık sayısı', required: true, integer: true, min: 2, max: 10 }} value={count} onValueChange={(v) => { setCount(v ?? Number.NaN); setPreview(null); }} />
          <div className="flex flex-wrap gap-6 text-sm text-ink">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-ink" checked={questions} onChange={(e) => { setQuestions(e.target.checked); setPreview(null); }} /> Soru sırasını karıştır</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-ink" checked={options} onChange={(e) => { setOptions(e.target.checked); setPreview(null); }} /> Şık sırasını karıştır</label>
          </div>
          {preview?.warnings.map((w) => <Notice key={w} tone="warning">{w}</Notice>)}
          {preview && (
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-page text-left text-xs text-muted"><tr><th className="px-3 py-2 font-medium">A sorusu</th>{preview.booklets.map((b) => <th key={b.code} className="px-3 py-2 font-medium">{b.code}: numara, doğru şık</th>)}</tr></thead>
                <tbody className="divide-y divide-line">{Array.from({ length: n }, (_, k) => <tr key={k}><td className="px-3 py-1.5 font-semibold text-ink">{k + 1}</td>{preview.booklets.map((b) => <td key={b.code} className="px-3 py-1.5 tabular-nums">{b.positions[k]}, <span className="font-semibold text-ink">{b.answers[b.positions[k] - 1].join('/')}</span></td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {preview && exam.booklets.length > 1 && <Badge tone="gold">Mevcut B ve sonraki kitapçıkların anahtarı yenilenir</Badge>}
        </div>
      </Dialog>
    </Card>
  );
}
