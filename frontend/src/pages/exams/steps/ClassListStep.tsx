import { useState } from 'react';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { examService, useExamCache } from '../../../services/examService';
import { FileUploadCard } from '../components/FileUploadCard';
import { StepFooter } from '../components/StepFooter';
import { useExamUpload } from '../components/useExamUpload';
import { QuestionFileCard } from '../components/QuestionFileCard';
import type { StepProps } from './types';

/** 1. Sınav Oluşturma (open ended): class list and question file. */
export function ClassListStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const { upload, confirmDialog } = useExamUpload(exam);
  const [completing, setCompleting] = useState(false);

  const next = async () => {
    setCompleting(true);
    try {
      cache.setExam(await examService.completeStep(exam._id, 'class-list'));
      onNext();
    } catch (e) {
      toast.error('Devam edilemedi.', getErrorMessage(e));
    } finally {
      setCompleting(false);
    }
  };

  return (
    <>
      <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
        <FileUploadCard
          title="Sınıf Listesi"
          description='En az "Öğrenci No" ve "Ad Soyad" sütunlarını içeren Excel dosyası. Tekrarlanan öğrenci numarası olan dosyalar kabul edilmez.'
          accept=".xlsx"
          maxSizeMb={5}
          file={exam.files.classList}
          recordLabel="öğrenci"
          onUpload={async (file, onProgress) => {
            await upload('class-list', 'Sınıf listesi', file, onProgress);
          }}
        />
        <QuestionFileCard exam={exam} />
      </div>
      <StepFooter
        onBack={onBack}
        onNext={next}
        nextDisabled={!exam.files.classList}
        nextLoading={completing}
        hint={exam.files.classList ? `${exam.studentResults.length} öğrenci yüklendi.` : 'Devam etmek için sınıf listesini yükleyin.'}
      />
      {confirmDialog}
    </>
  );
}
