import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileText, RefreshCw, UploadCloud } from 'lucide-react';
import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { cn } from '../../../lib/cn';
import { formatDateTime } from '../../../lib/format';
import { formatBytes } from '../../../lib/exams';
import type { UploadedFile } from '../../../types';

interface FileUploadCardProps {
  title: string;
  description: ReactNode;
  accept: '.txt' | '.xlsx';
  maxSizeMb: number;
  file?: UploadedFile;
  recordLabel: string;
  /** Uploads the file; reports progress 0..100. Rejects with a Turkish message. */
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
  disabled?: boolean;
  children?: ReactNode;
}

/** Drag & drop upload with client-side checks, progress bar and stored-file summary. */
export function FileUploadCard({ title, description, accept, maxSizeMb, file, recordLabel, onUpload, disabled, children }: FileUploadCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [showWarnings, setShowWarnings] = useState(false);
  const Icon = accept === '.txt' ? FileText : FileSpreadsheet;

  const handle = async (selected: File | undefined) => {
    if (!selected || disabled) return;
    setError('');
    if (!selected.name.toLowerCase().endsWith(accept)) {
      setError(`Yalnızca ${accept} uzantılı dosya yükleyebilirsiniz.`);
      return;
    }
    if (selected.size === 0) {
      setError('Seçilen dosya boş.');
      return;
    }
    if (selected.size > maxSizeMb * 1024 * 1024) {
      setError(`Dosya boyutu en fazla ${maxSizeMb} MB olabilir.`);
      return;
    }
    setProgress(0);
    try {
      await onUpload(selected, setProgress);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dosya yüklenemedi.');
    } finally {
      setProgress(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void handle(event.dataTransfer.files[0]);
  };

  const uploading = progress !== null;

  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3 border-b border-line px-5 py-4">
        <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', file ? 'bg-success-soft text-success' : 'bg-page text-ink-700')}>
          {file ? <CheckCircle2 className="size-5" /> : <Icon className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink">{title}</h3>
            <Badge>{accept}</Badge>
            {file ? <Badge tone="success">Yüklendi</Badge> : <Badge tone="gold">Zorunlu</Badge>}
          </div>
          <p className="mt-0.5 text-sm text-muted">{description}</p>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-5">
        {file && !uploading && (
          <div className="rounded-lg border border-line bg-page/60 p-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium text-ink" title={file.originalName}>
                {file.originalName}
              </span>
              <span className="text-xs text-muted">{formatBytes(file.size)}</span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>
                <strong className="font-semibold text-ink">{file.recordCount}</strong> {recordLabel}
              </span>
              <span>{formatDateTime(file.uploadedAt)}</span>
              {file.encoding && <span>Kodlama: {file.encoding === 'windows-1254' ? 'Windows-1254 (Türkçe)' : 'UTF-8'}</span>}
            </div>
            {file.warnings.length > 0 && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowWarnings((v) => !v)}
                  className="flex items-center gap-1.5 text-xs font-medium text-gold-700 hover:underline"
                >
                  <AlertTriangle className="size-3.5" />
                  {file.warnings.length} satır atlandı / uyarı {showWarnings ? '(gizle)' : '(göster)'}
                </button>
                {showWarnings && (
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-md border border-gold-200 bg-gold-50 p-2 text-xs text-ink-700">
                    {file.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {uploading ? (
          <div role="status" className="rounded-lg border border-line p-4">
            <div className="mb-2 flex justify-between text-sm">
              <span className="font-medium text-ink">{progress! < 100 ? 'Yükleniyor...' : 'Dosya işleniyor...'}</span>
              <span className="text-muted tabular-nums">%{progress}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-page">
              <div className="h-full rounded-full bg-gold-500 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : file ? (
          <Button
            variant="secondary"
            icon={<RefreshCw className="size-4" />}
            onClick={() => inputRef.current?.click()}
            disabled={disabled}
            className="self-start"
          >
            Dosyayı Değiştir
          </Button>
        ) : (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              'flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors',
              dragging ? 'border-gold-500 bg-gold-50' : 'border-line-strong bg-page/40',
            )}
          >
            <UploadCloud className="size-8 text-subtle" />
            <p className="text-sm text-ink-700">Dosyayı buraya sürükleyin veya</p>
            <Button variant="dark" size="sm" onClick={() => inputRef.current?.click()} disabled={disabled}>
              Dosya Seç
            </Button>
            <p className="text-xs text-muted">
              {accept} · en fazla {maxSizeMb} MB
            </p>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </div>
        )}
        {children}
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => void handle(e.target.files?.[0])}
          aria-label={`${title} seç`}
        />
      </div>
    </Card>
  );
}
