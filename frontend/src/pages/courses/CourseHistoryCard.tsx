import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../components/ui/Badge';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { UndoButton } from '../../components/UndoButton';
import { api, unwrap } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { AuditLogEntry } from '../../types';

type HistoryEntry = AuditLogEntry & { undoable: boolean; undoneAt?: string; undoneByName?: string };

/** "İşlem Geçmişi" of a course with "Geri Al" for supported actions (E2). */
export function CourseHistoryCard({ courseId, writable }: { courseId: string; writable: boolean }) {
  const { data } = useQuery({
    queryKey: ['courses', 'history', courseId],
    queryFn: () => unwrap<{ history: HistoryEntry[] }>(api.get(`/courses/${courseId}/history`)).then((d) => d.history),
  });
  return (
    <Card>
      <CardHeader title="İşlem Geçmişi" description="Not, bonus, cevap anahtarı ve ekip değişiklikleri. Desteklenen işlemler geri alınabilir." />
      <CardBody className="max-h-96 space-y-3 overflow-y-auto">
        {data?.length === 0 && <p className="text-sm text-muted">Henüz işlem yok.</p>}
        {data?.slice(0, 40).map((h) => (
          <div key={h._id} className="border-b border-line pb-2 text-sm last:border-b-0">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-ink">{h.summary}</p>
                <p className="text-xs text-muted">
                  {formatDateTime(h.createdAt)} · {h.actorName}
                  {h.reason ? ` · Gerekçe: ${h.reason}` : ''}
                </p>
                {h.undoneAt && <Badge className="mt-1">Geri alındı · {h.undoneByName} · {formatDateTime(h.undoneAt)}</Badge>}
              </div>
              {h.undoable && writable && <UndoButton auditId={h._id} summary={h.summary} />}
            </div>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}
