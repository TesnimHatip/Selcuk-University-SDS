import type { Exam } from '../../../types';

export interface StepProps {
  exam: Exam;
  /** 1-based step number. */
  step: number;
  onBack?: () => void;
  /** Moves to the next step, or to the analysis page after the last step. */
  onNext: (next?: 'analysis') => void;
}
