import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card, CardBody } from '../../../components/ui/Card';
import { Dialog } from '../../../components/ui/Dialog';
import { api, unwrap } from '../../../lib/api';
import { formatDateTime } from '../../../lib/format';

interface KeyVersion {
  _id: string;
  version: number;
  questionCount: number;
  bookletCount: number;
  maxScore: number | null;
  booklets: { code: string; answerKey: { question: number; accepted: string[]; points: number }[] }[];
  cancelledQuestions: number[];
  cancelPolicy: string;
  canonicalMap: { booklet: string; positions: number[] }[];
  source: string;
  sourceDetail?: string;
  reason?: string;
  createdByName: string;
  createdAt: string;
}

const SOURCE: Record<string, string> = {
  MANUEL: 'Elle giriş',
  OPTIK_ADAY: 'Optik aday satırından onaylandı',
  AI_ONAYLI: 'AI çıkarımı, öğretim elemanı onaylı',
  GERI_ALMA: 'Geri alma',
  KITAPCIK_ESLEME: 'Kitapçık eşlemesi değişti',
};

/** Field-level difference between two key versions. */
function diff(older: KeyVersion, newer: KeyVersion): string[] {
  const out: string[] = [];
  if (older.maxScore !== newer.maxScore) out.push(`Maksimum puan: ${older.maxScore} → ${newer.maxScore}`);
  if (older.questionCount !== newer.questionCount) out.push(`Soru sayısı: ${older.questionCount} → ${newer.questionCount}`);
  if (older.bookletCount !== newer.bookletCount) out.push(`Kitapçık sayısı: ${older.bookletCount} → ${newer.bookletCount}`);
  for (const b of newer.booklets) {
    const ob = older.booklets.find((x) => x.code === b.code);
    for (const item of b.answerKey) {
      const oi = ob?.answerKey.find((x) => x.question === item.question);
      const a = oi?.accepted.join('/') || '—';
      const c = item.accepted.join('/') || '—';
      if (a !== c) out.push(`Kitapçık ${b.code}, soru ${item.question}: ${a} → ${c}`);
      if (oi && oi.points !== item.points) out.push(`Kitapçık ${b.code}, soru ${item.question} puanı: ${oi.points} → ${item.points}`);
    }
  }
  if (older.cancelledQuestions.join() !== newer.cancelledQuestions.join()) out.push(`İptal edilen sorular: ${older.cancelledQuestions.join(', ') || 'yok'} → ${newer.cancelledQuestions.join(', ') || 'yok'}`);
  if (older.cancelPolicy !== newer.cancelPolicy) out.push(`İptal soru kuralı değişti`);
  if (JSON.stringify(older.canonicalMap) !== JSON.stringify(newer.canonicalMap)) out.push('Kitapçık soru eşlemesi değişti');
  return out;
}

/** E3 — "Cevap Anahtarı Geçmişi": every definitive version with actor, time, reason and changes. */
export function AnswerKeyHistory({ examId }: { examId: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ['exams', examId, 'answer-key-versions'],
    queryFn: () => unwrap<{ versions: KeyVersion[] }>(api.get(`/exams/${examId}/answer-key-versions`)).then((d) => d.versions),
    enabled: open,
  });
  return (
    <>
      <Button size="sm" variant="secondary" icon={<History className="size-4" />} onClick={() => setOpen(true)}>
        Cevap Anahtarı Geçmişi
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} size="lg" title="Cevap Anahtarı Geçmişi" description="Her kesin kayıt değiştirilemez bir sürüm olarak saklanır.">
        <div className="space-y-3">
          {data?.length === 0 && <p className="text-sm text-muted">Henüz onaylanmış bir cevap anahtarı yok.</p>}
          {data?.map((v, i) => {
            const changes = data[i + 1] ? diff(data[i + 1], v) : [];
            return (
              <Card key={v._id}>
                <CardBody className="space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={i === 0 ? 'gold' : 'neutral'}>Sürüm {v.version}</Badge>
                    <span className="text-xs text-muted">{formatDateTime(v.createdAt)} · {v.createdByName} · {SOURCE[v.source] ?? v.source}</span>
                  </div>
                  {v.reason && <p className="text-ink-700">Gerekçe: {v.reason}</p>}
                  {v.sourceDetail && <p className="text-xs text-muted">{v.sourceDetail}</p>}
                  {data[i + 1] ? (
                    changes.length ? (
                      <ul className="list-inside list-disc text-xs text-ink-700">{changes.slice(0, 30).map((c) => <li key={c}>{c}</li>)}{changes.length > 30 && <li>… ve {changes.length - 30} değişiklik daha</li>}</ul>
                    ) : (
                      <p className="text-xs text-muted">Önceki sürüme göre içerik farkı yok.</p>
                    )
                  ) : (
                    <p className="text-xs text-muted">İlk sürüm: {v.bookletCount} kitapçık, {v.questionCount} soru, maksimum {v.maxScore}.</p>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      </Dialog>
    </>
  );
}
