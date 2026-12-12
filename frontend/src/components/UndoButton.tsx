import { useQueryClient } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage, unwrap } from '../lib/api';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { TextAreaField } from './ui/FormControls';

/** "Geri Al" for a supported audited action (E2). The server re-checks rights, staleness and term locks. */
export function UndoButton({ auditId, summary }: { auditId: string; summary: string }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const r = await unwrap<{ summary: string; warning?: string }>(api.post(`/audit/${auditId}/undo`, { reason: reason.trim() }));
      toast.success(r.summary, r.warning);
      setOpen(false);
      await queryClient.invalidateQueries();
    } catch (e) {
      toast.error('Geri alınamadı.', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => { setReason(''); setOpen(true); }}>
        Geri Al
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="İşlemi geri al"
        description={summary}
        busy={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Vazgeç</Button>
            <Button variant="danger" loading={busy} disabled={reason.trim().length < 3} onClick={run}>Geri Al</Button>
          </>
        }
      >
        <p className="mb-3 text-sm text-ink-700">
          Geri alma yeni bir işlem olarak kaydedilir. Kayıt bu işlemden sonra yeniden değiştirildiyse veya dönem kapatıldıysa geri alma yapılmaz. Kesinleşmiş dönem sonu notları değişmez.
        </p>
        <TextAreaField label="Gerekçe (zorunlu)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />
      </Dialog>
    </>
  );
}
