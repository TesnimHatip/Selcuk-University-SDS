import { BarChart3, ClipboardCheck, GraduationCap } from 'lucide-react';
import type { ReactNode } from 'react';
import { BrandLogo, BrandTitle } from '../ui/BrandLogo';

const FEATURES = [
  { icon: ClipboardCheck, text: 'Vize, final ve bütünleme sınavlarının değerlendirilmesi' },
  { icon: BarChart3, text: 'Soru ve öğrenme çıktısı bazında başarı analizi' },
  { icon: GraduationCap, text: 'Dönem sonu notlandırma ve raporlama' },
];

/** Split screen used by login, forgot-password and password-change pages. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-page lg:flex-row">
      {/* Brand panel */}
      <aside className="relative overflow-hidden bg-ink text-white lg:flex lg:w-[46%] lg:flex-col lg:justify-between">
        <div className="absolute inset-y-0 right-0 hidden w-1.5 bg-gold-500 lg:block" aria-hidden />
        <div className="absolute -top-24 -left-24 size-72 rounded-full border border-gold-500/15" aria-hidden />
        <div className="absolute -bottom-32 -right-10 size-96 rounded-full border border-gold-500/10" aria-hidden />

        <div className="relative flex items-center gap-3 px-6 py-5 lg:px-12 lg:pt-12">
          <BrandLogo size={48} inverted />
          <div className="lg:hidden">
            <BrandTitle inverted compact />
          </div>
          <div className="hidden text-sm font-semibold tracking-wide text-gold-400 uppercase lg:block">
            Selçuk Üniversitesi
          </div>
        </div>

        <div className="relative hidden px-12 lg:block">
          <div className="mb-6 h-1 w-14 rounded-full bg-gold-500" />
          <h1 className="text-4xl leading-tight font-semibold xl:text-5xl">
            Sınav Değerlendirme
            <br />
            Sistemi
          </h1>
          <p className="mt-4 max-w-md text-base text-white/70">
            Akademik personel için sınav sonuçlarının değerlendirilmesi, analizi ve raporlanması.
          </p>
          <ul className="mt-10 space-y-4">
            {FEATURES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-white/80">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-gold-500/30 bg-gold-500/10 text-gold-400">
                  <Icon className="size-4" />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative hidden px-12 pb-10 text-xs text-white/50 lg:block">
          © {new Date().getFullYear()} Selçuk Üniversitesi · SDS
        </div>
        <div className="h-1 bg-gold-500 lg:hidden" aria-hidden />
      </aside>

      {/* Form panel */}
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
