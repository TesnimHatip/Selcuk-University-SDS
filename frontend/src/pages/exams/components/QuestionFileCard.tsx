import { Download, FileQuestion, Sparkles, UploadCloud } from 'lucide-react';
import { useRef, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button, ButtonLink } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { formatBytes } from '../../../lib/exams';
import { formatDateTime } from '../../../lib/format';
import { examService, useExamCache } from '../../../services/examService';
import type { Exam } from '../../../types';

/** Question file (PDF/Word). Stored privately; read on "AI Cevap Anahtarı Kontrolü" (PDF/DOCX). */
export function QuestionFileCard({ exam, disabled }: { exam: Exam; disabled?: boolean }) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const file = exam.files.question;

  const upload = async (selected: File | undefined) => {
    if (!selected) return;
    if (!/\.(pdf|docx|doc)$/i.test(selected.name)) return toast.error('Yalnızca PDF veya Word dosyası yükleyebilirsiniz.');
    if (selected.size > 15 * 1024 * 1024) return toast.error('Soru dosyası en fazla 15 MB olabilir.');
    setBusy(true);
    try {
      const result = await examService.uploadFile(exam._id, 'question', selected);
      cache.setExam(result.data.exam);
      toast.success(result.message);
    } catch (e) {
      toast.error('Soru dosyası yüklenemedi.', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-page text-ink-700"><FileQuestion className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-ink">Soru Dosyası</h3>
            <Badge>İsteğe bağlı</Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted">Sınav sorularının PDF veya Word dosyası (en fazla 15 MB). Dosya yalnızca bu dersin ekibi tarafından indirilebilir.</p>
        </div>
      </div>
      {file && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-page/60 px-3 py-2 text-sm">
          <span className="font-medium text-ink">{file.originalName}</span>
          <span className="text-xs text-muted">{formatBytes(file.size)} · {formatDateTime(file.uploadedAt)}</span>
          <Button size="sm" variant="ghost" className="ml-auto" icon={<Download className="size-4" />} onClick={() => examService.downloadQuestionFile(exam._id, file.originalName).catch((e) => toast.error('İndirilemedi.', getErrorMessage(e)))}>
            İndir
          </Button>
        </div>
      )}
      <div>
        <Button size="sm" variant="secondary" icon={<UploadCloud className="size-4" />} loading={busy} disabled={disabled} onClick={() => inputRef.current?.click()}>
          {file ? 'Soru Dosyasını Değiştir' : 'Soru Dosyası Yükle'}
        </Button>
        {file && (
          <ButtonLink size="sm" variant="ghost" className="ml-2" to={`/sinavlar/${exam._id}/cevap-anahtari-kontrolu`} icon={<Sparkles className="size-4" />}>
            AI ile Cevap Anahtarı Oluştur
          </ButtonLink>
        )}
        <input ref={inputRef} type="file" accept=".pdf,.docx,.doc" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    </Card>
  );
}
