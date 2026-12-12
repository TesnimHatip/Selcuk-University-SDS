import { Check } from 'lucide-react';
import { cn } from '../../../lib/cn';

interface StepperProps {
  labels: string[];
  /** 1-based step being shown. */
  current: number;
  /** Number of steps completed. */
  completed: number;
  /** Highest step the user may open. */
  maxReachable: number;
  onSelect: (step: number) => void;
}

/** Horizontal stepper: completed = green, current = gold, future = gray. */
export function Stepper({ labels, current, completed, maxReachable, onSelect }: StepperProps) {
  return (
    <nav aria-label="Sınav adımları" className="overflow-x-auto pb-1">
      <ol className="flex min-w-max items-center gap-0 sm:min-w-0">
        {labels.map((label, i) => {
          const step = i + 1;
          const isCurrent = step === current;
          const isDone = step <= completed && !isCurrent;
          const reachable = step <= maxReachable;
          return (
            <li key={label} className="flex flex-1 items-center">
              <button
                type="button"
                disabled={!reachable}
                onClick={() => onSelect(step)}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'group flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors',
                  reachable && !isCurrent && 'hover:bg-white',
                  !reachable && 'cursor-not-allowed',
                )}
              >
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold',
                    isCurrent && 'border-gold-500 bg-gold-500 text-ink shadow-card',
                    isDone && 'border-success bg-success text-white',
                    !isCurrent && !isDone && 'border-line-strong bg-white text-subtle',
                  )}
                >
                  {isDone ? <Check className="size-4" /> : step}
                </span>
                <span
                  className={cn(
                    'text-sm font-medium whitespace-nowrap',
                    // On narrower screens only the current step shows its label.
                    !isCurrent && 'hidden xl:inline',
                    isCurrent ? 'text-ink' : isDone ? 'text-success' : 'text-subtle',
                  )}
                >
                  <span className="hidden sm:inline">{step}. </span>
                  {label}
                </span>
              </button>
              {step < labels.length && (
                <span
                  aria-hidden
                  className={cn('mx-2 h-0.5 min-w-6 flex-1 rounded-full', step <= completed ? 'bg-success' : 'bg-line')}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
