import { Save } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { NumberField } from '../../components/ui/FormControls';
import type { SystemSettings } from '../../types';
import { useSettingsForm } from './useSettingsForm';

type Key = keyof SystemSettings['analysis'];

/**
 * Thresholds of the result analysis (learning-outcome success, item discrimination). They apply to the
 * whole installation; the backend lets the Dekanlık change them only while there is a single faculty.
 */
export function AnalysisThresholdsCard({ className }: { className?: string }) {
  const form = useSettingsForm((s) => ({ analysis: s.analysis }));
  const d = form.draft;
  if (!d) return null;
  const set = (key: Key) => (v?: number | null) => form.setDraft((x) => (x ? { ...x, analysis: { ...x.analysis, [key]: v ?? Number.NaN } } : x));
  return (
    <Card className={className}>
      <CardHeader title="Analiz eşikleri" description="Öğrenme çıktısı başarısında ve soru analizinde kullanılır. Bir sınav için öğrenme çıktısı eşiği ayrıca belirlenebilir." />
      <CardBody className="grid gap-4 sm:grid-cols-3">
        <NumberField label="Öğrenme çıktısı başarı eşiği (%)" rules={{ label: 'Eşik', required: true, min: 0, max: 100 }} value={d.analysis.outcomeThreshold} error={form.errors['analysis.outcomeThreshold']} onValueChange={set('outcomeThreshold')} />
        <NumberField label="Çıktı için en az öğrenci" hint="Altında “Yetersiz Veri”" rules={{ label: 'Öğrenci sayısı', required: true, integer: true, min: 1, max: 1000 }} value={d.analysis.minStudentsForOutcome} error={form.errors['analysis.minStudentsForOutcome']} onValueChange={set('minStudentsForOutcome')} />
        <NumberField label="Ayırt edicilik için en az öğrenci" hint="Altında “Yetersiz Veri”" rules={{ label: 'Öğrenci sayısı', required: true, integer: true, min: 4, max: 1000 }} value={d.analysis.minStudentsForDiscrimination} error={form.errors['analysis.minStudentsForDiscrimination']} onValueChange={set('minStudentsForDiscrimination')} />
      </CardBody>
      <CardBody className="flex justify-end gap-2 border-t border-line">
        <Button variant="secondary" onClick={form.reset} disabled={!form.dirty || form.saving}>Değişiklikleri Geri Al</Button>
        <Button icon={<Save className="size-4" />} onClick={form.save} loading={form.saving} disabled={!form.dirty}>Eşikleri Kaydet</Button>
      </CardBody>
    </Card>
  );
}
