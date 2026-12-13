import { AlertTriangle, Archive, Download, FlaskConical, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { TextAreaField } from '../../components/ui/FormControls';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { p4, useAiStatus } from '../../services/phase4Service';
import type { ItemSource, ReportCell, ReportModel, ReportScope, ReportType } from '../../types/phase4';

/** Same Turkish number format as the backend report renderers (values must match exactly). */
export const fmtCell = (v: ReportCell | undefined): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toLocaleString('tr-TR', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
  return v;
};
export const fmtPct = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `%${fmtCell(v)}`);

/** Shows why AI is unavailable, or a clear warning when a test fixture answers instead of a real model. */
export function AiStatusNotice({ needStudentData = false, children }: { needStudentData?: boolean; children?: ReactNode }) {
  const { data } = useAiStatus();
  if (!data) return null;
  if (!data.available) {
    // The AI functions stay on screen (disabled) so the instructor sees what exists and why it is closed.
    return (
      <div className="flex items-start gap-3 rounded-lg border border-gold-300 bg-gold-50 px-4 py-3 text-sm" role="status">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-gold-700" />
        <div className="space-y-1">
          <p className="font-medium text-ink">Yapay zekâ desteği şu anda kapalı.</p>
          <p className="text-ink-700">{data.reason} Bilgi İşlem Yöneticisi izin verdiğinde yapay zekâ düğmeleri kullanılabilir olur. Bütün işlemleri elle yapmaya devam edebilirsiniz.</p>
          {children}
        </div>
      </div>
    );
  }
  if (needStudentData && !data.studentAnswerProcessingAllowed) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-line bg-page px-4 py-3 text-sm" role="status">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-gold-700" />
        <p className="text-ink-700">Öğrenci cevaplarının harici yapay zekâ hizmetine gönderilmesine izin verilmemiş. Puanlar elle girilmelidir.</p>
      </div>
    );
  }
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border px-4 py-2 text-sm ${data.testFixture ? 'border-danger/30 bg-danger-soft text-danger' : 'border-line bg-white text-ink-700'}`} role="status">
      {data.testFixture ? <FlaskConical className="size-4" /> : <Sparkles className="size-4 text-gold-700" />}
      {data.testFixture ? (
        <span><strong>Test ortamı:</strong> yapay zekâ yanıtları gerçek bir modelden değil, otomatik testlerin sahte sunucusundan gelir.</span>
      ) : (
        <span>Yapay zekâ desteği açık. Öneriler siz onaylamadan hiçbir kayda yansımaz.</span>
      )}
    </div>
  );
}

const SOURCE: Record<ItemSource, { label: string; tone: 'success' | 'gold' | 'dark' | 'neutral' }> = {
  BELGE: { label: 'Belgede yazılı', tone: 'success' },
  BELGE_ISARET: { label: 'Belgede işaretli', tone: 'success' },
  AI_BELGE: { label: 'Yapay zekâ belgede buldu', tone: 'gold' },
  AI_ONERI: { label: 'Yapay zekânın çözümü', tone: 'gold' },
  OGRETIM_ELEMANI: { label: 'Öğretim elemanı', tone: 'dark' },
  YOK: { label: 'Belgede yok', tone: 'neutral' },
};
export const SourceBadge = ({ source }: { source: ItemSource }) => <Badge tone={SOURCE[source].tone}>{SOURCE[source].label}</Badge>;

/** Download buttons for one report type; the file is rendered from the same model as the preview. */
export function ReportButtons({ type, scope, compact }: { type: ReportType; scope: ReportScope; compact?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [note, setNote] = useState('');
  const run = async (format: 'pdf' | 'xlsx' | 'docx') => {
    setBusy(format);
    try {
      await p4.reportDownload(type, scope, format);
    } catch (e) {
      toast.error('Rapor indirilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const archive = async () => {
    setBusy('archive');
    try {
      await p4.archiveReport(type, scope, note || undefined);
      toast.success('Rapor arşive kaydedildi.');
      setArchiveOpen(false);
      setNote('');
    } catch (e) {
      toast.error('Arşive kaydedilemedi.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {(['pdf', 'xlsx', 'docx'] as const).map((f) => (
        <Button key={f} size="sm" variant="secondary" icon={<Download className="size-4" />} loading={busy === f} onClick={() => run(f)}>
          {f === 'pdf' ? 'PDF' : f === 'xlsx' ? 'Excel' : 'Word'}
        </Button>
      ))}
      {!compact && (
        <Button size="sm" variant="ghost" icon={<Archive className="size-4" />} onClick={() => setArchiveOpen(true)}>
          Arşive Kaydet
        </Button>
      )}
      <Dialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title="Raporu arşive kaydet"
        description="Bugünkü değerler saklanır; sonraki değişiklikler bu kopyayı etkilemez."
        busy={busy === 'archive'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setArchiveOpen(false)}>Vazgeç</Button>
            <Button onClick={archive} loading={busy === 'archive'}>Arşive Kaydet</Button>
          </>
        }
      >
        <TextAreaField label="Not (isteğe bağlı)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      </Dialog>
    </div>
  );
}

/** Renders a report model exactly as the files show it. */
export function ReportPreview({ model }: { model: ReportModel }) {
  return (
    <div className="space-y-5">
      <Card className="p-5">
        <h2 className="text-lg font-semibold text-ink">{model.title}</h2>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {model.header.map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="text-muted">{k}:</dt>
              <dd className="font-medium text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {model.anonymized && <p className="mt-3 text-sm text-muted">Öğrenci kimlik bilgileri bu raporda yer almaz.</p>}
        {model.notes.map((n) => (
          <p key={n} className="mt-2 text-sm text-gold-700">Not: {n}</p>
        ))}
      </Card>
      {model.sections.map((s) => (
        <Card key={s.heading} className="p-5">
          <h3 className="font-semibold text-ink">{s.heading}</h3>
          {s.kv && (
            <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {s.kv.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-line/60 py-1">
                  <dt className="text-muted">{k}</dt>
                  <dd className="font-semibold text-ink tabular-nums">{fmtCell(v)}</dd>
                </div>
              ))}
            </dl>
          )}
          {s.table && (
            <div className="mt-3 overflow-x-auto">
              <Table>
                <THead>
                  <TR>{s.table.columns.map((c) => <TH key={c}>{c}</TH>)}</TR>
                </THead>
                <TBody>
                  {s.table.rows.map((r, i) => (
                    <TR key={i}>{r.map((v, j) => <TD key={j} className="tabular-nums">{fmtCell(v)}</TD>)}</TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
          {s.paragraphs?.map((p) => (
            <p key={p} className="mt-2 text-sm text-ink-700">{p}</p>
          ))}
          {!!s.papers?.length && (
            <ul className="mt-4 grid gap-4 md:grid-cols-2">
              {s.papers.map((p) => p.svg && <li key={p.studentId}><img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(p.svg)}`} alt={`${p.fullName}: puan ${fmtCell(p.score)}, ${p.correct} doğru, ${p.wrong + p.invalid} yanlış, ${p.blank} boş`} className="w-full rounded-lg border border-line" /></li>)}
            </ul>
          )}
        </Card>
      ))}
    </div>
  );
}
