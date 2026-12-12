import { FileKey2, ScanLine, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { ButtonLink } from '../../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../../components/ui/Card';
import { SelectField } from '../../../components/ui/FormControls';
import { TBody, TD, TH, THead, TR, Table } from '../../../components/ui/Table';
import { useToast } from '../../../context/ToastContext';
import { getErrorMessage } from '../../../lib/api';
import { cn } from '../../../lib/cn';
import { examService, useExamCache, useOpticalTemplateOptions } from '../../../services/examService';
import { QuestionFileCard } from '../components/QuestionFileCard';
import { FileUploadCard } from '../components/FileUploadCard';
import { StepFooter } from '../components/StepFooter';
import { useExamUpload } from '../components/useExamUpload';
import type { StepProps } from './types';

/** 1. Sınav Oluşturma (multiple choice / mixed): optical reader .txt, class list .xlsx and the question file. */
export function UploadStep({ exam, onBack, onNext }: StepProps) {
  const toast = useToast();
  const cache = useExamCache(exam._id);
  const { upload, confirmDialog } = useExamUpload(exam);
  const templates = useOpticalTemplateOptions();
  const [templateId, setTemplateId] = useState<string>(exam.opticalTemplate?.template ?? '');
  useEffect(() => {
    if (!templateId && templates.data?.length) setTemplateId((templates.data.find((t) => t.isDefault) ?? templates.data[0])._id);
  }, [templates.data, templateId]);
  const selectedTemplate = templates.data?.find((t) => t._id === templateId);
  const [completing, setCompleting] = useState(false);
  const ready = !!exam.files.optical && !!exam.files.classList;

  const next = async () => {
    setCompleting(true);
    try {
      cache.setExam(await examService.completeStep(exam._id, 'upload'));
      cache.invalidateMatching();
      onNext();
    } catch (e) {
      toast.error('Devam edilemedi.', getErrorMessage(e));
    } finally {
      setCompleting(false);
    }
  };

  return (
    <>
      {/* Optical source: the TXT file, or form images read on the "AI ile Optik Tara" page; both feed the same matching/grading. */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-line bg-white p-1">
          <span className={cn('flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium', exam.opticalSource !== 'AI_SCAN' ? 'bg-ink text-white' : 'text-ink-700')}>
            <ScanLine className="size-4" /> Optik Okuyucu Dosyası (.txt)
          </span>
          <span className={cn('flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium', exam.opticalSource === 'AI_SCAN' ? 'bg-ink text-white' : 'text-ink-700')}>
            <Sparkles className="size-4" /> Form görüntüleri {exam.opticalSource === 'AI_SCAN' && <Badge tone="gold">Kullanılıyor</Badge>}
          </span>
        </div>
        <ButtonLink to={`/sinavlar/${exam._id}/optik-tara`} variant="secondary" size="sm" icon={<Sparkles className="size-4" />}>
          AI ile Optik Tara
        </ButtonLink>
      </div>

      <Card className="mb-5">
        <CardBody className="flex flex-wrap items-end gap-4">
          <SelectField label="Optik form şablonu" value={templateId} onChange={(e) => setTemplateId(e.target.value)} containerClassName="w-80" hint="Dosya bu şablonun güncel sürümüyle okunur; sınav kullanılan sürümü saklar.">
            {templates.data?.length === 0 && <option value="">Sistem ayarları (şablon yok)</option>}
            {templates.data?.map((t) => <option key={t._id} value={t._id}>{t.name} (v{t.currentVersion}){t.isDefault ? ' — varsayılan' : ''}</option>)}
          </SelectField>
          {exam.opticalTemplate && (
            <p className="text-sm text-muted">
              Yüklü dosya <strong className="text-ink">{exam.opticalTemplate.name}</strong> (sürüm {exam.opticalTemplate.version}) ile okundu.
            </p>
          )}
          {selectedTemplate && exam.opticalTemplate && selectedTemplate._id !== exam.opticalTemplate.template && (
            <p className="text-xs text-gold-700">Farklı şablon seçtiniz; dosyayı yeniden yüklediğinizde bu şablon kullanılır.</p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <FileUploadCard
          title="Optik Okuyucu Dosyası"
          description="Optik okuyucu dosyası; sütunlar seçilen şablondan okunur."
          accept=".txt"
          maxSizeMb={2}
          file={exam.files.optical}
          recordLabel="optik kayıt"
          onUpload={async (file, onProgress) => {
            await upload('optical', 'Optik okuyucu dosyası', file, onProgress, templateId || undefined);
          }}
        />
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
      </div>

      <div className="mt-5">
        <QuestionFileCard exam={exam} />
      </div>

      {exam.answerKeyCandidates.length > 0 && (
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink">
          <FileKey2 className="mt-0.5 size-4 shrink-0 text-gold-700" />
          <span>
            Optik dosyada {exam.answerKeyCandidates.length} cevap anahtarı adayı satır bulundu (satır {exam.answerKeyCandidates.map((c) => c.lineNumber).join(', ')}). Bu satırlar
            öğrenci sayılmadı; "Cevap Anahtarı" aşamasında inceleyip onaylayabilirsiniz.
          </span>
        </div>
      )}

      {exam.opticalRecords.length > 0 && (
        <Card className="mt-6">
          <CardHeader
            title="Optik Kayıt Önizlemesi"
            description={`İlk 8 kayıt gösteriliyor. Toplam ${exam.opticalRecords.length} kayıt, tespit edilen soru sayısı: ${exam.detectedQuestionCount ?? '—'}.`}
          />
          <Table>
            <THead>
              <tr>
                <TH>Satır</TH>
                <TH>Öğrenci No</TH>
                <TH>Ad Soyad</TH>
                <TH>Kitapçık</TH>
                <TH>Cevaplar</TH>
              </tr>
            </THead>
            <TBody>
              {exam.opticalRecords.slice(0, 8).map((r) => (
                <TR key={r._id}>
                  <TD className="tabular-nums text-muted">{r.lineNumber}</TD>
                  <TD className="font-medium text-ink tabular-nums">{r.studentNumber}</TD>
                  <TD>{r.studentName || '—'}</TD>
                  <TD>{r.bookletType || <span className="text-danger">Boş</span>}</TD>
                  <TD className="font-mono text-xs tracking-wider">{r.answers.map((a) => a || '·').join('')}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <StepFooter
        onBack={onBack}
        onNext={next}
        nextDisabled={!ready}
        nextLoading={completing}
        hint={
          ready
            ? 'İleri dediğinizde öğrenciler numaralarına göre otomatik eşleştirilir.'
            : 'Devam etmek için optik okuyucu dosyasını ve sınıf listesini yükleyin.'
        }
      />
      {confirmDialog}
    </>
  );
}
