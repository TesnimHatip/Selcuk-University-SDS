import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';

interface StepFooterProps {
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextDisabled?: boolean;
  nextLoading?: boolean;
  /** Shown next to the buttons, e.g. why "İleri" is disabled. */
  hint?: ReactNode;
  extra?: ReactNode;
}

/** Sticky footer of every wizard step. */
export function StepFooter({ onBack, onNext, nextLabel = 'İleri', nextDisabled, nextLoading, hint, extra }: StepFooterProps) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 mt-8 border-t border-line bg-white/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1 text-sm text-muted">{hint}</div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onBack && (
            <Button variant="secondary" icon={<ArrowLeft className="size-4" />} onClick={onBack}>
              Geri
            </Button>
          )}
          {extra}
          <Button onClick={onNext} disabled={nextDisabled} loading={nextLoading}>
            {nextLabel}
            {!nextLoading && <ArrowRight className="size-4" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
