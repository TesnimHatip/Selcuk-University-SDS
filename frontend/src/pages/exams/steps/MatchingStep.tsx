import { Check, Link2, RefreshCw, Search, Unlink, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { SelectField, TextField } from '../../../components/ui/FormControls';
import { EmptyState, ErrorState, LoadingState } from '../../../components/ui/States';
import { TBody, TD, TH, THead, TR, Table } from '../../../components/ui/Table';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { examService, useExamCache, useMatching } from '../../../services/examService';
import type { MatchCandidate, MatchingView, RecordView, StudentMatchView } from '../../../types';
import { StepFooter } from '../components/StepFooter';
import type { StepProps } from './types';

type Tab = 'MATCHED' | 'UNMATCHED' | 'CONFLICT' | 'NEEDS_REVIEW' | 'RECORDS';

const REASON_LABELS: Record<MatchCandidate['reason'], string> = {
  EXACT: 'Aynı öğrenci numarası',
  LEADING_ZEROS: 'Numara başındaki sıfırlar farklı',
  NUMBER_TYPO: 'Numarada tek hane farkı',
  NAME: 'Ad soyad benzerliği',
};

const ISSUE_LABELS: Record<RecordView['issue'], string> = {
  DUPLICATE_NUMBER: 'Aynı numara birden fazla optik kayıtta var',
  NOT_IN_CLASS_LIST: 'Sınıf listesinde bu numara yok',
  CANDIDATE: 'Bir öğrenci için öneri olarak bekliyor',
  DISMISSED: 'Öğretim üyesi tarafından reddedildi',
};

const METHOD_LABELS = { AUTO: 'Otomatik', MANUAL: 'Manuel', SUGGESTION_CONFIRMED: 'Onaylandı' } as const;

function RecordSummary({ r }: { r: MatchCandidate }) {
  return (
    <span className="block">
      <span className="font-medium text-ink tabular-nums">{r.studentNumber}</span>
      <span className="text-ink-700"> · {r.studentName || 'İsim yok'}</span>
      <span className="block text-xs text-muted">
        Satır {r.lineNumber} · Kitapçık {r.bookletType || '—'}
      </span>
    </span>
  );
}

/** 3. Veri Eşleştirme — class list ↔ optical records. Uncertain matches always need teacher confirmation. */
export function MatchingStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const { data, isLoading, error, refetch } = useMatching(exam._id, true);
  const [tab, setTab] = useState<Tab | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [assignFor, setAssignFor] = useState<StudentMatchView | null>(null);
  const [assignRecord, setAssignRecord] = useState<RecordView | null>(null);

  const run = async (key: string, action: () => Promise<{ exam: typeof exam; matching: MatchingView }>, success?: string) => {
    setBusy(key);
    try {
      const result = await action();
      cache.setExam(result.exam);
      cache.setMatching(result.matching);
      if (success) toast.success(success);
    } catch (e) {
      toast.error('İşlem yapılamadı.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const term = search.trim().toLocaleLowerCase('tr-TR');
  const filterStudents = (list: StudentMatchView[]) =>
    list.filter((s) => !term || s.studentNumber.includes(term) || s.fullName.toLocaleLowerCase('tr-TR').includes(term));

  const groups = useMemo(() => {
    const students = data?.students ?? [];
    return {
      MATCHED: students.filter((s) => s.status === 'MATCHED'),
      UNMATCHED: students.filter((s) => s.status === 'UNMATCHED'),
      CONFLICT: students.filter((s) => s.status === 'CONFLICT'),
      NEEDS_REVIEW: students.filter((s) => s.status === 'NEEDS_REVIEW'),
    };
  }, [data]);

  if (isLoading) return <LoadingState label="Eşleştirme hazırlanıyor..." />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const { summary } = data;
  // Open the most urgent tab first.
  const currentTab: Tab = tab ?? (summary.conflicts ? 'CONFLICT' : summary.needsReview ? 'NEEDS_REVIEW' : 'MATCHED');
  const tabs: { id: Tab; label: string; count: number; tone: string }[] = [
    { id: 'MATCHED', label: 'Eşleşen', count: summary.matched, tone: 'text-success' },
    { id: 'UNMATCHED', label: 'Eşleşmeyen', count: summary.unmatched, tone: 'text-ink-700' },
    { id: 'CONFLICT', label: 'Çakışan', count: summary.conflicts, tone: 'text-danger' },
    { id: 'NEEDS_REVIEW', label: 'Kontrol Gerekli', count: summary.needsReview, tone: 'text-gold-700' },
    { id: 'RECORDS', label: 'Atanmamış Optik Kayıtlar', count: summary.unassignedRecords, tone: 'text-ink-700' },
  ];

  const complete = async () => {
    setCompleting(true);
    try {
      cache.setExam(await examService.completeStep(exam._id, 'matching'));
      onNext();
    } catch (e) {
      toast.error('Devam edilemedi.', getErrorMessage(e));
    } finally {
      setCompleting(false);
    }
  };

  return (
    <>
      <Card className={cn('mb-5 flex flex-col gap-3 p-5 sm:flex-row sm:items-center', summary.canComplete ? 'border-success/30' : 'border-gold-200')}>
        <div className="flex-1">
          <p className="text-lg font-semibold text-ink">
            {summary.matched} / {summary.total} öğrenci başarıyla eşleştirildi.
          </p>
          <p className="mt-0.5 text-sm text-muted">
            {summary.canComplete
              ? summary.unmatched > 0
                ? `${summary.unmatched} öğrencinin optik kaydı yok; bu öğrenciler sınava girmemiş sayılacak.`
                : 'Tüm öğrenciler eşleşti.'
              : 'Çakışan ve manuel kontrol gereken kayıtları çözmeden devam edemezsiniz.'}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          icon={<RefreshCw className="size-4" />}
          loading={busy === 'auto'}
          onClick={() => run('auto', () => examService.autoMatch(exam._id), undefined)}
        >
          Otomatik Eşleştir
        </Button>
      </Card>

      <Card>
        <div role="tablist" aria-label="Eşleştirme durumu" className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              type="button"
              aria-selected={currentTab === t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                '-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap',
                currentTab === t.id ? 'border-gold-500 text-ink' : 'border-transparent text-muted hover:text-ink',
              )}
            >
              {t.label}
              <span className={cn('rounded-full bg-page px-2 py-0.5 text-xs font-semibold tabular-nums', t.count > 0 && t.tone)}>{t.count}</span>
            </button>
          ))}
        </div>
        <div className="border-b border-line p-4">
          <TextField aria-label="Ara" placeholder="Öğrenci no veya ad ile ara" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} containerClassName="max-w-md" />
        </div>

        {currentTab === 'MATCHED' && (
          <StudentTable empty="Eşleşen öğrenci yok." rows={filterStudents(groups.MATCHED)} columns={['Öğrenci', 'Optik Kayıt', 'Kitapçık', 'Yöntem', '']}>
            {(s) => (
              <>
                <TD>
                  <RecordSummary r={s.record!} />
                </TD>
                <TD>
                  <Badge tone="dark">{s.bookletType}</Badge>
                  {s.bookletOverride && <span className="ml-1 text-xs text-muted">(manuel)</span>}
                </TD>
                <TD>
                  <Badge tone={s.matchMethod === 'AUTO' ? 'success' : 'gold'}>{s.matchMethod ? METHOD_LABELS[s.matchMethod] : '—'}</Badge>
                </TD>
                <TD className="text-right">
                  <Button size="sm" variant="ghost" icon={<Unlink className="size-4" />} loading={busy === s.studentId} onClick={() => run(s.studentId, () => examService.assign(exam._id, s.studentId, null), 'Eşleşme kaldırıldı.')}>
                    Kaldır
                  </Button>
                </TD>
              </>
            )}
          </StudentTable>
        )}

        {currentTab === 'UNMATCHED' && (
          <StudentTable empty="Eşleşmeyen öğrenci yok." rows={filterStudents(groups.UNMATCHED)} columns={['Öğrenci', 'Durum', '']}>
            {(s) => (
              <>
                <TD className="text-sm text-muted">Optik kaydı bulunamadı (sınava girmemiş olabilir).</TD>
                <TD className="text-right">
                  <Button size="sm" variant="secondary" icon={<Link2 className="size-4" />} onClick={() => setAssignFor(s)} disabled={data.unassignedRecords.length === 0}>
                    Optik Kayıt Ata
                  </Button>
                </TD>
              </>
            )}
          </StudentTable>
        )}

        {(currentTab === 'CONFLICT' || currentTab === 'NEEDS_REVIEW') && (
          <div className="divide-y divide-line">
            {filterStudents(groups[currentTab]).length === 0 && (
              <EmptyState title={currentTab === 'CONFLICT' ? 'Çakışan kayıt yok' : 'Kontrol gereken kayıt yok'} />
            )}
            {filterStudents(groups[currentTab]).map((s) => (
              <div key={s.studentId} className="flex flex-col gap-3 p-4 lg:flex-row lg:items-start">
                <div className="lg:w-64">
                  <p className="font-medium text-ink tabular-nums">{s.studentNumber}</p>
                  <p className="text-sm text-ink-700">{s.fullName}</p>
                  <p className="mt-1 text-xs text-muted">
                    {s.status === 'CONFLICT'
                      ? 'Bu numarayla birden fazla optik form okutulmuş. Doğru olanı seçin.'
                      : s.reviewReason === 'BOOKLET'
                        ? 'Optik formda kitapçık türü okunamadı veya geçersiz. Kitapçığı seçin.'
                        : 'Kesin olmayan eşleşme önerisi. Onaylamadan atanmaz.'}
                  </p>
                </div>
                <div className="flex-1 space-y-2">
                  {s.reviewReason === 'BOOKLET' ? (
                    <div className="flex flex-wrap items-end gap-3 rounded-lg border border-line p-3">
                      <div className="min-w-0 flex-1">
                        <RecordSummary r={s.record!} />
                      </div>
                      <SelectField
                        aria-label="Kitapçık seç"
                        containerClassName="w-40"
                        value={s.bookletOverride ?? ''}
                        disabled={busy === s.studentId}
                        onChange={(e) => run(s.studentId, () => examService.setBooklet(exam._id, s.studentId, e.target.value || null), 'Kitapçık seçildi.')}
                      >
                        <option value="">Kitapçık seçin</option>
                        {data.bookletCodes.map((c) => (
                          <option key={c} value={c}>
                            Kitapçık {c}
                          </option>
                        ))}
                      </SelectField>
                    </div>
                  ) : (
                    s.candidates.map((c) => (
                      <div key={c.opticalRecordId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3">
                        <div className="min-w-0 flex-1 basis-48">
                          <RecordSummary r={c} />
                          <span className="mt-1 inline-flex items-center gap-1.5 text-xs text-gold-700">
                            {REASON_LABELS[c.reason]}
                            {c.similarity > 0 && c.reason !== 'EXACT' && ` · isim benzerliği %${Math.round(c.similarity * 100)}`}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          {s.status === 'NEEDS_REVIEW' && (
                            <Button size="sm" variant="secondary" icon={<X className="size-4 text-danger" />} disabled={!!busy} onClick={() => run(s.studentId + c.opticalRecordId + 'x', () => examService.dismiss(exam._id, s.studentId, [c.opticalRecordId]), 'Öneri reddedildi.')}>
                              Reddet
                            </Button>
                          )}
                          <Button size="sm" variant="dark" icon={<Check className="size-4" />} disabled={!!busy} loading={busy === s.studentId + c.opticalRecordId} onClick={() => run(s.studentId + c.opticalRecordId, () => examService.assign(exam._id, s.studentId, c.opticalRecordId, s.status === 'NEEDS_REVIEW'), 'Eşleştirme kaydedildi.')}>
                            {s.status === 'CONFLICT' ? 'Bunu Ata' : 'Onayla'}
                          </Button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {currentTab === 'RECORDS' && (
          <div>
            {data.unassignedRecords.length === 0 ? (
              <EmptyState title="Atanmamış optik kayıt yok" />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Optik Kayıt</TH>
                    <TH>Açıklama</TH>
                    <TH />
                  </tr>
                </THead>
                <TBody>
                  {data.unassignedRecords
                    .filter((r) => !term || r.studentNumber.includes(term) || r.studentName.toLocaleLowerCase('tr-TR').includes(term))
                    .map((r) => (
                      <TR key={r.opticalRecordId}>
                        <TD>
                          <RecordSummary r={r} />
                        </TD>
                        <TD className="text-sm">{ISSUE_LABELS[r.issue]}</TD>
                        <TD className="text-right">
                          <Button size="sm" variant="secondary" icon={<Link2 className="size-4" />} onClick={() => setAssignRecord(r)}>
                            Öğrenciye Ata
                          </Button>
                        </TD>
                      </TR>
                    ))}
                </TBody>
              </Table>
            )}
          </div>
        )}
      </Card>

      <PickerDialog
        open={!!assignFor}
        title={assignFor ? `${assignFor.studentNumber} · ${assignFor.fullName} için optik kayıt seçin` : ''}
        items={data.unassignedRecords.map((r) => ({ id: r.opticalRecordId, primary: `${r.studentNumber} · ${r.studentName || 'İsim yok'}`, secondary: `Satır ${r.lineNumber} · Kitapçık ${r.bookletType || '—'} · ${ISSUE_LABELS[r.issue]}` }))}
        onClose={() => setAssignFor(null)}
        onPick={(id) => {
          const s = assignFor!;
          setAssignFor(null);
          void run(s.studentId, () => examService.assign(exam._id, s.studentId, id), 'Eşleştirme kaydedildi.');
        }}
      />
      <PickerDialog
        open={!!assignRecord}
        title={assignRecord ? `${assignRecord.studentNumber} numaralı optik kaydı hangi öğrenciye atansın?` : ''}
        items={data.students
          .filter((s) => s.status !== 'MATCHED' && !(s.status === 'NEEDS_REVIEW' && s.reviewReason === 'BOOKLET'))
          .map((s) => ({ id: s.studentId, primary: `${s.studentNumber} · ${s.fullName}`, secondary: s.status === 'UNMATCHED' ? 'Eşleşmeyen' : s.status === 'CONFLICT' ? 'Çakışan' : 'Kontrol bekliyor' }))}
        onClose={() => setAssignRecord(null)}
        onPick={(studentId) => {
          const r = assignRecord!;
          setAssignRecord(null);
          void run(studentId, () => examService.assign(exam._id, studentId, r.opticalRecordId), 'Eşleştirme kaydedildi.');
        }}
      />

      <StepFooter
        onBack={onBack}
        onNext={complete}
        nextDisabled={!summary.canComplete || !!busy}
        nextLoading={completing}
        hint={
          summary.canComplete
            ? 'İleri dediğinizde her öğrenci kendi kitapçığının cevap anahtarına göre puanlanır.'
            : `${summary.conflicts} çakışan, ${summary.needsReview} manuel kontrol gereken kayıt var.`
        }
      />
    </>
  );
}

function StudentTable({
  rows,
  columns,
  empty,
  children,
}: {
  rows: StudentMatchView[];
  columns: string[];
  empty: string;
  children: (s: StudentMatchView) => React.ReactNode;
}) {
  if (rows.length === 0) return <EmptyState title={empty} />;
  return (
    <Table>
      <THead>
        <tr>
          {columns.map((c, i) => (
            <TH key={i} className={i === columns.length - 1 ? 'text-right' : undefined}>
              {c}
            </TH>
          ))}
        </tr>
      </THead>
      <TBody>
        {rows.map((s) => (
          <TR key={s.studentId}>
            <TD>
              <span className="block font-medium text-ink tabular-nums">{s.studentNumber}</span>
              <span className="text-sm">{s.fullName}</span>
            </TD>
            {children(s)}
          </TR>
        ))}
      </TBody>
    </Table>
  );
}

function PickerDialog({
  open,
  title,
  items,
  onClose,
  onPick,
}: {
  open: boolean;
  title: string;
  items: { id: string; primary: string; secondary: string }[];
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLocaleLowerCase('tr-TR');
  const list = items.filter((i) => !term || i.primary.toLocaleLowerCase('tr-TR').includes(term));
  return (
    <Dialog open={open} onClose={onClose} title={title} size="lg" description="Bir kayıt yalnızca tek bir öğrenciye atanabilir.">
      <TextField aria-label="Ara" placeholder="Ara" icon={<Search className="size-4" />} value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="mt-3 max-h-96 divide-y divide-line overflow-y-auto rounded-lg border border-line">
        {list.length === 0 && <EmptyState title="Uygun kayıt yok" />}
        {list.map((i) => (
          <button key={i.id} type="button" onClick={() => onPick(i.id)} className="block w-full px-4 py-3 text-left hover:bg-gold-50">
            <span className="block text-sm font-medium text-ink">{i.primary}</span>
            <span className="block text-xs text-muted">{i.secondary}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}
