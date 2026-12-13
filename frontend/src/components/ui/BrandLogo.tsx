import { useState } from 'react';
import { cn } from '../../lib/cn';

/**
 * Selçuk Üniversitesi logo slot. Place the official asset at
 * frontend/public/assets/selcuk-logo.png; until then a neutral monogram is shown.
 */
export const LOGO_PATH = '/assets/selcuk-logo.png';

export function BrandLogo({ size = 40, className }: { size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        aria-label="Selçuk Üniversitesi"
        role="img"
        style={{ width: size, height: size, fontSize: size * 0.34 }}
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full border-2 border-gold-500 bg-gold-50 font-bold tracking-tight text-ink',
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

/** `narrow`: on phones the abbreviation only, for headers that share the row with a button. */
export function BrandTitle({ compact, narrow }: { compact?: boolean; narrow?: boolean }) {
  return (
    <div className="min-w-0 leading-tight">
      <div className="text-xs font-medium text-gold-700">Selçuk Üniversitesi</div>
      <div
        className={cn(
          'font-semibold',
          compact ? 'text-sm leading-snug' : 'text-base',
          'text-ink',
        )}
      >
        {narrow ? (
          <>
            <abbr title="Sınav Değerlendirme Sistemi" className="no-underline sm:hidden">SDS</abbr>
            <span className="hidden sm:inline">Sınav Değerlendirme Sistemi</span>
          </>
        ) : (
          'Sınav Değerlendirme Sistemi'
        )}
      </div>
    </div>
  );
}
