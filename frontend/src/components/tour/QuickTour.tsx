import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { User } from '../../types';
import { navigationFor, type WorkMode } from '../layout/navigation';
import { Button } from '../ui/Button';

interface Step {
  /** data-tour value; null = centred message. */
  target: string | null;
  title: string;
  text: string;
}

const MODE_STEP: Step = { target: 'mod', title: 'İki ayrı çalışma alanı', text: 'Bölüm yönetimi ile kendi dersleriniz ayrı menülerde çalışır. Bu düğmeyle birinden diğerine geçersiniz.' };
const HELP_STEP: Step = { target: 'yardim', title: 'Yardım', text: 'Hızlı Tur’u buradan yeniden başlatabilir, ekran görüntülü kullanım kılavuzunu açabilirsiniz.' };

const TEXTS: Record<string, Record<string, [string, string]>> = {
  dean: {
    ozet: ['Genel bakış', 'Fakültenizin özeti ve bekleyen işler burada görünür.'],
    donemler: ['Akademik dönemler', 'Dönemi açın, bitince kapatın, sonra arşivleyin. Kapalı dönemde not değişmez.'],
    bolumler: ['Bölümler ve başkanlar', 'Bölüm ekleyin, bölüm başkanını atayın veya görevini sonlandırın.'],
    kullanicilar: ['Kullanıcılar', 'Hesap açın, pasife alın, şifre taleplerini yanıtlayın. Her hesaba ayrı bir geçici şifre üretilir.'],
    kurallar: ['Değerlendirme kuralları', 'Dönem içi ve dönem sonu ağırlıklarını, geçme notunu ve harf notlarını belirleyin. Değişiklik yeni sürüm olur.'],
    optik: ['Optik form şablonları', 'Okuyucu dosyasındaki alanları tanımlayın; formun çizimini değiştirirken anında görürsünüz.'],
    ayarlar: ['Yapay zekâ ve analiz', 'Harici yapay zekâ kullanımına izin verin veya kapatın.'],
    rapor: ['Fakülte raporu', 'Bölüm başkanlıklarına gönderilen raporların fakülte toplamı.'],
    kayitlar: ['İşlem kayıtları', 'Giriş, çıkış ve tüm değişiklikler kim, ne zaman, ne yaptı bilgisiyle listelenir; dışa aktarılabilir.'],
  },
  head: {
    ozet: ['Genel bakış', 'Bölümünüzde bekleyen işler tek ekranda.'],
    raporlar: ['Gelen raporlar', 'Öğretim elemanlarının gönderdiği raporlar buraya düşer. Gerekirse nedenini yazarak revizyon isteyin.'],
    takip: ['Sınav takibi', 'Hangi dersin sınavı tamamlandı, hangisi bekliyor. Not ve öğrenci bilgisi gösterilmez.'],
    bologna: ['Bologna dersleri', 'Dersleri ve öğrenme çıktılarını içe aktarın, değişiklikleri inceleyip onaylayın.'],
    dersler: ['Ders açma ve görevlendirme', 'Bu dönem açılacak dersleri seçin, sorumlu öğretim elemanını atayın.'],
    ciktilar: ['Program çıktıları', 'Öğrenme çıktılarını program çıktılarıyla ilişkilendirin.'],
    kullanicilar: ['Kullanıcılar', 'Bölümünüzün hesapları ve şifre talepleri.'],
    kayitlar: ['İşlem kayıtları', 'Bölümünüzdeki işlemler. Not ve öğrenci ayrıntısı ders ekibinde kalır.'],
  },
  teacher: {
    dersler: ['Derslerim', 'Atandığınız dersler. Bir derse girip sınav oluşturun; sistem sizi adım adım yönlendirir.'],
    raporlar: ['Raporlar', 'Raporu hazırlayın, önizleyin, indirin ve hazır olduğunda Bölüm Başkanlığına gönderin.'],
    banka: ['Soru bankası', 'Sorularınızı saklayın ve yeni sınavlarda kullanın.'],
    arsiv: ['Geçmiş dönemler', 'Eski dönemlerin kayıtlarını ve sonuçlarını değiştirilmeden görün.'],
    kayitlar: ['İşlem kayıtları', 'Sizin ve yardımcılarınızın derslerinizde yaptığı işlemler.'],
  },
  it: {
    ozet: ['Genel bakış', 'Yönetici hesapları ve sistem durumu.'],
    fakulteler: ['Fakülteler', 'Fakülte kaydı açın. Bölümleri o fakültenin dekanlığı yönetir.'],
    kullanicilar: ['Yönetici hesapları', 'Dekanlık hesabı açın, şifre taleplerini yanıtlayın.'],
    hatalar: ['Hata kayıtları', 'Sunucu hataları ve yetkisiz erişim denemeleri.'],
    ayarlar: ['Yapay zekâ durumu', 'Sağlayıcının çalışıp çalışmadığını ve istek kayıtlarını görün.'],
    kayitlar: ['İşlem kayıtları', 'Hesap ve oturum işlemleri. Akademik kayıtlar gösterilmez.'],
  },
};

const doneKey = (role: string, mode: string) => `sds_tour_${role}_${mode}`;
const wasSeen = (key: string) => {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return true;
  }
};

/**
 * "Hızlı Tur": a few short steps over the person's own menu. Offered once per role and mode; it can
 * be skipped, closed with Escape and replayed from "Yardım".
 */
export function QuickTour({ user, mode, auto, canSwitch, openMenu, onClose }: { user: User; mode: WorkMode; auto: boolean; canSwitch: boolean; openMenu: (open: boolean) => void; onClose: () => void }) {
  const key = doneKey(user.role, mode);
  const [index, setIndex] = useState(auto ? -1 : 0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const seen = useMemo(() => auto && wasSeen(key), [auto, key]);

  const steps = useMemo<Step[]>(() => {
    const texts = user.role === 'BILGI_ISLEM' ? TEXTS.it : mode === 'ders' ? TEXTS.teacher : user.role === 'DEKANLIK' ? TEXTS.dean : TEXTS.head;
    const menu = navigationFor(user, mode)
      .flatMap((g) => g.items)
      .flatMap((i) => (i.tour && texts[i.tour] ? [{ target: i.tour, title: texts[i.tour][0], text: texts[i.tour][1] }] : []));
    return [...(canSwitch ? [MODE_STEP] : []), ...menu, HELP_STEP];
  }, [user, mode, canSwitch]);

  const finish = useCallback(() => {
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* storage unavailable: the tour is offered again next time */
    }
    openMenu(false);
    onClose();
  }, [key, onClose, openMenu]);

  const step = index >= 0 ? steps[index] : null;

  useLayoutEffect(() => {
    if (seen || !step?.target) {
      setBox(null);
      return;
    }
    const small = window.innerWidth < 1024;
    openMenu(small && step.target !== 'mod' && step.target !== 'yardim');
    const place = () => {
      // The menu exists twice (desktop and drawer); the visible one counts.
      const el = [...document.querySelectorAll<HTMLElement>(`[data-tour="${step.target}"]`)].find((x) => x.getClientRects().length > 0);
      el?.scrollIntoView({ block: 'nearest' });
      setBox(el ? el.getBoundingClientRect() : null);
    };
    const t = window.setTimeout(place, 60);
    window.addEventListener('resize', place);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', place);
    };
  }, [step, seen, openMenu]);

  useEffect(() => {
    if (seen) return;
    // The invitation does not take the focus; the tour itself does.
    if (index >= 0) panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(steps.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [index, seen, finish, steps.length]);

  if (seen) return null;

  if (!step) {
    return createPortal(
      <div ref={panel} tabIndex={-1} role="dialog" aria-label="Hızlı Tur" className="animate-slide-up fixed right-4 bottom-4 z-50 w-[min(22rem,calc(100vw-2rem))] rounded-xl border border-line bg-white p-5 shadow-dialog print:hidden">
        <p className="font-semibold text-ink">Hoş geldiniz, {user.name}</p>
        <p className="mt-1 text-sm text-ink-700">Menüyü bir dakikada tanıtalım mı? İsterseniz daha sonra Yardım menüsünden de başlatabilirsiniz.</p>
        <div className="mt-4 flex gap-2">
          <Button size="sm" onClick={() => setIndex(0)}>Hızlı Tura Başla</Button>
          <Button size="sm" variant="ghost" onClick={finish}>Şimdi değil</Button>
        </div>
      </div>,
      document.body,
    );
  }

  const last = index === steps.length - 1;
  const pad = 6;
  const width = 320;
  const right = !!box && box.right + width + 24 < window.innerWidth;
  const style = !box
    ? { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
    : right
      ? { left: box.right + 18, top: Math.min(Math.max(12, box.top - 8), window.innerHeight - 220) }
      : { left: Math.min(Math.max(12, box.left), window.innerWidth - width - 12), top: box.bottom + 16 > window.innerHeight - 200 ? Math.max(12, box.top - 210) : box.bottom + 16 };

  return createPortal(
    <div className="fixed inset-0 z-50 print:hidden">
      <div className="absolute inset-0" aria-hidden />
      {box ? (
        <div aria-hidden className="pointer-events-none absolute rounded-xl ring-3 ring-gold-500 transition-all duration-200" style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: '0 0 0 9999px rgb(23 25 31 / 0.55)' }} />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-ink/55" />
      )}
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" className="absolute w-80 max-w-[calc(100vw-1.5rem)] rounded-xl bg-white p-5 shadow-dialog outline-none" style={style}>
        <div className="flex items-start justify-between gap-3">
          <h2 id="tour-title" className="font-semibold text-ink">{step.title}</h2>
          <button type="button" aria-label="Turu kapat" onClick={finish} className="-mt-1 -mr-2 rounded-lg p-1.5 text-muted hover:bg-page hover:text-ink"><X className="size-4" /></button>
        </div>
        <p id="tour-text" className="mt-1.5 text-sm leading-6 text-ink-700">{step.text}</p>
        <div className="mt-4 flex items-center gap-2">
          <span className="text-xs text-muted tabular-nums">{index + 1} / {steps.length}</span>
          <div className="ml-auto flex gap-2">
            {!last && <Button size="sm" variant="ghost" onClick={finish}>Atla</Button>}
            {index > 0 && <Button size="sm" variant="secondary" onClick={() => setIndex(index - 1)}>Geri</Button>}
            <Button size="sm" onClick={() => (last ? finish() : setIndex(index + 1))}>{last ? 'Bitir' : 'İleri'}</Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
