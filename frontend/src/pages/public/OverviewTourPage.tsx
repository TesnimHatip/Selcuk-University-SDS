import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../components/ui/Button';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';
import { ROLES } from '../../lib/guides';

interface TourStep {
  title: string;
  text: string;
  points?: string[];
  /** Screenshot in /public/tur, taken with invented data and without names. */
  image?: string;
  alt?: string;
}

const STEPS: TourStep[] = [
  { title: 'Giriş', text: 'Kurumsal e-posta adresiniz ve şifrenizle girersiniz. İlk girişte geçici şifrenizi değiştirmeniz istenir.', points: ['Şifrenizi unutursanız giriş sayfasından talep gönderirsiniz.', 'Çıkış yaptığınızda oturumunuz tamamen kapanır.'], image: 'giris', alt: 'Giriş sayfası: e-posta ve şifre alanları' },
  { title: 'Kullanıcı rolleri', text: 'Her kullanıcı yalnızca kendi görevinin ekranlarını görür. Hem yöneten hem ders veren kişiler iki alan arasında bir düğmeyle geçer.' },
  { title: 'Ders yönetimi', text: 'Bölüm Başkanlığı dersleri Bologna bilgisinden alır, dönem için açar ve öğretim elemanını görevlendirir. Öğretim elemanı yalnızca kendi derslerini görür.', image: 'ders', alt: 'Ders sayfası: sınavlar ve durumları' },
  { title: 'Sınav oluşturma', text: 'Öğretim elemanı dersin içinde yeni sınav açar ve dosyaları yükler. Sistem adım adım yönlendirir; yarıda bırakılan sınav kaldığı yerden sürer.', points: ['Optik okuyucunun verdiği dosya', 'Sınıf listesi', 'İsteğe bağlı soru kitapçığı'], image: 'sinav', alt: 'Sınav oluşturma: dosya yükleme adımı' },
  { title: 'Optik cevapların işlenmesi', text: 'Cevaplar öğrencilerle numaraya göre eşleşir. Numarası okunamayan veya kitapçığı belirsiz kayıtlar tahmin edilmez; öğretim elemanı tek tek çözer.', points: ['Kitapçıklarda soru ve şık sırası farklı olabilir; sistem hepsini aynı soruya bağlar.'], image: 'optik', alt: 'Eşleştirme: öğretim elemanının onayını bekleyen kayıtlar' },
  { title: 'Cevap anahtarının onayı', text: 'Anahtar, kitapçıkta işaretlenmiş şıklardan okunur, elle girilir veya optik kayıttan alınır. Öğretim elemanı onaylamadan puanlama yapılmaz.', image: 'anahtar', alt: 'Kitapçıktan okunan cevapların kontrolü' },
  { title: 'Öğrenme çıktısı analizi', text: 'Sorular dersin öğrenme çıktılarıyla eşleştirilir. Her çıktının başarı oranı, soruların güçlüğü ve ayırt ediciliği hesaplanır.', image: 'cikti', alt: 'Öğrenme çıktılarının başarı oranları' },
  { title: 'Raporlama', text: 'Rapor önizlenir ve hazır olduğunda Bölüm Başkanlığına gönderilir. PDF, Excel veya Word olarak indirilebilir. Bölüm Başkanlığı raporu ancak gönderildikten sonra görür.', points: ['En yüksek, orta ve en düşük puanlı kâğıtlar rapora eklenebilir.', 'İyileştirme önerileri raporun parçasıdır.'], image: 'rapor', alt: 'Sınav değerlendirme raporunun önizlemesi' },
  { title: 'Yapay zekâ desteği', text: 'İsteğe bağlıdır; kapalıyken bütün adımlar elle yapılabilir. Değerlendirme metni için taslak hazırlayabilir, kararı her zaman öğretim elemanı verir.', points: ['Öğrenci adı, numarası ve e-posta adresi gönderilmez.', 'Yapay zekâ hiçbir notu değiştiremez.', 'Öneriler onaylanmadan kayda geçmez.'] },
];

/** /hizli-tur: general overview for everyone. The tour of one's own menu starts after signing in. */
export function OverviewTourPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const n = Number(params.get('adim'));
  const index = Number.isInteger(n) && n >= 1 && n <= STEPS.length ? n - 1 : 0;
  const step = STEPS[index];
  const heading = useRef<HTMLHeadingElement>(null);
  const go = useCallback(
    (i: number) => {
      if (i < 0 || i >= STEPS.length) return;
      setParams(i ? { adim: String(i + 1) } : {}, { replace: true });
      heading.current?.focus({ preventScroll: true });
    },
    [setParams],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(index + 1);
      if (e.key === 'ArrowLeft') go(index - 1);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [go, index]);
  const last = index === STEPS.length - 1;

  return (
    <>
      <PageHeader title="Hızlı Tur" description="Sistemin işleyişi dokuz kısa adımda. Ekran görüntülerindeki bilgiler örnektir." />
      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <ol className="hidden self-start lg:block" aria-label="Tur adımları">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-current={i === index ? 'step' : undefined}
                onClick={() => go(i)}
                className={cn('flex w-full gap-3 border-l-2 px-4 py-2.5 text-left text-sm transition-colors', i === index ? 'border-gold-500 bg-white font-semibold text-ink' : 'border-line text-ink-700 hover:border-line-strong hover:text-ink')}
              >
                <span className="w-3 text-muted tabular-nums">{i + 1}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>

        <section aria-live="polite" className="min-w-0 rounded-xl border border-line bg-white p-5 shadow-card sm:p-7">
          <p className="text-sm text-muted tabular-nums">Adım {index + 1} / {STEPS.length}</p>
          <h2 ref={heading} tabIndex={-1} className="mt-1 text-xl font-semibold text-ink outline-none">{step.title}</h2>
          <p className="mt-2 max-w-3xl leading-7 text-ink-700">{step.text}</p>
          {step.points && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink-700">{step.points.map((p) => <li key={p}>{p}</li>)}</ul>}
          {index === 1 && (
            <dl className="mt-5 divide-y divide-line border-y border-line">
              {ROLES.map((r) => (
                <div key={r.id} className="grid gap-x-4 gap-y-0.5 py-3 text-sm sm:grid-cols-[13rem_minmax(0,1fr)]"><dt className="font-medium text-ink">{r.title}</dt><dd className="text-muted">{r.about}</dd></div>
              ))}
            </dl>
          )}
          {step.image && <img key={step.image} src={`/tur/${step.image}.webp`} alt={step.alt} className="mt-5 w-full rounded-lg border border-line" />}
          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-line pt-5">
            <Button variant="secondary" icon={<ArrowLeft className="size-4" />} disabled={index === 0} onClick={() => go(index - 1)}>Önceki</Button>
            {last ? (
              <div className="ml-auto flex flex-wrap gap-2">
                <ButtonLink to="/kilavuz" variant="secondary">Kullanım Kılavuzu</ButtonLink>
                <ButtonLink to={user ? '/' : '/giris'}>{user ? 'Ana Sayfaya Dön' : 'Sisteme Giriş Yap'}</ButtonLink>
              </div>
            ) : (
              <Button className="ml-auto" onClick={() => go(index + 1)}>Sonraki <ArrowRight className="size-4" /></Button>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
