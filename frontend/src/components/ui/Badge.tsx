import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

type Tone = 'neutral' | 'gold' | 'dark' | 'success' | 'danger';

const tones: Record<Tone, string> = {
  neutral: 'bg-page text-ink-700 border-line',
  gold: 'bg-gold-50 text-gold-700 border-gold-200',
  dark: 'bg-ink text-white border-ink',
  success: 'bg-success-soft text-success border-success/20',
  danger: 'bg-danger-soft text-danger border-danger/20',
};

export function Badge({ tone = 'neutral', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
