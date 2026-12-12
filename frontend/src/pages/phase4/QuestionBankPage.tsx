import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { NumberField, SelectField, TextAreaField, TextField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { getErrorMessage } from '../../lib/api';
import { formatDecimalInput, numberError, parseDecimal } from '../../lib/number';
import { courseService } from '../../services/courseService';
import { p4 } from '../../services/phase4Service';
import type { BankItem } from '../../types/phase4';
import { fmtCell, fmtPct } from './common';

const VIS = { KISISEL: 'Kişisel', DERS: 'Dersin öğretim elemanları', BOLUM: 'Bölüm' } as const;
const blank = { courseId: '', type: 'COKTAN_SECMELI' as BankItem['type'], text: '', options: ['', '', '', '', ''], answer: [] as string[], points: '', outcomeCodes: '', topic: '', visibility: 'KISISEL' as BankItem['visibility'] };

/** /soru-bankasi — "Soru Bankası". */
export function QuestionBankPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const debounced = useDebouncedValue(search, 300);
  const items = useQuery({ queryKey: ['bank', debounced, type], queryFn: () => p4.bank({ search: debounced || undefined, type: type || undefined }) });
  const courses = useQuery({ queryKey: ['courses', 'list', 'bank'], queryFn: () => courseService.list({ scope: 'all' }) });
  const [form, setForm] = useState(blank);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<BankItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [fromExam, setFromExam] = useState({ courseId: '', examId: '', questions: '', visibility: 'KISISEL' });
  const exams = useQuery({ queryKey: ['courses', 'detail', fromExam.courseId], queryFn: () => courseService.get(fromExam.courseId), enabled: !!fromExam.courseId });
  const [use, setUse] = useState<{ item: BankItem; courseId: string; examId: string; question: string } | null>(null);
  const useExams = useQuery({ queryKey: ['courses', 'detail', use?.courseId], queryFn: () => courseService.get(use!.courseId), enabled: !!use?.courseId });
  const refresh = () => qc.invalidateQueries({ queryKey: ['bank'] });

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      refresh();
      return true;
    } catch (e) {
      toast.error('İşlem yapılamadı.', getErrorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const pointsError = numberError(form.points, { label: 'Puan', required: true, gt: 0, max: 1000 });
  const formInvalid = (!editing && !form.courseId) || form.text.trim().length < 3 || !!pointsError || (form.type === 'COKTAN_SECMELI' && form.answer.length === 0);
  const close = () => {
    setOpen(false);
    setEditing(null);
    setForm(blank);
  };
  const startEdit = (i: BankItem) => {
    setEditing(i);
    setForm({
      ...blank,
      courseId: '',
      type: i.type,
      text: i.text,
      options: ['A', 'B', 'C', 'D', 'E'].map((l) => i.options.find((o) => o.label === l)?.text ?? ''),
      answer: i.answer,
      points: formatDecimalInput(i.points),
      outcomeCodes: i.outcomeCodes.join(', '),
      topic: i.topic ?? '',
      visibility: i.visibility,
    });
    setOpen(true);
  };
  const create = async () => {
    if (formInvalid) return;
    const body = {
      type: form.type,
      text: form.text,
      options: form.type === 'COKTAN_SECMELI' ? form.options.map((t, i) => ({ label: 'ABCDE'[i], text: t })).filter((o) => o.text.trim()) : [],
      answer: form.type === 'COKTAN_SECMELI' ? form.answer : [],
      points: parseDecimal(form.points),
      outcomeCodes: form.outcomeCodes.split(',').map((s) => s.trim()).filter(Boolean),
      topic: form.topic || undefined,
      visibility: form.visibility,
    };
    const ok = editing
      ? await run('create', () => p4.bankUpdate(editing._id, body), 'Soru güncellendi.')
      : await run('create', () => p4.bankCreate({ courseId: form.courseId, ...body }), 'Soru bankasına eklendi.');
    if (ok) close();
  };

  return (
    <>
      <PageHeader
        title="Soru Bankası"
        description="Tekrar kullanılabilir sorular ve kullanım istatistikleri."
        actions={<Button icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>Soru Ekle</Button>}
      />
      <Card>
        <CardBody className="flex flex-wrap items-end gap-3">
          <TextField containerClassName="w-72" label="Ara" value={search} onChange={(e) => setSearch(e.target.value)} />
          <SelectField containerClassName="w-56" label="Tür" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Tümü</option>
            <option value="COKTAN_SECMELI">Çoktan seçmeli</option>
            <option value="ACIK_UCLU">Açık uçlu</option>
          </SelectField>
        </CardBody>
        <CardBody className="flex flex-wrap items-end gap-3 border-t border-line">
          <p className="w-full text-sm font-medium text-ink">Sınavdan aktar (onaylı soru metinleri)</p>
          <SelectField containerClassName="w-72" label="Ders" value={fromExam.courseId} onChange={(e) => setFromExam({ ...fromExam, courseId: e.target.value, examId: '' })}>
            <option value="">Seçin</option>
            {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.courseCode} — {c.courseName}</option>)}
          </SelectField>
          <SelectField containerClassName="w-56" label="Sınav" value={fromExam.examId} onChange={(e) => setFromExam({ ...fromExam, examId: e.target.value })} disabled={!fromExam.courseId}>
            <option value="">Seçin</option>
            {exams.data?.exams.map((x) => <option key={x._id} value={x._id}>{x.examType}{x.sequence > 1 ? ` ${x.sequence}` : ''}</option>)}
          </SelectField>
          <TextField containerClassName="w-40" label="Sorular" placeholder="1,2,5" value={fromExam.questions} onChange={(e) => setFromExam({ ...fromExam, questions: e.target.value })} />
          <SelectField containerClassName="w-56" label="Görünürlük" value={fromExam.visibility} onChange={(e) => setFromExam({ ...fromExam, visibility: e.target.value })}>
            {Object.entries(VIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
          <Button variant="secondary" loading={busy === 'from'} disabled={!fromExam.examId || !fromExam.questions} onClick={() => run('from', () => p4.bankFromExam(fromExam.examId, fromExam.questions.split(',').map((s) => Number(s.trim())).filter((n) => n > 0), fromExam.visibility), 'Sorular aktarıldı.')}>Aktar</Button>
        </CardBody>
      </Card>
      <div className="mt-4 space-y-3">
        {items.isLoading && <LoadingState />}
        {!!items.error && <Card><ErrorState error={items.error} /></Card>}
        {items.data?.length === 0 && <Card><EmptyState title="Soru yok" /></Card>}
        {items.data?.map((i) => (
          <Card key={i._id}>
            <CardHeader
              title={<span className="flex flex-wrap items-center gap-2">{i.courseCode} <Badge>{i.type === 'COKTAN_SECMELI' ? 'Çoktan seçmeli' : 'Açık uçlu'}</Badge> <Badge tone="dark">{VIS[i.visibility]}</Badge> {i.outcomeCodes.map((o) => <Badge key={o} tone="gold">{o}</Badge>)}</span>}
              description={`${i.ownerName}${i.topic ? ` · ${i.topic}` : ''} · ${i.summary.usageCount} kullanım${i.summary.measured ? ` (${i.summary.measured} ölçüm, ${i.summary.students} öğrenci)` : ''}`}
              actions={
                <div className="flex gap-1">
                  <Button size="sm" variant="secondary" onClick={() => setUse({ item: i, courseId: '', examId: '', question: '' })}>Sınavda Kullan</Button>
                  <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={busy === `r${i._id}`} onClick={() => run(`r${i._id}`, () => p4.bankRefresh(i._id), 'İstatistikler güncellendi.')}>İstatistik</Button>
                  {i.editable && <Button size="sm" variant="ghost" onClick={() => startEdit(i)}>Düzenle</Button>}
                  {i.editable && <Button size="sm" variant="ghost" aria-label="Sil" icon={<Trash2 className="size-4" />} loading={busy === `d${i._id}`} onClick={() => run(`d${i._id}`, () => p4.bankDelete(i._id), 'Soru silindi.')} />}
                </div>
              }
            />
            <CardBody className="text-sm">
              <p className="whitespace-pre-wrap text-ink">{i.text}</p>
              {i.options.length > 0 && <ul className="mt-2 grid gap-1 sm:grid-cols-2">{i.options.map((o) => <li key={o.label} className={i.answer.includes(o.label) ? 'font-semibold text-success' : ''}>{o.label}) {o.text}</li>)}</ul>}
              <p className="mt-2 text-xs text-muted">
                Puan {fmtCell(i.points)} · Ort. doğru {fmtPct(i.summary.correctPct)} · güçlük {fmtCell(i.summary.difficulty)} · ayırt edicilik {fmtCell(i.summary.discrimination)}
                {i.summary.measured === 0 && ' · güvenilir istatistik yok (tamamlanmış sınavda kullanılmadı)'}
              </p>
            </CardBody>
          </Card>
        ))}
      </div>
      <Dialog
        open={!!use}
        onClose={() => setUse(null)}
        title="Sınavda kullan"
        description="Kullanım kaydedilir. Tamamlanmamış sınavda soru metni sınava eklenir; tamamlanmış sınavın içeriği değiştirilmez."
        busy={busy === 'use'}
        footer={<><Button variant="secondary" onClick={() => setUse(null)}>Vazgeç</Button><Button loading={busy === 'use'} disabled={!use?.examId || !Number(use?.question)} onClick={async () => { if (use && (await run('use', () => p4.bankUse(use.item._id, use.examId, Number(use.question)), 'Kullanım kaydedildi.'))) setUse(null); }}>Kaydet</Button></>}
      >
        {use && (
          <div className="grid gap-3">
            <SelectField label="Ders" value={use.courseId} onChange={(e) => setUse({ ...use, courseId: e.target.value, examId: '' })}>
              <option value="">Seçin</option>
              {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.courseCode} — {c.courseName}</option>)}
            </SelectField>
            <SelectField label="Sınav" value={use.examId} onChange={(e) => setUse({ ...use, examId: e.target.value })} disabled={!use.courseId}>
              <option value="">Seçin</option>
              {useExams.data?.exams.map((x) => <option key={x._id} value={x._id}>{x.examType}{x.sequence > 1 ? ` ${x.sequence}` : ''}{x.title ? ` — ${x.title}` : ''}</option>)}
            </SelectField>
            <NumberField label="Sınavdaki soru numarası" rules={{ label: 'Soru numarası', required: true, integer: true, min: 1, max: 200 }} value={use.question} onTextChange={(question) => setUse({ ...use, question })} />
          </div>
        )}
      </Dialog>
      <Dialog open={open} onClose={close} title={editing ? 'Soruyu düzenle' : 'Soru ekle'} size="lg" busy={busy === 'create'} footer={<><Button variant="secondary" onClick={close}>Vazgeç</Button><Button loading={busy === 'create'} disabled={formInvalid} onClick={create}>Kaydet</Button></>}>
        <div className="grid gap-3 sm:grid-cols-2">
          {editing ? (
            <TextField label="Ders" value={editing.courseCode} disabled />
          ) : (
            <SelectField label="Ders" required value={form.courseId} onChange={(e) => setForm({ ...form, courseId: e.target.value })}>
              <option value="">Seçin</option>
              {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.courseCode} — {c.courseName}</option>)}
            </SelectField>
          )}
          <SelectField label="Tür" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as BankItem['type'] })}>
            <option value="COKTAN_SECMELI">Çoktan seçmeli</option>
            <option value="ACIK_UCLU">Açık uçlu</option>
          </SelectField>
          <TextAreaField className="sm:col-span-2" label="Soru metni" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          {form.type === 'COKTAN_SECMELI' && form.options.map((o, i) => (
            <div key={i} className="flex items-end gap-2">
              <TextField containerClassName="flex-1" label={`${'ABCDE'[i]} seçeneği`} value={o} onChange={(e) => setForm({ ...form, options: form.options.map((x, j) => (j === i ? e.target.value : x)) })} />
              <label className="mb-2 flex items-center gap-1 text-xs"><input type="checkbox" checked={form.answer.includes('ABCDE'[i])} onChange={(e) => setForm({ ...form, answer: e.target.checked ? [...form.answer, 'ABCDE'[i]].sort() : form.answer.filter((x) => x !== 'ABCDE'[i]) })} />Doğru</label>
            </div>
          ))}
          <NumberField label="Puan" required rules={{ label: 'Puan', required: true, gt: 0, max: 1000 }} value={form.points} onTextChange={(points) => setForm({ ...form, points })} />
          <TextField label="Öğrenme çıktıları" placeholder="ÖÇ1, ÖÇ2" value={form.outcomeCodes} onChange={(e) => setForm({ ...form, outcomeCodes: e.target.value })} />
          <TextField label="Konu" value={form.topic} onChange={(e) => setForm({ ...form, topic: e.target.value })} />
          <SelectField label="Görünürlük" value={form.visibility} onChange={(e) => setForm({ ...form, visibility: e.target.value as BankItem['visibility'] })}>
            {Object.entries(VIS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectField>
        </div>
      </Dialog>
    </>
  );
}
