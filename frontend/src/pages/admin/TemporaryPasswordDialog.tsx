import { Check, Copy, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';

interface TemporaryPasswordDialogProps {
  open: boolean;
  onClose: () => void;
  userLabel: string;
  password: string;
}

/** Shows a generated temporary password once so the admin can pass it on. */
export function TemporaryPasswordDialog({ open, onClose, userLabel, password }: TemporaryPasswordDialogProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Geçici Şifre Oluşturuldu"
      description={userLabel}
      size="sm"
      footer={
        <Button variant="dark" onClick={onClose}>
          Tamam
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg border border-line bg-page p-2 pl-4">
          <code className="flex-1 font-mono text-lg font-semibold tracking-wider break-all text-ink">{password}</code>
          <Button
            variant="secondary"
            size="sm"
            onClick={copy}
            icon={copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
          >
            {copied ? 'Kopyalandı' : 'Kopyala'}
          </Button>
        </div>
        <div className="flex gap-3 rounded-lg border border-gold-200 bg-gold-50 p-3 text-sm text-ink-700">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-gold-700" />
          <p>
            Bu şifre yalnızca şimdi gösterilir. Kullanıcıya güvenli bir kanaldan iletin. Kullanıcı ilk girişte şifresini
            değiştirmek zorunda kalacaktır.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
