import { Check, Sparkles } from 'lucide-react';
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
  /** 1-based steps that offer AI help (marked with a small sparkle). */
  aiSteps?: number[];
}

/** Steps of an exam: completed = green, current = gold, future = grey. Labels stand under the circles. */
export function Stepper({ labels, current, completed, maxReachable, onSelect, aiSteps = [] }: StepperProps) {
  return (
    <nav aria-label="Sınav adımları">
      <ol className="isolate flex">
        {labels.map((label, i) => {
          const step = i + 1;
          const isCurrent = step === current;
          const isDone = step <= completed && !isCurrent;
          const reachable = step <= maxReachable;
          return (
            <li key={label} className="relative flex min-w-0 flex-1 justify-center">
              {step > 1 && <span aria-hidden className={cn('absolute top-[1.375rem] right-1/2 left-[-50%] h-0.5', step - 1 <= completed ? 'bg-success' : 'bg-line')} />}
              <button
                type="button"
                disabled={!reachable}
                onClick={() => onSelect(step)}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`${step}. adım: ${label}${aiSteps.includes(step) ? ' (yapay zekâ desteği var)' : ''}${isDone ? ' (tamamlandı)' : ''}`}
                className={cn('relative z-10 flex flex-col items-center gap-1 rounded-lg px-1 py-1', !reachable && 'cursor-not-allowed')}
              >
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold ring-4 ring-white',
                    isCurrent && 'border-gold-500 bg-gold-500 text-ink',
                    isDone && 'border-success bg-success text-white',
                    !isCurrent && !isDone && 'border-line-strong bg-white text-muted',
                  )}
                >
                  {isDone ? <Check className="size-4" /> : step}
                </span>
                {/* On phones only the current step shows its label (the page title repeats it). */}
                <span className={cn('hidden text-center text-xs leading-tight font-medium sm:block', isCurrent ? 'text-ink' : isDone ? 'text-success' : 'text-muted')}>
                  {label}
                  {aiSteps.includes(step) && <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-gold-100 px-1 text-[10px] font-semibold text-gold-800" title="Bu adımda yapay zekâ desteği var"><Sparkles className="size-3" />YZ</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
