import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { cn } from '../../lib/cn';
import { p4 } from '../../services/phase4Service';
import type { PaperCounts, PaperView } from '../../types/phase4';
import { fmtCell } from '../phase4/common';
import { PaperCountFields, validCounts } from './SubmitReportCard';

const GROUPS: { id: PaperView['group']; title: string }[] = [
  { id: 'EN_IYI', title: 'En yüksek puanlı kâğıtlar' },
  { id: 'ORTA', title: 'Orta düzey kâğıtlar' },
  { id: 'EN_ZAYIF', title: 'En düşük puanlı kâğıtlar' },
  { id: 'SECILEN', title: 'Seçilen öğrenci' },
];

/** The SVG comes from our own backend; as an image source it cannot run scripts. */
export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function PaperSheet({ paper, className }: { paper: PaperView; className?: string }) {
  return <img src={svgUrl(paper.svg ?? '')} alt={`${paper.fullName} sınav kâğıdı: puan ${fmtCell(paper.score)}, ${paper.correct} doğru, ${paper.wrong + paper.invalid} yanlış, ${paper.blank} boş`} className={className ?? 'w-full'} />;
}

/** Prints every chosen sheet, one per page, without the application around it. */
function PrintArea({ papers }: { papers: PaperView[] }) {
  return createPortal(
    <div className="hidden print:block">
      {papers.map((p) => <div key={p.studentId} className="print-page"><PaperSheet paper={p} /></div>)}
    </div>,
    document.body,
  );
}

/** "Sınav Kâğıtları": best, middle and weakest papers with the result drawn on the optical sheet. */
export function PapersPanel({ examId }: { examId: string }) {
  const toast = useToast();
  const [counts, setCounts] = useState<PaperCounts>({ high: 1, middle: 1, low: 1 });
  const [anonymize, setAnonymize] = useState(false);
  const [open, setOpen] = useState<PaperView | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = validCounts(counts);
  const q = useMemo(() => ({ ...counts, anonymize }), [counts, anonymize]);
  const { data, isLoading, error, refetch, isFetching } = useQuery({ queryKey: ['exams', examId, 'papers', q], queryFn: () => p4.papers(examId, q), enabled: valid, placeholderData: (p) => p });

  const download = async () => {
    setBusy(true);
    try {
      await p4.papersPdf(examId, q);
    } catch (e) {
      toast.error('PDF hazırlanamadı.', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card>
        <CardBody className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="w-full max-w-md"><PaperCountFields value={counts} onChange={setCounts} /></div>
          <label className="flex h-10 items-center gap-2 text-sm text-ink"><input type="checkbox" className="size-4 accent-ink" checked={anonymize} onChange={(e) => setAnonymize(e.target.checked)} /> Öğrenci kimliğini gizle</label>
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" icon={<Printer className="size-4" />} disabled={!data?.papers.length} onClick={() => window.print()}>Yazdır</Button>
            <Button icon={<Download className="size-4" />} loading={busy} disabled={!valid || !data?.papers.length} onClick={download}>PDF İndir</Button>
          </div>
        </CardBody>
        {data && <p className="border-t border-line px-5 py-3 text-xs text-muted">{data.method}</p>}
      </Card>
      {isLoading && <LoadingState label="Kâğıtlar hazırlanıyor..." />}
      {error && <Card className="mt-4"><ErrorState error={error} onRetry={() => refetch()} /></Card>}
      {data && data.papers.length === 0 && <Card className="mt-4"><EmptyState title="Gösterilecek kâğıt yok" description="Puanlanmış öğrenci olduğunda ve sayı 0’dan büyükse kâğıtlar burada görünür." /></Card>}
      <div className={cn('mt-6 grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3', isFetching && 'opacity-60 transition-opacity')}>
        {GROUPS.map((g) => {
          const list = data?.papers.filter((p) => p.group === g.id) ?? [];
          if (!list.length) return null;
          return (
            <section key={g.id} aria-labelledby={`grup-${g.id}`}>
              <h3 id={`grup-${g.id}`} className="mb-3 font-semibold text-ink">{g.title}</h3>
              <ul className="space-y-4">
                {list.map((p) => (
                  <li key={p.studentId}>
                    <button type="button" onClick={() => setOpen(p)} className="group block w-full overflow-hidden rounded-xl border border-line bg-white text-left hover:border-gold-500">
                      <span className="block h-80 overflow-hidden border-b border-line bg-white"><PaperSheet paper={p} className="w-full group-hover:opacity-90" /></span>
                      <span className="flex items-center justify-between gap-3 px-4 py-3">
                        <span className="min-w-0"><span className="block truncate font-medium text-ink">{p.fullName}</span><span className="block text-xs text-muted">{p.studentNumber || 'Anonim'}{p.booklet ? `, kitapçık ${p.booklet}` : ''}</span></span>
                        <span className="text-right"><span className="block text-lg font-semibold text-ink tabular-nums">{fmtCell(p.score)}</span><span className="block text-xs text-muted tabular-nums"><span className="text-success">{p.correct} D</span>, <span className="text-danger">{p.wrong + p.invalid} Y</span>, {p.blank} B</span></span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      {data && <PrintArea papers={data.papers} />}
      <Dialog open={!!open} onClose={() => setOpen(null)} size="xl" title={open ? `${open.fullName}${open.studentNumber ? ` (${open.studentNumber})` : ''}` : ''} footer={<Button variant="secondary" onClick={() => setOpen(null)}>Kapat</Button>}>
        {open && (
          <>
            <p className="mb-3"><Badge tone={open.source === 'TARAMA' ? 'success' : 'neutral'}>{open.source === 'TARAMA' ? 'Öğrencinin taranmış formu' : 'Optik kayıttan yeniden oluşturuldu'}</Badge></p>
            <PaperSheet paper={open} className="w-full rounded-lg border border-line" />
          </>
        )}
      </Dialog>
    </>
  );
}
