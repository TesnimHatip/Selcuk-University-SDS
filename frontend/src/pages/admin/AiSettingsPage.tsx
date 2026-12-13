import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { NumberField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { formatDateTime } from '../../lib/format';
import { p4, useAiStatus } from '../../services/phase4Service';
import { useAuth } from '../../context/AuthContext';
import { isTechnical } from '../../lib/roles';
import { useSettingsForm } from './useSettingsForm';

const TASK: Record<string, string> = { CEVAP_ANAHTARI: 'Cevap anahtarı', OC_ESLESTIRME: 'Çıktı eşleştirme', DEGERLENDIRME: 'Değerlendirme', PUAN_ONERISI: 'Puan önerisi' };
const STATUS: Record<string, string> = { BASARILI: 'Başarılı', HATA: 'Hata', REDDEDILDI_MODEL: 'Model yanıtlamadı' };

const SERVICE: Record<string, string> = { gemini: 'Google Gemini', anthropic: 'Anthropic' };

/** /yonetim/ayarlar — AI data policy (KVKK), analysis thresholds, AI request log; model names only for Bilgi İşlem. */
export function AiSettingsPage() {
  const technical = isTechnical(useAuth().user);
  const status = useAiStatus();
  const queryClient = useQueryClient();
  const save = async () => {
    await form.save();
    // The provider status depends on the permission that was just saved.
    await queryClient.invalidateQueries({ queryKey: ['ai'] });
  };
  const form = useSettingsForm((s) => ({ aiPolicy: s.aiPolicy, analysis: s.analysis }));
  const [page, setPage] = useState(1);
  const requests = useQuery({ queryKey: ['ai', 'requests', page], queryFn: () => p4.aiRequests(page) });
  const d = form.draft;

  return (
    <>
      <PageHeader title="Yapay Zekâ ve Analiz" description="Yapay zekâ isteğe bağlıdır; kapalıyken bütün işler elle yapılabilir." />
      {form.query.isLoading && <LoadingState />}
      {!!form.query.error && <ErrorState error={form.query.error} />}
      <Card>
        <CardHeader title="Durum" description={technical ? 'Erişim anahtarı yalnızca sunucuda tutulur ve hiçbir ekranda gösterilmez.' : undefined} />
        <CardBody className="text-sm">
          {status.data ? (
            <div className="flex flex-wrap items-center gap-2">
              {status.data.available ? <Badge tone="success">Kullanılabilir</Badge> : <Badge tone="gold">Kullanılamıyor</Badge>}
              {status.data.testFixture && <Badge tone="danger">Test ortamı (sahte sunucu)</Badge>}
              <span>Hizmet: {SERVICE[status.data.provider ?? ''] ?? 'Tanımlı değil'}{technical && status.data.model ? ` (${status.data.model})` : ''}</span>
              {status.data.reason && <span className="w-full text-muted">{status.data.reason}</span>}
            </div>
          ) : <LoadingState />}
        </CardBody>
      </Card>
      {d && (
        <>
          <Card className="mt-6">
            <CardHeader title="Veri izinleri" description="İkisi de başlangıçta kapalıdır. Öğrenci adı, numarası ve e-postası gönderilmez; serbest metindeki dolaylı bilgiler için öğretim elemanı belgeyi kontrol etmelidir." />
            <CardBody className="space-y-3 text-sm">
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1" checked={d.aiPolicy.allowExternalProcessing} onChange={(e) => form.setDraft((x) => (x ? { ...x, aiPolicy: { ...x.aiPolicy, allowExternalProcessing: e.target.checked } } : x))} />
                <span><strong>Harici yapay zekâ hizmetine veri gönderilmesine izin ver</strong><br /><span className="text-muted">Soru belgesi metni, öğrenme çıktıları ve toplu (kimliksiz) sınav istatistikleri gönderilebilir.</span></span>
              </label>
              <label className="flex items-start gap-3">
                <input type="checkbox" className="mt-1" checked={d.aiPolicy.allowStudentAnswerProcessing} disabled={!d.aiPolicy.allowExternalProcessing} onChange={(e) => form.setDraft((x) => (x ? { ...x, aiPolicy: { ...x.aiPolicy, allowStudentAnswerProcessing: e.target.checked } } : x))} />
                <span><strong>Açık uçlu öğrenci cevaplarının puan önerisi için gönderilmesine izin ver</strong><br /><span className="text-muted">Cevaplar kimlik bilgisi olmadan, “Cevap 1, 2…” biçiminde gönderilir. Kurumun hukuki dayanağı ve aydınlatma yükümlülüğü sağlandıktan sonra açılmalıdır.</span></span>
              </label>
            </CardBody>
          </Card>
          <Card className="mt-6">
            <CardHeader title="Analiz eşikleri" description="Sınav bazında öğrenme çıktısı eşiği ayrıca belirlenebilir." />
            <CardBody className="grid gap-4 sm:grid-cols-3">
              <NumberField label="Öğrenme çıktısı başarı eşiği (%)" rules={{ label: 'Eşik', required: true, min: 0, max: 100 }} value={d.analysis.outcomeThreshold} error={form.errors['analysis.outcomeThreshold']} onValueChange={(v) => form.setDraft((x) => (x ? { ...x, analysis: { ...x.analysis, outcomeThreshold: v ?? Number.NaN } } : x))} />
              <NumberField label="Çıktı için en az öğrenci" hint="Altında “Yetersiz Veri”" rules={{ label: 'Öğrenci sayısı', required: true, integer: true, min: 1, max: 1000 }} value={d.analysis.minStudentsForOutcome} error={form.errors['analysis.minStudentsForOutcome']} onValueChange={(v) => form.setDraft((x) => (x ? { ...x, analysis: { ...x.analysis, minStudentsForOutcome: v ?? Number.NaN } } : x))} />
              <NumberField label="Ayırt edicilik için en az öğrenci" hint="Altında “Yetersiz Veri”" rules={{ label: 'Öğrenci sayısı', required: true, integer: true, min: 4, max: 1000 }} value={d.analysis.minStudentsForDiscrimination} error={form.errors['analysis.minStudentsForDiscrimination']} onValueChange={(v) => form.setDraft((x) => (x ? { ...x, analysis: { ...x.analysis, minStudentsForDiscrimination: v ?? Number.NaN } } : x))} />
            </CardBody>
          </Card>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={form.reset} disabled={!form.dirty || form.saving}>Değişiklikleri Geri Al</Button>
            <Button icon={<Save className="size-4" />} onClick={save} loading={form.saving} disabled={!form.dirty}>Kaydet</Button>
          </div>
        </>
      )}
      <Card className="mt-6">
        <CardHeader title="Yapay zekâ istek kayıtları" description="Kimin, ne zaman, hangi iş için kullandığı. İçerik saklanmaz." />
        <div className="overflow-x-auto">
          <Table>
            <THead><TR><TH>Zaman</TH><TH>Görev</TH>{technical && <TH>Model</TH>}<TH>Durum</TH><TH>Kullanıcı</TH><TH>Özet</TH></TR></THead>
            <TBody>
              {(requests.data?.items ?? []).map((r) => {
                const x = r as { _id: string; startedAt: string; task: string; requestedModel: string; servedModel?: string; status: string; testFixture: boolean; error?: string; inputSummary: string; actor?: { name: string; surname: string } };
                return (
                  <TR key={x._id}>
                    <TD className="whitespace-nowrap">{formatDateTime(x.startedAt)}</TD>
                    <TD>{TASK[x.task] ?? x.task}</TD>
                    {technical && <TD className="text-xs">{x.servedModel ?? x.requestedModel}{x.testFixture && <Badge tone="danger" className="ml-1">Test</Badge>}</TD>}
                    <TD>{STATUS[x.status] ?? x.status}{x.error && <span className="block text-xs text-danger">{x.error}</span>}</TD>
                    <TD>{x.actor ? `${x.actor.name} ${x.actor.surname}` : '—'}</TD>
                    <TD className="max-w-96 text-xs text-muted">{x.inputSummary}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </div>
        {requests.data && requests.data.total > 50 && (
          <CardBody className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Önceki</Button>
            <Button size="sm" variant="secondary" disabled={page * 50 >= requests.data.total} onClick={() => setPage((p) => p + 1)}>Sonraki</Button>
          </CardBody>
        )}
      </Card>
    </>
  );
}
