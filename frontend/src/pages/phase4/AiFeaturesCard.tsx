import { ChevronDown, ChevronUp, FileCheck2, FileText, Lightbulb, Link2, PenLine, ShieldCheck, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { analysisPath } from '../../lib/exams';
import { useAiStatus } from '../../services/phase4Service';
import type { Exam } from '../../types';

const KEY = 'sds.ai-features.open';

interface Feature {
  id: string;
  icon: JSX.Element;
  title: string;
  text: string;
  where: string;
  to: string;
  /** Why the action cannot be used yet for this exam (data missing), independent of the AI service. */
  waitFor?: string;
  /** Needs the separate permission for anonymised student answers. */
  studentData?: boolean;
}

/**
 * Where AI helps in this exam: every action with its step, its state (usable or why not) and a link.
 * Shown even when AI is off, so the instructor sees what exists and who can enable it.
 */
export function AiFeaturesCard({ exam }: { exam: Exam }) {
  const ai = useAiStatus();
  const [open, setOpen] = useState(() => localStorage.getItem(KEY) !== '0');
  const toggle = () => {
    localStorage.setItem(KEY, open ? '0' : '1');
    setOpen(!open);
  };
  const s = ai.data;
  const hasMc = exam.evaluationType !== 'OPEN_ENDED';
  const hasOpen = exam.evaluationType !== 'MULTIPLE_CHOICE';
  const graded = exam.studentResults.length > 0;
  const features: Feature[] = [
    ...(hasMc
      ? [{
          id: 'anahtar',
          icon: <FileCheck2 className="size-4" />,
          title: 'Cevap anahtarını kitapçıktan denetleme',
          text: 'PDF/DOCX soru kitapçığındaki işaretli cevaplar okunur; yapay zekâ ikinci bir okuma yapar ve farkları gösterir. Anahtarı siz onaylarsınız.',
          where: 'Cevap Anahtarı adımı → “Yapay Zekâ ile Kontrol Et”',
          to: `/sinavlar/${exam._id}/cevap-anahtari-kontrolu`,
          waitFor: exam.files.question ? undefined : 'Önce Cevap Anahtarı adımında soru kitapçığını (PDF/DOCX) yükleyin.',
        }]
      : []),
    {
      id: 'cikti',
      icon: <Link2 className="size-4" />,
      title: 'Öğrenme çıktısı eşleştirme önerisi',
      text: 'Soru metinleri ile dersin öğrenme çıktılarından soru–çıktı eşleştirmesi ve puan payı önerilir; her öneriyi kabul eder, değiştirir veya reddedersiniz.',
      where: 'Öğrenme Çıktıları adımı → “Puan Payları ve Yapay Zekâ Önerisi” → “Yapay Zekâdan Öneri Al”',
      to: `/sinavlar/${exam._id}/ogrenme-ciktisi-eslestir`,
    },
    ...(hasOpen
      ? [{
          id: 'acik',
          icon: <PenLine className="size-4" />,
          title: 'Açık uçlu cevaplara puan önerisi',
          text: 'Puanlama anahtarına göre her cevap için puan ve gerekçe önerilir; cevaplar kimliksiz gönderilir. Puanı siz girersiniz.',
          where: 'Açık Uçlu Puanlama → “Yapay Zekâdan Puan Önerisi Al”',
          to: `/sinavlar/${exam._id}/acik-uclu-puanlama`,
          studentData: true,
        }]
      : []),
    {
      id: 'degerlendirme',
      icon: <FileText className="size-4" />,
      title: 'Sınavın genel değerlendirmesi',
      text: 'Hesaplanmış istatistiklerden (başarı, zorluk, ayırt edicilik, öğrenme çıktısı) bir taslak yazılır; her cümle sayılarla doğrulanır. Düzenleyip onaylarsınız veya kendiniz yazarsınız.',
      where: 'Sonuçlar → “Değerlendirme Metni” → “Yapay Zekâdan Taslak İste”',
      to: `${analysisPath(exam._id)}?sekme=degerlendirme`,
      waitFor: graded ? undefined : 'Sınavın puanlaması tamamlandıktan sonra kullanılır.',
    },
    {
      id: 'oneri',
      icon: <Lightbulb className="size-4" />,
      title: 'İstatistiğe dayalı iyileştirme önerileri',
      text: 'Genel değerlendirmenin “İyileştirme önerileri” bölümü: zor sorular ve eşiğin altında kalan öğrenme çıktıları için gerçek sınav sayılarına dayanan öneriler.',
      where: 'Sonuçlar → “Değerlendirme Metni” (taslağın bir bölümü)',
      to: `${analysisPath(exam._id)}?sekme=degerlendirme`,
      waitFor: graded ? undefined : 'Sınavın puanlaması tamamlandıktan sonra kullanılır.',
    },
  ];

  const state = (f: Feature) => {
    if (!s) return { tone: 'neutral' as const, label: 'Kontrol ediliyor', note: '' };
    if (!s.available) return { tone: 'gold' as const, label: 'Kapalı', note: '' };
    if (f.studentData && !s.studentAnswerProcessingAllowed) return { tone: 'gold' as const, label: 'İzin gerekli', note: 'Öğrenci cevaplarının gönderimine Bilgi İşlem izin vermemiş (Sistem Ayarları). Puanlar elle girilir.' };
    if (f.waitFor) return { tone: 'neutral' as const, label: 'Sırası gelmedi', note: f.waitFor };
    return { tone: 'success' as const, label: 'Kullanılabilir', note: '' };
  };

  return (
    <Card className="mb-6" data-testid="ai-features">
      <button type="button" onClick={toggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-3 px-5 py-4 text-left">
        <span className="flex size-9 items-center justify-center rounded-full bg-gold-100 text-gold-800"><Sparkles className="size-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">Yapay Zekâ Desteği{s?.provider === 'gemini' ? ' (Google Gemini)' : ''}</span>
          <span className="block text-sm text-muted">Bu sınavda yapay zekânın yardım ettiği {features.length} iş ve nerede oldukları</span>
        </span>
        {s && (s.available ? <Badge tone={s.testFixture ? 'danger' : 'success'}>{s.testFixture ? 'Test sunucusu' : 'Açık'}</Badge> : <Badge tone="gold">Kapalı</Badge>)}
        {open ? <ChevronUp className="size-4 text-muted" /> : <ChevronDown className="size-4 text-muted" />}
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-5 py-4">
          {s && !s.available && (
            <p className="rounded-lg border border-gold-300 bg-gold-50 px-4 py-3 text-sm text-ink-700" role="status">
              <strong className="text-ink">Yapay zekâ şu anda kapalı.</strong> {s.reason} Açabilecek yetkili: <strong>Bilgi İşlem Yöneticisi</strong> (Sistem Ayarları → yapay zekâ veri izni). Düğmeler ilgili adımlarda pasif görünür; bütün işlemleri elle yapabilirsiniz.
            </p>
          )}
          <ul className="grid gap-3 lg:grid-cols-2">
            {features.map((f) => {
              const st = state(f);
              return (
                <li key={f.id} className="flex flex-col gap-2 rounded-lg border border-line p-3" data-ai-feature={f.id}>
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 text-gold-700">{f.icon}</span>
                    <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{f.title}</span>
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="text-sm text-ink-700">{f.text}</p>
                  <p className="text-xs text-muted">Yeri: {f.where}</p>
                  {st.note && <p className="text-xs text-gold-800">{st.note}</p>}
                  <ButtonLink size="sm" variant="secondary" className="self-start" icon={<Sparkles className="size-4" />} to={f.to}>Aç</ButtonLink>
                </li>
              );
            })}
          </ul>
          <p className="flex items-start gap-2 text-xs text-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" />
            Yapay zekâ önerileri siz onaylamadan hiçbir kayda geçmez; notları değiştiremez. Öğrenci adı ve numarası gönderilmez. Optik form okuma görüntü işlemedir, yapay zekâ kullanmaz.
          </p>
        </div>
      )}
    </Card>
  );
}
