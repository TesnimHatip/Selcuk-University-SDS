import { useRef, useState } from 'react';
import { ConfirmDialog } from '../../../components/ui/Dialog';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { examService, useExamCache } from '../../../services/examService';
import type { Exam } from '../../../types';

type Kind = 'optical' | 'class-list' | 'project-scores' | 'question';

/**
 * Upload handler for exam files. Replacing a file after step 1 resets later
 * steps, so the teacher confirms first; the request then carries replace=true.
 */
export function useExamUpload(exam: Exam) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const [pending, setPending] = useState<{ label: string; kind: Kind } | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const askReplace = (label: string, kind: Kind) =>
    new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      setPending({ label, kind });
    });

  const close = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setPending(null);
  };

  const upload = async (kind: Kind, label: string, file: File, onProgress: (p: number) => void, templateId?: string) => {
    const existing = kind === 'optical' ? exam.files.optical : kind === 'class-list' ? exam.files.classList : undefined;
    let replace = false;
    if (existing && exam.completedStep >= 1) {
      if (!(await askReplace(label, kind))) return null;
      replace = true;
    }
    try {
      const result = await examService.uploadFile(exam._id, kind, file, { replace, onProgress, templateId });
      cache.setExam(result.data.exam);
      cache.invalidateMatching();
      toast.success(result.message);
      return result.data;
    } catch (error) {
      const details = (error as { response?: { data?: { errors?: { message: string }[] } } }).response?.data?.errors;
      const extra = details && details.length > 1 ? ` (${details.length} sorun)` : '';
      throw new Error(getErrorMessage(error, 'Dosya yüklenemedi.') + extra);
    }
  };

  const confirmDialog = (
    <ConfirmDialog
      open={!!pending}
      onClose={() => close(false)}
      title={`${pending?.label ?? 'Dosya'} değiştirilsin mi?`}
      description={
        pending?.kind === 'class-list'
          ? 'Sınıf listesini değiştirdiğinizde eşleştirme ve puanlama adımları yeniden yapılmalıdır. Bonuslar, manuel puan değişiklikleri ve öğrenci değişiklik geçmişi silinir; cevap anahtarı ve listede kalan öğrencilerin proje notları korunur.'
          : 'Optik dosyasını değiştirdiğinizde eşleştirme ve puanlama adımları yeniden yapılmalıdır. Manuel puan değişiklikleri sıfırlanır (değişiklik geçmişi korunur); cevap anahtarı, bonuslar ve proje notları korunur.'
      }
      confirmLabel="Değiştir"
      tone="danger"
      onConfirm={() => close(true)}
    />
  );

  return { upload, confirmDialog };
}
