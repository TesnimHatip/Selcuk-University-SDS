import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

const TONES = {
  info: { box: 'border-line bg-white text-ink-700', icon: <Info className="size-4 text-muted" /> },
  warning: { box: 'border-gold-300 bg-gold-50 text-ink', icon: <AlertTriangle className="size-4 text-gold-700" /> },
  danger: { box: 'border-danger/25 bg-danger-soft text-danger', icon: <AlertTriangle className="size-4" /> },
  success: { box: 'border-success/25 bg-success-soft text-success', icon: <CheckCircle2 className="size-4" /> },
};

/** Short message inside a page. `action` sits on the right. */
export function Notice({ tone = 'info', title, children, action, className }: { tone?: keyof typeof TONES; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const t = TONES[tone];
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex flex-wrap items-start gap-x-3 gap-y-2 rounded-xl border px-4 py-3 text-sm', t.box, className)}>
      <span className="mt-0.5 shrink-0">{t.icon}</span>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}
      </div>
      {action}
    </div>
  );
}
