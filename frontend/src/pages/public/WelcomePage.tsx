import { BookOpenText, ChevronRight, LogIn, Route as RouteIcon, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { cn } from '../../lib/cn';
import { ROLES } from '../../lib/guides';

const ACTIONS = [
  { to: '/giris', icon: LogIn, title: 'Sisteme Giriş Yap', text: 'Kurumsal e-posta adresinizle', primary: true },
  { to: '/hizli-tur', icon: RouteIcon, title: 'Hızlı Tur', text: 'İşleyiş, dokuz kısa adımda' },
  { to: '/kilavuz', icon: BookOpenText, title: 'Kullanım Kılavuzu', text: 'Rolünüze göre, PDF ve Word' },
  { to: '/roller', icon: Users, title: 'Kullanıcı Rolleri', text: 'Kim, hangi işi yapar' },
];

const PROCESS: [string, string][] = [
  ['Ders açılır', 'Bölüm Başkanlığı dönemin derslerini açar ve öğretim elemanını görevlendirir.'],
  ['Sınav yüklenir', 'Optik okuyucu dosyası, sınıf listesi ve soru kitapçığı sisteme alınır.'],
  ['Anahtar onaylanır', 'Öğretim elemanı cevap anahtarını onaylar, belirsiz kayıtları çözer.'],
  ['Sonuçlar incelenir', 'Notlar, soru analizi ve öğrenme çıktısı başarısı hesaplanır.'],
  ['Rapor gönderilir', 'Değerlendirme raporu Bölüm Başkanlığına iletilir.'],
];

const START: [string, string][] = [
  ['Hesabınızı alın', 'Hesapları Dekanlık veya Bölüm Başkanlığı açar ve size geçici bir şifre verir.'],
  ['Şifrenizi belirleyin', 'İlk girişte geçici şifrenizi değiştirmeniz istenir.'],
  ['Turu izleyin', 'Giriş yaptıktan sonra menüyü tanıtan kısa bir tur önerilir.'],
];

/** "/": what the system is and where to go next. Signed-in users never see it. */
export function WelcomePage() {
  useDocumentTitle();
  return (
    <div className="space-y-12">
      <section>
        <h1 className="text-3xl font-semibold text-balance text-ink sm:text-4xl">Sınav Değerlendirme Sistemi</h1>
        <p className="mt-3 max-w-2xl text-base leading-7 text-ink-700">
          Akademik personelin sınav kâğıtlarını değerlendirdiği, sonuçları soru ve öğrenme çıktısı düzeyinde incelediği ve değerlendirme raporunu Bölüm Başkanlığına ilettiği sistemdir.
        </p>
        <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ACTIONS.map(({ to, icon: Icon, title, text, primary }) => (
            <li key={to}>
              <Link
                to={to}
                className={cn(
                  'flex h-full items-center gap-4 rounded-xl border p-4 transition-colors lg:flex-col lg:items-start lg:p-5',
                  primary ? 'border-gold-500 bg-gold-500 text-ink hover:bg-gold-400' : 'border-line bg-white text-ink hover:border-gold-500',
                )}
              >
                <Icon className={cn('size-6 shrink-0', !primary && 'text-gold-700')} aria-hidden />
                <span className="min-w-0">
                  <span className="block font-semibold">{title}</span>
                  <span className={cn('block text-sm', primary ? 'text-ink' : 'text-muted')}>{text}</span>
                </span>
                <ChevronRight className="ml-auto size-5 shrink-0 opacity-60 lg:hidden" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="surec">
        <h2 id="surec" className="text-xl font-semibold text-ink">Değerlendirme süreci</h2>
        <ol className="mt-4 grid gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-5">
          {PROCESS.map(([title, text], i) => (
            <li key={title} className="flex gap-4 bg-white p-4 lg:flex-col lg:gap-3 lg:p-5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-gold-100 text-sm font-semibold text-ink">{i + 1}</span>
              <span>
                <span className="block font-medium text-ink">{title}</span>
                <span className="mt-1 block text-sm leading-6 text-muted">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section aria-labelledby="kimler">
          <h2 id="kimler" className="text-xl font-semibold text-ink">Sistemi kimler kullanır?</h2>
          <dl className="mt-4 divide-y divide-line border-y border-line">
            {ROLES.slice(0, 4).map((r) => (
              <div key={r.id} className="grid gap-x-4 gap-y-0.5 py-3 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                <dt className="font-medium text-ink">{r.title}</dt>
                <dd className="text-muted">{r.about}</dd>
              </div>
            ))}
          </dl>
          <Link to="/roller" className="mt-3 inline-block text-sm font-medium text-gold-700 underline-offset-4 hover:underline">Rollerin ayrıntıları</Link>
        </section>
        <section aria-labelledby="baslangic">
          <h2 id="baslangic" className="text-xl font-semibold text-ink">Nasıl başlanır?</h2>
          <ol className="mt-4 divide-y divide-line border-y border-line">
            {START.map(([title, text], i) => (
              <li key={title} className="flex gap-3 py-3 text-sm">
                <span className="font-semibold text-gold-700 tabular-nums">{i + 1}.</span>
                <span><span className="font-medium text-ink">{title}</span><span className="block text-muted">{text}</span></span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
