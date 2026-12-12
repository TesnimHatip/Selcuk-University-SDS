import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
  /** Small number after the label (e.g. waiting items). */
  count?: number;
}

/** One tab bar for the whole application; arrow keys move between tabs. */
export function Tabs<T extends string>({ items, value, onChange, label, className }: { items: TabItem<T>[]; value: T; onChange: (id: T) => void; label: string; className?: string }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('flex gap-1 overflow-x-auto border-b border-line', className)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = items.findIndex((t) => t.id === value) + (e.key === 'ArrowRight' ? 1 : -1);
        const next = items[(i + items.length) % items.length];
        onChange(next.id);
        (e.currentTarget.querySelector(`[data-tab="${next.id}"]`) as HTMLElement | null)?.focus();
      }}
    >
      {items.map((t) => {
        const on = t.id === value;
        return (
          <button
            key={t.id}
            data-tab={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.id)}
            className={cn('-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors', on ? 'border-gold-500 text-ink' : 'border-transparent text-muted hover:text-ink')}
          >
            {t.label}
            {!!t.count && <span className="rounded-full bg-gold-500 px-1.5 py-0.5 text-xs leading-none font-semibold text-ink tabular-nums">{t.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
