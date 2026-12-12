import { GitCompareArrows } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { bookletCodes } from '../../../lib/exams';
import { examService } from '../../../services/examService';
import type { Exam } from '../../../types';

/**
 * "Kitapçık Soru Eşlemesi": which question of booklet B, C … is the same
 * academic question as question k of booklet A. Nothing is assumed: identical
 * numbers are only used when the teacher explicitly chooses "Aynı sırayı kullan".
 */
export function CanonicalMapPanel({ exam, onSaved }: { exam: Exam; onSaved: (exam: Exam) => void }) {
  const toast = useToast();
  const n = exam.questionCount ?? 0;
  const others = bookletCodes(exam.bookletCount).filter((c) => c !== 'A');
  const initial = useMemo(
    () => Object.fromEntries(others.map((b) => [b, exam.canonicalMap.find((m) => m.booklet === b)?.positions.slice() ?? Array<number>(n).fill(0)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exam.canonicalMap, n, exam.bookletCount],
  );
  const [map, setMap] = useState<Record<string, number[]>>(initial);
  const [booklet, setBooklet] = useState(others[0]);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  useEffect(() => {
    if (window.location.hash === '#kitapcik-esleme') document.getElementById('kitapcik-esleme')?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  const positions = map[booklet] ?? [];
  const counts = new Map<number, number>();
  positions.forEach((p) => p && counts.set(p, (counts.get(p) ?? 0) + 1));
  const issues = (b: string) => {
    const pos = map[b] ?? [];
    const missing = pos.filter((p) => !p).length;
    const dup = new Set(pos.filter((p, i) => p && pos.indexOf(p) !== i)).size;
    return { missing, dup, ok: missing === 0 && dup === 0 };
  };
  const allOk = others.every((b) => issues(b).ok);
  const saved = (b: string) => exam.canonicalMap.some((m) => m.booklet === b);
  const changesSaved = exam.canonicalMap.some((m) => (map[m.booklet] ?? []).join(',') !== m.positions.join(','));
  const reasonOk = !changesSaved || reason.trim().length >= 3;

  const keyA = exam.booklets.find((b) => b.code === 'A')?.answerKey ?? [];
  const keyB = exam.booklets.find((b) => b.code === booklet)?.answerKey ?? [];

  const save = async () => {
    setSaving(true);
    try {
      onSaved(await examService.saveCanonicalMap(exam._id, others.map((b) => ({ booklet: b, positions: map[b] })), reason.trim() || undefined));
      setReason('');
      toast.success('Kitapçık soru eşlemesi kaydedildi.');
    } catch (e) {
      toast.error('Eşleme kaydedilemedi.', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card id="kitapcik-esleme" className="mt-6 scroll-mt-20">
      <CardHeader
        title="Kitapçık Soru Eşlemesi"
        description="A kitapçığındaki her sorunun diğer kitapçıklardaki karşılığı. Puanlar her kitapçığın kendi anahtarıyla hesaplanır."
        actions={
          <span className="flex gap-1">
            {others.map((b) => (
              <Badge key={b} tone={saved(b) ? 'success' : 'gold'}>{b}: {saved(b) ? 'Kaydedildi' : 'Eksik'}</Badge>
            ))}
          </span>
        }
      />
      <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3">
        {others.map((b) => (
          <button
            key={b}
            type="button"
            role="tab"
            aria-selected={b === booklet}
            onClick={() => setBooklet(b)}
            className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', b === booklet ? 'border-gold-500 text-ink' : 'border-transparent text-muted')}
          >
            A → {b} {issues(b).ok ? '✓' : `(${issues(b).missing} eksik${issues(b).dup ? `, ${issues(b).dup} tekrar` : ''})`}
          </button>
        ))}
      </div>
      <CardBody>
        <div className="mb-3 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<GitCompareArrows className="size-4" />} onClick={() => setMap({ ...map, [booklet]: Array.from({ length: n }, (_, i) => i + 1) })}>
            Aynı sırayı kullan (A ile {booklet} aynı sırada)
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setMap({ ...map, [booklet]: Array<number>(n).fill(0) })}>Temizle</Button>
        </div>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: n }, (_, k) => {
            const p = positions[k] ?? 0;
            const dup = p && (counts.get(p) ?? 0) > 1;
            return (
              <label key={k} className="flex items-center gap-2 border-b border-line/60 py-1.5 text-sm">
                <span className="w-16 font-semibold text-ink">A-{k + 1}</span>
                <span className="text-xs text-muted">({keyA[k]?.accepted.join('/') || '?'})</span>
                <span className="text-muted">→ {booklet}</span>
                <select
                  aria-label={`A ${k + 1}. soru, ${booklet} kitapçığında`}
                  value={p}
                  onChange={(e) => setMap({ ...map, [booklet]: positions.map((x, i) => (i === k ? Number(e.target.value) : x)) })}
                  className={cn('h-8 rounded-md border px-1 text-sm', dup ? 'border-danger text-danger' : !p ? 'border-gold-400' : 'border-line')}
                >
                  <option value={0}>—</option>
                  {Array.from({ length: n }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </select>
                {p > 0 && <span className="text-xs text-muted">({keyB[p - 1]?.accepted.join('/') || '?'})</span>}
              </label>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <p className="text-xs text-muted">Parantezdeki harfler cevap anahtarındaki doğru şıklardır.</p>
          <div className="flex flex-wrap items-end gap-2">
            {changesSaved && (
              <label className="text-xs text-muted">
                Düzeltme gerekçesi
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="mt-1 block h-9 w-64 rounded-md border border-line px-2 text-sm text-ink" placeholder="Örn. B-7 yanlış eşlenmişti" />
              </label>
            )}
            <Button variant="dark" disabled={!allOk || !reasonOk} loading={saving} onClick={save}>Eşlemeyi Kaydet</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
