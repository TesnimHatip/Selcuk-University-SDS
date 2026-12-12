import { Eye, EyeOff } from 'lucide-react';
import {
  forwardRef,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn';
import { formatDecimalInput, isNumericDraft, numberError, parseDecimal, type NumberRules } from '../../lib/number';

const controlBase =
  'block w-full rounded-lg border bg-white px-3 text-sm text-ink placeholder:text-subtle transition-colors ' +
  'focus:outline-none focus:ring-2 focus:ring-gold-500/40 focus:border-gold-500 ' +
  'disabled:bg-page disabled:text-muted disabled:cursor-not-allowed';

const controlState = (error?: string) => (error ? 'border-danger focus:ring-danger/25 focus:border-danger' : 'border-line');

interface FieldWrapperProps {
  id: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactNode;
}

export function Field({ id, label, hint, error, required, className, children }: FieldWrapperProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
          {required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-xs text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  icon?: ReactNode;
  containerClassName?: string;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, error, icon, id, required, className, containerClassName, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-subtle">{icon}</span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
          className={cn(controlBase, controlState(error), 'h-10', !!icon && 'pl-10', className)}
          {...rest}
        />
      </div>
    </Field>
  );
});

export const PasswordField = forwardRef<HTMLInputElement, Omit<TextFieldProps, 'type'>>(function PasswordField(
  { label, hint, error, icon, id, required, className, containerClassName, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [visible, setVisible] = useState(false);
  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-subtle">{icon}</span>
        )}
        <input
          ref={ref}
          id={inputId}
          type={visible ? 'text' : 'password'}
          required={required}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined}
          className={cn(controlBase, controlState(error), 'h-10 pr-10', !!icon && 'pl-10', className)}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-ink"
          aria-label={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
          title={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </Field>
  );
});

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  containerClassName?: string;
}

export const SelectField = forwardRef<HTMLSelectElement, SelectFieldProps>(function SelectField(
  { label, hint, error, id, required, className, containerClassName, children, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <Field id={selectId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
      <select
        ref={ref}
        id={selectId}
        required={required}
        aria-invalid={!!error || undefined}
        className={cn(controlBase, controlState(error), 'h-10 pr-8', className)}
        {...rest}
      >
        {children}
      </select>
    </Field>
  );
});

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
}

export function TextAreaField({ label, hint, error, id, required, className, ...rest }: TextAreaFieldProps) {
  const autoId = useId();
  const areaId = id ?? autoId;
  return (
    <Field id={areaId} label={label} hint={hint} error={error} required={required}>
      <textarea
        id={areaId}
        required={required}
        aria-invalid={!!error || undefined}
        className={cn(controlBase, controlState(error), 'min-h-24 py-2', className)}
        {...rest}
      />
    </Field>
  );
}

interface NumberFieldProps extends Omit<TextFieldProps, 'value' | 'onChange' | 'type' | 'min' | 'max'> {
  /** Numeric value (number/null) or the raw text kept by the parent. */
  value: number | string | null | undefined;
  /** Raw-text mode: receives the filtered text. */
  onTextChange?: (text: string) => void;
  /** Number mode: receives the parsed value (null = empty, NaN = invalid/incomplete). */
  onValueChange?: (value: number | null) => void;
  rules?: NumberRules;
}

/**
 * Numeric input used everywhere a number is entered. Keystrokes that would make
 * the text non-numeric (letters, symbols) are refused with a Turkish message;
 * range errors from `rules` are shown inline. Backend validation is independent.
 */
export const NumberField = forwardRef<HTMLInputElement, NumberFieldProps>(function NumberField(
  { value, onTextChange, onValueChange, rules, error, ...rest },
  ref,
) {
  const allowNegative = rules?.min !== undefined && rules.min < 0;
  const external = typeof value === 'string' ? value : formatDecimalInput(value);
  const [text, setText] = useState(external);
  const [refused, setRefused] = useState<string | null>(null);
  // Follow external changes (e.g. "distribute evenly") unless they equal what is typed.
  if (typeof value !== 'string') {
    const parsed = parseDecimal(text);
    const same = (parsed === null && (value === null || value === undefined)) || parsed === value || (Number.isNaN(parsed as number) && Number.isNaN(value as number));
    if (!same && text !== external) setText(external);
  } else if (value !== text) {
    setText(value);
  }
  const shown = error ?? refused ?? (text.trim() !== '' || rules?.required ? numberError(text, rules) ?? undefined : undefined);
  return (
    <TextField
      ref={ref}
      inputMode={rules?.integer ? 'numeric' : 'decimal'}
      autoComplete="off"
      {...rest}
      value={text}
      error={shown}
      onChange={(e) => {
        const next = e.target.value;
        if (!isNumericDraft(next, allowNegative)) {
          setRefused(`${rules?.label ?? 'Bu alan'} yalnızca sayı kabul eder${rules?.integer ? '' : ' (ondalık için virgül)'}.`);
          return;
        }
        setRefused(null);
        setText(next);
        onTextChange?.(next);
        if (onValueChange) {
          const p = parseDecimal(next);
          onValueChange(p === null ? null : p);
        }
      }}
    />
  );
});
