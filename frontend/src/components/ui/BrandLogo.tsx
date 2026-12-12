import { useState } from 'react';
import { cn } from '../../lib/cn';

/**
 * Selçuk Üniversitesi logo slot. Place the official asset at
 * frontend/public/assets/selcuk-logo.png; until then a neutral monogram is shown.
 */
export const LOGO_PATH = '/assets/selcuk-logo.png';

export function BrandLogo({ size = 40, className, inverted }: { size?: number; className?: string; inverted?: boolean }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        aria-label="Selçuk Üniversitesi logosu"
        role="img"
        style={{ width: size, height: size, fontSize: size * 0.34 }}
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full border-2 font-bold tracking-tight',
          inverted ? 'border-gold-500 text-gold-500' : 'border-gold-500 bg-ink text-gold-500',
          className,
        )}
      >
        SÜ
      </div>
    );
  }

  return (
    <img
      src={LOGO_PATH}
      alt="Selçuk Üniversitesi logosu"
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className={cn('shrink-0 object-contain', className)}
      style={{ width: size, height: size }}
    />
  );
}

export function BrandTitle({ inverted, compact }: { inverted?: boolean; compact?: boolean }) {
  return (
    <div className="min-w-0 leading-tight">
      <div className={cn('text-xs font-semibold tracking-wide uppercase', inverted ? 'text-gold-400' : 'text-gold-700')}>
        Selçuk Üniversitesi
      </div>
      <div
        className={cn(
          'truncate font-semibold',
          compact ? 'text-sm' : 'text-base',
          inverted ? 'text-white' : 'text-ink',
        )}
      >
        Sınav Değerlendirme Sistemi
      </div>
    </div>
  );
}
