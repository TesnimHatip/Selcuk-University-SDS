import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, Save } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { Table, TBody, TD, TH, THead, TR } from '../../components/ui/Table';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { AiVerification } from '../../types/phase4';
import { p4, useAiStatus } from '../../services/phase4Service';
import { AnalysisThresholdsCard } from './AnalysisThresholdsCard';
import { useSettingsForm } from './useSettingsForm';

const TASK: Record<string, string> = { CEVAP_ANAHTARI: 'Cevap anahtarı', OC_ESLESTIRME: 'Çıktı eşleştirme', DEGERLENDIRME: 'Değerlendirme', PUAN_ONERISI: 'Puan önerisi' };
const STATUS: Record<string, string> = { BASARILI: 'Başarılı', HATA: 'Hata', REDDEDILDI_MODEL: 'Model yanıtlamadı' };

const SERVICE: Record<string, string> = { gemini: 'Google Gemini', anthropic: 'Anthropic' };

/**
 * /yonetim/ayarlar, Bilgi İşlem only: AI service status, the data permissions (KVKK) and the AI request log,
 * plus the installation-wide analysis thresholds. The backend allows the AI permissions to Bilgi İşlem only.
 */
export function SystemSettingsPage() {
  const status = useAiStatus();
  const queryClient = useQueryClient();
  const save = async () => {
    await form.save();
    // The provider status depends on the permission that was just saved.
    await queryClient.invalidateQueries({ queryKey: ['ai'] });
  };
  const form = useSettingsForm((s) => ({ aiPolicy: s.aiPolicy }));
  const [page, setPage] = useState(1);
  const [check, setCheck] = useState<{ busy: boolean; result?: AiVerification; error?: string }>({ busy: false });
  const verify = async () => {
    setCheck({ busy: true });
    try {
      setCheck({ busy: false, result: await p4.aiVerify() });
    } catch (err) {
      setCheck({ busy: false, error: getErrorMessage(err) });
    }
  };
  const requests = useQuery({ queryKey: ['ai', 'requests', page], queryFn: () => p4.aiRequests(page) });
  const d = form.draft;

  return (
    <>
      <PageHeader title="Sistem Ayarları" description="Yapay zekâ hizmeti, veri izinleri ve analiz eşikleri. Yapay zekâ isteğe bağlıdır; kapalıyken bütün işler elle yapılır." />
      {form.query.isLoading && <LoadingState />}
      {!!form.query.error && <ErrorState error={form.query.error} />}
      <Card>
        <CardHeader title="Yapay zekâ hizmeti" description="Erişim anahtarı yalnızca sunucuda tutulur ve hiçbir ekranda gösterilmez." />
        <CardBody className="text-sm">
          {status.data ? (
            <div className="flex flex-wrap items-center gap-2">
              {status.data.available ? <Badge tone="success">Kullanılabilir</Badge> : <Badge tone="gold">Kullanılamıyor</Badge>}
              {status.data.testFixture && <Badge tone="danger">Test ortamı (sahte sunucu)</Badge>}
              <span>Hizmet: {SERVICE[status.data.provider ?? ''] ?? 'Tanımlı değil'}{status.data.model ? ` (${status.data.model})` : ''}</span>
              <span className="text-muted">· API anahtarı: {status.data.apiKeyConfigured ? 'sunucuda tanımlı (gösterilmez)' : 'tanımlı değil'}</span>
              <span className="text-muted">· Veri izni: {status.data.externalProcessingAllowed ? 'açık' : 'kapalı'}; öğrenci cevapları: {status.data.studentAnswerProcessingAllowed ? 'açık' : 'kapalı'}</span>
              {status.data.reason && <span className="w-full text-muted">{status.data.reason}</span>}
              <div className="mt-2 flex w-full flex-wrap items-center gap-3">
                <Button size="sm" variant="secondary" icon={<PlugZap className="size-4" />} loading={check.busy} disabled={!status.data.provider || !status.data.apiKeyConfigured} onClick={verify}>Bağlantıyı Doğrula</Button>
                <span className="text-xs text-muted">Anahtarın ve modelin geçerliliğini sağlayıcıya sorar; sınav, öğrenci veya belge verisi gönderilmez.</span>
              </div>
              {check.result && (
                <p className="w-full rounded-lg border border-success/30 bg-success-soft px-3 py-2 text-success" role="status">
                  Yapılandırma geçerli: {check.result.displayName ?? check.result.model} ({check.result.model}){check.result.inputTokenLimit ? `, giriş sınırı ${check.result.inputTokenLimit.toLocaleString('tr-TR')} token` : ''}{check.result.outputTokenLimit ? `, çıkış sınırı ${check.result.outputTokenLimit.toLocaleString('tr-TR')} token` : ''}. Veri gönderilmedi · {formatDateTime(check.result.checkedAt)}{check.result.testFixture ? ' · TEST SUNUCUSU' : ''}{!check.result.usable && check.result.reason ? ` · Not: ${check.result.reason}` : ''}
                </p>
              )}
              {check.error && <p className="w-full rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-danger" role="alert">Doğrulanamadı: {check.error}</p>}
            </div>
          ) : <LoadingState />}
        </CardBody>
      </Card>
      {d && (
        <>
          <Card className="mt-6">
            <CardHeader title="Yapay zekâ veri izinleri" description="İkisi de başlangıçta kapalıdır. Kapalıyken öğretim elemanları yapay zekâ önerisi isteyemez. Öğrenci adı, numarası ve e-postası gönderilmez; serbest metindeki dolaylı bilgiler için öğretim elemanı belgeyi kontrol etmelidir." />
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
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" onClick={form.reset} disabled={!form.dirty || form.saving}>Değişiklikleri Geri Al</Button>
            <Button icon={<Save className="size-4" />} onClick={save} loading={form.saving} disabled={!form.dirty}>İzinleri Kaydet</Button>
          </div>
        </>
      )}
      <AnalysisThresholdsCard className="mt-6" />
      <Card className="mt-6">
        <CardHeader title="Yapay zekâ istek kayıtları" description="Kimin, ne zaman, hangi iş için kullandığı. İçerik saklanmaz." />
        <div className="overflow-x-auto">
          <Table>
            <THead><TR><TH>Zaman</TH><TH>Görev</TH><TH>Model</TH><TH>Durum</TH><TH>Kullanıcı</TH><TH>Özet</TH></TR></THead>
            <TBody>
              {(requests.data?.items ?? []).map((r) => {
                const x = r as { _id: string; startedAt: string; task: string; requestedModel: string; servedModel?: string; status: string; testFixture: boolean; error?: string; inputSummary: string; actor?: { name: string; surname: string } };
                return (
                  <TR key={x._id}>
                    <TD className="whitespace-nowrap">{formatDateTime(x.startedAt)}</TD>
                    <TD>{TASK[x.task] ?? x.task}</TD>
                    <TD className="text-xs">{x.servedModel ?? x.requestedModel}{x.testFixture && <Badge tone="danger" className="ml-1">Test</Badge>}</TD>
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
