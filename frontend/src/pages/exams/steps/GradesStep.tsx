import { FileSpreadsheet, History, Pencil, PlusCircle, Search } from 'lucide-react';
import { useMemo, useRef, useState, type FormEvent } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button, IconButton } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { NumberField, TextAreaField, TextField } from '../../../components/ui/FormControls';
import { EmptyState } from '../../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../../components/ui/Table';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { parseDecimal } from '../../../lib/number';
import { cn } from '../../../lib/cn';
import { formatDateTime } from '../../../lib/format';
import { formatScore } from '../../../lib/exams';
import { examService, useExamCache } from '../../../services/examService';
import type { Exam, HistoryEntry, StudentResult } from '../../../types';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

const HISTORY_LABELS: Record<HistoryEntry['type'], string> = {
  MANUAL_SCORE: 'Manuel puan değişikliği',
  MANUAL_SCORE_CLEARED: 'Otomatik puana dönüş',
  BONUS: 'Bonus',
  PROJECT_SCORE: 'Proje notu',
  MATCH: 'Eşleştirme',
  REGRADE: 'Yeniden hesaplama',
};

/** 4. Not Düzenleme — results table with audited manual changes, bonus and project scores. */
export function GradesStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<StudentResult | null>(null);
  const [historyFor, setHistoryFor] = useState<StudentResult | null>(null);
  const [bonusOpen, setBonusOpen] = useState(false);
  const [projectResult, setProjectResult] = useState<{ updated: number; errors: string[] } | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [completing, setCompleting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const term = search.trim().toLocaleLowerCase('tr-TR');
  const rows = useMemo(
    () => exam.studentResults.filter((s) => !term || s.studentNumber.includes(term) || s.fullName.toLocaleLowerCase('tr-TR').includes(term)),
    [exam.studentResults, term],
  );
  const attended = exam.studentResults.filter((s) => s.attended && s.finalScore !== null);
  const average = attended.length ? attended.reduce((s, r) => s + (r.finalScore ?? 0), 0) / attended.length : 0;

  const uploadProjects = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      toast.error('Yalnızca .xlsx uzantılı dosya yükleyebilirsiniz.');
      return;
    }
    setUploading(0);
    try {
      const result = await examService.uploadFile(exam._id, 'project-scores', file, { onProgress: setUploading });
      cache.setExam(result.data.exam);
      setProjectResult({ updated: result.data.updated ?? 0, errors: result.data.errors ?? [] });
    } catch (e) {
      const details = (e as { response?: { data?: { errors?: { message: string }[] } } }).response?.data?.errors ?? [];
      setProjectResult({ updated: 0, errors: [getErrorMessage(e), ...details.map((d) => d.message)] });
    } finally {
      setUploading(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const complete = async () => {
    setCompleting(true);
    try {
      cache.setExam(await examService.completeStep(exam._id, 'grades'));
      onNext();
    } catch (e) {
      toast.error('Devam edilemedi.', getErrorMessage(e));
    } finally {
      setCompleting(false);
    }
  };

  const allSelectable = rows.filter((r) => r.attended);
  const allChecked = allSelectable.length > 0 && allSelectable.every((r) => selected.has(r._id));

  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-4">
        {[
          { label: 'Sınava giren', value: `${attended.length} / ${exam.studentResults.length}` },
          { label: 'Ortalama', value: formatScore(Math.round(average * 100) / 100) },
          { label: 'Maksimum puan', value: formatScore(exam.maxScore) },
          { label: 'Manuel düzeltme', value: String(exam.studentResults.filter((s) => s.manualScore !== null).length) },
        ].map((s) => (
          <Card key={s.label} className="p-4">
            <p className="text-xs text-muted">{s.label}</p>
            <p className="mt-1 text-xl font-semibold text-ink tabular-nums">{s.value}</p>
          </Card>
        ))}
      </div>

      <Card>
        <div className="flex flex-col gap-3 border-b border-line p-4 lg:flex-row lg:items-center">
          <TextField aria-label="Öğrenci ara" placeholder="Öğrenci no veya ad ile ara" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="lg:max-w-sm lg:flex-1" />
          <div className="flex flex-wrap gap-2 lg:ml-auto">
            <Button variant="secondary" icon={<PlusCircle className="size-4" />} onClick={() => setBonusOpen(true)}>
              Bonus Ekle{selected.size > 0 ? ` (${selected.size} seçili)` : ''}
            </Button>
            <Button variant="secondary" icon={<FileSpreadsheet className="size-4" />} loading={uploading !== null} onClick={() => fileRef.current?.click()}>
              {uploading !== null ? `Yükleniyor %${uploading}` : 'Proje Notları Yükle'}
            </Button>
            <input ref={fileRef} type="file" accept=".xlsx" className="hidden" aria-label="Proje notları dosyası" onChange={(e) => void uploadProjects(e.target.files?.[0])} />
          </div>
        </div>

        {rows.length === 0 ? (
          <EmptyState title="Öğrenci bulunamadı" />
        ) : (
          <Table className="min-w-[960px]">
            <THead>
              <tr>
                <TH className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Tümünü seç"
                    className="size-4 accent-ink"
                    checked={allChecked}
                    onChange={(e) => setSelected(e.target.checked ? new Set(allSelectable.map((r) => r._id)) : new Set())}
                  />
                </TH>
                <TH>Öğrenci No</TH>
                <TH>Ad Soyad</TH>
                <TH>Kitapçık</TH>
                <TH className="text-right">Doğru</TH>
                <TH className="text-right">Yanlış</TH>
                <TH className="text-right">Boş</TH>
                <TH className="text-right">Ham Puan</TH>
                <TH className="text-right">Eklemeler</TH>
                <TH className="text-right">Proje</TH>
                <TH className="text-right">Düzeltilmiş Puan</TH>
                <TH className="text-right">İşlem</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((s) => (
                <TR key={s._id} className={cn(!s.attended && 'text-muted')}>
                  <TD>
                    <input
                      type="checkbox"
                      aria-label={`${s.fullName} seç`}
                      className="size-4 accent-ink"
                      disabled={!s.attended}
                      checked={selected.has(s._id)}
                      onChange={(e) =>
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(s._id);
                          else next.delete(s._id);
                          return next;
                        })
                      }
                    />
                  </TD>
                  <TD className="font-medium text-ink tabular-nums">{s.studentNumber}</TD>
                  <TD>{s.fullName}</TD>
                  {s.attended ? (
                    <>
                      <TD>{s.bookletType ?? '—'}</TD>
                      <TD className="text-right tabular-nums text-success">{s.correctCount}</TD>
                      <TD className="text-right tabular-nums text-danger">{s.wrongCount}</TD>
                      <TD className="text-right tabular-nums">{s.blankCount}</TD>
                      <TD className="text-right tabular-nums">{formatScore(s.rawScore)}</TD>
                      <TD className="text-right tabular-nums">{s.bonus ? `${s.bonus > 0 ? '+' : ''}${formatScore(s.bonus)}` : '—'}</TD>
                    </>
                  ) : (
                    <TD colSpan={6}>
                      <Badge>{exam.evaluationType === 'OPEN_ENDED' ? 'Sınava girmedi' : 'Optik kaydı yok'}</Badge>
                    </TD>
                  )}
                  <TD className="text-right tabular-nums">{formatScore(s.projectScore)}</TD>
                  <TD className="text-right">
                    <span className="font-semibold text-ink tabular-nums">{formatScore(s.finalScore)}</span>
                    {s.manualScore !== null && (
                      <Badge tone="gold" className="ml-2">
                        Manuel
                      </Badge>
                    )}
                  </TD>
                  <TD>
                    <div className="flex justify-end gap-1">
                      <IconButton label="Puanı düzenle" disabled={!s.attended} onClick={() => setEditing(s)}>
                        <Pencil className="size-4" />
                      </IconButton>
                      <IconButton label="Değişiklik geçmişi" disabled={s.history.length === 0} onClick={() => setHistoryFor(s)}>
                        <History className="size-4" />
                      </IconButton>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <ManualScoreDialog exam={exam} student={editing} onClose={() => setEditing(null)} />
      <BonusDialog
        exam={exam}
        open={bonusOpen}
        selectedIds={[...selected]}
        onClose={() => setBonusOpen(false)}
        onDone={() => setSelected(new Set())}
      />
      <HistoryDialog student={historyFor} onClose={() => setHistoryFor(null)} />

      <Dialog
        open={!!projectResult}
        onClose={() => setProjectResult(null)}
        title="Proje Notları Yükleme Sonucu"
        footer={
          <Button variant="dark" onClick={() => setProjectResult(null)}>
            Tamam
          </Button>
        }
      >
        {projectResult && (
          <div className="space-y-3 text-sm">
            {projectResult.updated > 0 && (
              <p className="rounded-lg border border-success/20 bg-success-soft p-3 text-ink">
                {projectResult.updated} öğrencinin proje notu kaydedildi.
              </p>
            )}
            {projectResult.errors.length > 0 && (
              <div className="rounded-lg border border-danger/20 bg-danger-soft p-3">
                <p className="mb-1 font-medium text-danger">{projectResult.errors.length} satır işlenemedi:</p>
                <ul className="max-h-60 list-inside list-disc space-y-0.5 overflow-y-auto text-ink-700">
                  {projectResult.errors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
            <p className="text-xs text-muted">
              Dosyada "Öğrenci No" ve "Proje Notu" sütunları olmalıdır; notlar öğrenci numarasına göre eşleştirilir. Proje notu sınav puanına eklenmez, ayrı saklanır.
            </p>
          </div>
        )}
      </Dialog>

      <StepFooter onBack={onBack} onNext={complete} nextLoading={completing} hint="Puan değişiklikleri anında kaydedilir; tüm değişiklikler geçmişte saklanır." />
    </>
  );
}

function ManualScoreDialog({ exam, student, onClose }: { exam: Exam; student: StudentResult | null; onClose: () => void }) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ value?: string; reason?: string }>({});
  const [saving, setSaving] = useState(false);
  const [lastId, setLastId] = useState<string | null>(null);

  if (student && student._id !== lastId) {
    setLastId(student._id);
    setValue(String(student.finalScore ?? ''));
    setReason('');
    setErrors({});
  }

  const submit = async (restore: boolean) => {
    if (!student) return;
    const next: typeof errors = {};
    const number = parseDecimal(value) ?? Number.NaN;
    if (!restore && (value === '' || !Number.isFinite(number) || number < 0 || (exam.maxScore !== null && number > exam.maxScore))) {
      next.value = `0 ile ${exam.maxScore} arasında bir puan girin.`;
    }
    if (reason.trim().length < 3) next.reason = 'Değişiklik nedeni en az 3 karakter olmalıdır.';
    setErrors(next);
    if (Object.keys(next).length) return;

    setSaving(true);
    try {
      cache.setExam(await examService.setManualScore(exam._id, student._id, restore ? null : number, reason.trim()));
      toast.success(restore ? 'Otomatik puana dönüldü.' : 'Puan güncellendi.', `${student.studentNumber} · ${student.fullName}`);
      onClose();
    } catch (e) {
      toast.error('Puan kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={!!student}
      onClose={onClose}
      busy={saving}
      title="Puanı Düzenle"
      description={student ? `${student.studentNumber} · ${student.fullName}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Vazgeç
          </Button>
          {student?.manualScore !== null && (
            <Button variant="secondary" onClick={() => submit(true)} disabled={saving}>
              Otomatik Puana Dön
            </Button>
          )}
          <Button type="submit" form="manual-score-form" loading={saving}>
            Kaydet
          </Button>
        </>
      }
    >
      {student && (
        <form
          id="manual-score-form"
          noValidate
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void submit(false);
          }}
        >
          <div className="grid grid-cols-3 gap-3 rounded-lg border border-line bg-page/60 p-3 text-sm">
            <div>
              <p className="text-xs text-muted">Ham puan</p>
              <p className="font-semibold tabular-nums">{formatScore(student.rawScore)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Bonus</p>
              <p className="font-semibold tabular-nums">{formatScore(student.bonus)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Mevcut puan</p>
              <p className="font-semibold tabular-nums">{formatScore(student.finalScore)}</p>
            </div>
          </div>
          <NumberField
            label="Yeni Puan"
            rules={{ label: 'Puan', min: 0, max: exam.maxScore ?? 1000 }}
            value={value}
            onTextChange={setValue}
            error={errors.value}
            hint="Manuel puan, otomatik hesaplanan puanın yerine geçer; otomatik sonuç silinmez."
          />
          <TextAreaField
            label="Değişiklik Nedeni"
            required
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            error={errors.reason}
            placeholder="Örneğin: 5. soru itirazı kabul edildi."
          />
        </form>
      )}
    </Dialog>
  );
}

function BonusDialog({
  exam,
  open,
  selectedIds,
  onClose,
  onDone,
}: {
  exam: Exam;
  open: boolean;
  selectedIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const [target, setTarget] = useState<'all' | 'selected'>('all');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    const n = parseDecimal(points) ?? Number.NaN;
    if (!Number.isFinite(n) || n === 0 || Math.abs(n) > 100) return setError('Bonus puanı 0 olmayan ve en fazla 100 olan bir sayı olmalıdır.');
    if (reason.trim().length < 3) return setError('Açıklama en az 3 karakter olmalıdır.');
    if (target === 'selected' && selectedIds.length === 0) return setError('Tablodan en az bir öğrenci seçin.');
    setError('');
    setSaving(true);
    try {
      const result = await examService.addBonus(exam._id, target === 'all' ? 'all' : selectedIds, n, reason.trim());
      cache.setExam(result.exam);
      toast.success(result.message);
      setPoints('');
      setReason('');
      onDone();
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      busy={saving}
      title="Bonus Ekle"
      description="Bonus, ham puana eklenir. Düzeltilmiş puan maksimum puanı aşamaz; manuel puanı olan öğrencilerde manuel puan geçerli kalır."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Vazgeç
          </Button>
          <Button onClick={submit} loading={saving}>
            Bonus Ekle
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </div>
        )}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium text-ink">Uygulanacak öğrenciler</legend>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="bonus-target" className="accent-ink" checked={target === 'all'} onChange={() => setTarget('all')} />
            Sınava giren tüm öğrenciler
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name="bonus-target" className="accent-ink" checked={target === 'selected'} onChange={() => setTarget('selected')} />
            Tabloda seçili öğrenciler ({selectedIds.length})
          </label>
        </fieldset>
        <NumberField label="Bonus Puanı" rules={{ label: 'Bonus puanı', min: -100, max: 100 }} value={points} onTextChange={setPoints} hint="Hatalı bonusu geri almak için negatif değer girebilirsiniz." />
        <TextAreaField label="Açıklama" required maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Örneğin: İptal edilen 12. soru için bonus." />
      </div>
    </Dialog>
  );
}

function HistoryDialog({ student, onClose }: { student: StudentResult | null; onClose: () => void }) {
  return (
    <Dialog
      open={!!student}
      onClose={onClose}
      size="lg"
      title="Değişiklik Geçmişi"
      description={student ? `${student.studentNumber} · ${student.fullName}` : undefined}
      footer={
        <Button variant="dark" onClick={onClose}>
          Kapat
        </Button>
      }
    >
      {student && (
        <ol className="space-y-3">
          {[...student.history].reverse().map((h, i) => (
            <li key={i} className="rounded-lg border border-line p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone={h.type === 'MANUAL_SCORE' ? 'gold' : 'neutral'}>{HISTORY_LABELS[h.type]}</Badge>
                <span className="text-xs text-muted">{formatDateTime(h.changedAt)} · {h.changedByName ?? 'Bilinmeyen kullanıcı'}</span>
              </div>
              {h.type !== 'MATCH' && (
                <p className="mt-2 tabular-nums text-ink">
                  {formatScore(typeof h.oldValue === 'number' ? h.oldValue : null)} → <strong>{formatScore(typeof h.newValue === 'number' ? h.newValue : null)}</strong>
                </p>
              )}
              <p className="mt-1 text-ink-700">{h.reason}</p>
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
