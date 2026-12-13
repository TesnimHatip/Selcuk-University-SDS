import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, PenLine, Sparkles, X } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { TextAreaField } from '../../components/ui/FormControls';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { p4, p4Keys, useAiStatus } from '../../services/phase4Service';
import { EVALUATION_SECTIONS, type AiEvaluation, type EvaluationSection } from '../../types/phase4';
import { AiStatusNotice, fmtCell } from './common';

const LABELS: Record<EvaluationSection, string> = {
  genelDegerlendirme: 'Genel Değerlendirme',
  basariDuzeyi: 'Başarı Düzeyi',
  gucluYonler: 'Güçlü Yönler',
  gelistirilmesiGerekenler: 'Geliştirilmesi Gereken Alanlar',
  zorSorular: 'Zor Sorular',
  ogrenmeCiktisiBulgulari: 'Öğrenme Çıktısı Bulguları',
  iyilestirmeOnerileri: 'İyileştirme Önerileri',
};
const STATUS: Record<AiEvaluation['status'], string> = {
  BEKLIYOR: 'İnceleme bekliyor',
  ONAYLANDI: 'Kabul edildi',
  DUZENLENDI: 'Düzenlenerek kabul edildi',
  REDDEDILDI: 'Reddedildi',
  KENDI_DEGERLENDIRMESI: 'Öğretim elemanı değerlendirmesi',
};

/** Names of the figures a statement is checked against (same list as the backend). */
const METRICS: Record<string, string> = {
  ortalama: 'Sınıf ortalaması',
  medyan: 'Medyan',
  standartSapma: 'Standart sapma',
  enYuksek: 'En yüksek puan',
  enDusuk: 'En düşük puan',
  gecmeOrani: 'Geçme oranı (%)',
  katilimOrani: 'Katılım oranı (%)',
  sinavaGiren: 'Sınava giren öğrenci',
  soruDogruYuzdesi: 'Sorunun doğru yüzdesi',
  soruGuclugu: 'Madde güçlük indeksi',
  soruAyirtEdicilik: 'Madde ayırt edicilik',
  soruBosYuzdesi: 'Sorunun boş yüzdesi',
  soruEnCokSecilenYanlisSikYuzdesi: 'En çok seçilen yanlış şık (%)',
  ciktiBasarisi: 'Öğrenme çıktısı başarı yüzdesi',
};

/** "Değerlendirme Metni": own text or an evidence-checked draft + Kabul Et / Düzenle / Kendi Değerlendirmemi Yaz / Reddet. */
export function EvaluationPanel({ examId, writable }: { examId: string; writable: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const ai = useAiStatus();
  const q = useQuery({ queryKey: p4Keys.evaluations(examId), queryFn: () => p4.evaluations(examId) });
  const [mode, setMode] = useState<'view' | 'edit' | 'own'>('view');
  const [texts, setTexts] = useState<Partial<Record<EvaluationSection, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const list = q.data?.evaluations ?? [];
  const pending = list.find((e) => e.status === 'BEKLIYOR');
  const approved = list.find((e) => ['ONAYLANDI', 'DUZENLENDI', 'KENDI_DEGERLENDIRMESI'].includes(e.status));
  const refresh = () => qc.invalidateQueries({ queryKey: p4Keys.evaluations(examId) });

  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      setMode('view');
      refresh();
    } catch (e) {
      toast.error('İşlem yapılamadı.', getErrorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const startEdit = (ev: AiEvaluation) => {
    setTexts(Object.fromEntries(EVALUATION_SECTIONS.map((s) => [s, ev.items.filter((i) => i.section === s && i.text).map((i) => i.text).join('\n')])));
    setMode('edit');
  };

  const editor = (
    <div className="space-y-3">
      {EVALUATION_SECTIONS.map((s) => (
        <TextAreaField key={s} label={LABELS[s]} rows={3} value={texts[s] ?? ''} onChange={(e) => setTexts((t) => ({ ...t, [s]: e.target.value }))} />
      ))}
    </div>
  );

  return (
    <Card>
      <CardHeader
        title="Genel değerlendirme (yapay zekâ destekli)"
        description="Sınavın genel başarısı, zorlanılan sorular, öğrenme çıktıları ve iyileştirme önerileri. Yapay zekâ yalnızca hesaplanmış istatistiklerden taslak hazırlar; taslağı düzenler, onaylar veya kendi değerlendirmenizi yazarsınız. Onaylanan metin rapora eklenir."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant={ai.data?.available ? 'secondary' : 'primary'} icon={<PenLine className="size-4" />} disabled={!writable || !!busy} onClick={() => { setTexts({}); setMode('own'); }}>Kendi Değerlendirmemi Yaz</Button>
            <Button icon={<Sparkles className="size-4" />} loading={busy === 'gen'} disabled={!ai.data?.available || !writable || !!busy} title={ai.data && !ai.data.available ? ai.data.reason : undefined} onClick={() => act('gen', () => p4.generateEvaluation(examId), 'Değerlendirme taslağı hazır.')}>
              Yapay Zekâdan Taslak İste
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-4">
        <AiStatusNotice />
        {mode === 'own' && (
          <div className="rounded-lg border border-line p-4">
            {editor}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMode('view')}>Vazgeç</Button>
              <Button loading={busy === 'own'} onClick={() => act('own', () => p4.ownEvaluation(examId, texts), 'Değerlendirmeniz kaydedildi.')}>Kaydet</Button>
            </div>
          </div>
        )}
        {pending && mode !== 'own' && (
          <div className="rounded-lg border border-gold-300 p-4">
            <p className="text-sm text-muted">
              Yapay zekâ taslağı{pending.generatedAt && ` (${formatDateTime(pending.generatedAt)})`}. Öğrenci adı ve numarası gönderilmedi.
              {pending.evidence?.testFixture ? <Badge tone="danger" className="ml-2">Test ortamı yanıtı — gerçek model değil</Badge> : null}
            </p>
            {mode === 'edit' ? (
              <div className="mt-3">{editor}</div>
            ) : (
              <div className="mt-3 space-y-3">
                {EVALUATION_SECTIONS.map((s) => {
                  const items = pending.items.filter((i) => i.section === s);
                  return (
                    <div key={s}>
                      <p className="font-semibold text-ink">{LABELS[s]}</p>
                      {items.map((i, k) => (
                        <div key={k} className={`mt-1 rounded-md px-3 py-2 text-sm ${i.verified ? 'bg-success-soft/50' : 'bg-danger-soft'}`}>
                          <p>{i.text || <em>Metin yok</em>}</p>
                          <p className="mt-1 text-xs">
                            {i.verified ? <Badge tone="success">Doğrulandı</Badge> : <Badge tone="danger">Doğrulanamadı</Badge>}{' '}
                            {i.claims.map((c) => `${METRICS[c.metric] ?? c.metric}${c.question ? ` (soru ${c.question})` : ''}${c.outcome ? ` (${c.outcome})` : ''}: ${fmtCell(c.value)}`).join(', ')}
                          </p>
                          {i.problems.map((p) => <p key={p} className="text-xs text-danger">{p}</p>)}
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="danger" icon={<X className="size-4" />} loading={busy === 'red'} disabled={!writable || !!busy} onClick={() => act('red', () => p4.decideEvaluation(examId, pending._id, { action: 'RED' }), 'Değerlendirme reddedildi.')}>Reddet</Button>
              {mode === 'edit' ? (
                <Button variant="success" loading={busy === 'edit'} disabled={!writable || !!busy} onClick={() => act('edit', () => p4.decideEvaluation(examId, pending._id, { action: 'DUZENLE', texts }), 'Düzenlenmiş değerlendirme kaydedildi.')}>Düzenlemeyi Kaydet</Button>
              ) : (
                <Button variant="secondary" disabled={!writable || !!busy} onClick={() => startEdit(pending)}>Düzenle</Button>
              )}
              <Button variant="success" icon={<Check className="size-4" />} loading={busy === 'ok'} disabled={!writable || !!busy || mode === 'edit' || pending.items.some((i) => i.text && !i.verified)} title="Doğrulanamayan ifade varsa önce düzenleyin." onClick={() => act('ok', () => p4.decideEvaluation(examId, pending._id, { action: 'KABUL' }), 'Değerlendirme kabul edildi.')}>Kabul Et</Button>
            </div>
          </div>
        )}
        {approved && (
          <div className="rounded-lg border border-line p-4">
            <p className="text-sm text-muted">Onaylı değerlendirme · {STATUS[approved.status]} · {approved.decisions.at(-1) && `${approved.decisions.at(-1)!.byName}, ${formatDateTime(approved.decisions.at(-1)!.at)}`}</p>
            {EVALUATION_SECTIONS.filter((s) => approved.finalText[s]).map((s) => (
              <div key={s} className="mt-2"><p className="font-semibold text-ink">{LABELS[s]}</p><p className="text-sm whitespace-pre-wrap text-ink-700">{approved.finalText[s]}</p></div>
            ))}
          </div>
        )}
        {!pending && !approved && mode === 'view' && <p className="text-sm text-muted">Henüz değerlendirme yok.</p>}
        {list.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted">Geçmiş ({list.length})</summary>
            <ul className="mt-2 space-y-1">
              {list.map((e) => <li key={e._id}>{formatDateTime(e.createdAt)} · {STATUS[e.status]}{e.decisions.length ? ` · ${e.decisions.map((d) => d.byName).join(', ')}` : ''}</li>)}
            </ul>
          </details>
        )}
      </CardBody>
    </Card>
  );
}
