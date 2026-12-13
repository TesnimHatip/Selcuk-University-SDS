import { Download, FileText } from 'lucide-react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { modeFor } from '../components/layout/navigation';
import { buttonClasses } from '../components/ui/Button';
import { Card, CardBody, CardHeader } from '../components/ui/Card';
import { PageHeader } from '../components/ui/PageHeader';
import { useAuth } from '../context/AuthContext';
import { GUIDES, ROLES, guideFile, type Guide } from '../lib/guides';
import { canTeach } from '../lib/roles';
import type { User } from '../types';

const ORDER = ROLES.map((r) => r.id);

/** Guides of the person's own work, the current workspace first. */
function ownGuides(user: User): string[] {
  if (user.role === 'BILGI_ISLEM') return ['bilgi-islem'];
  if (user.role === 'YARDIMCI_OGRETIM_ELEMANI') return ['yardimci-ogretim-elemani', 'ogretim-elemani'];
  const management = user.role === 'DEKANLIK' ? 'dekanlik' : user.role === 'BOLUM_BASKANI' ? 'bolum-baskanligi' : null;
  if (!management) return ['ogretim-elemani'];
  if (!canTeach(user)) return [management];
  return modeFor(user, '/kilavuz') === 'ders' ? ['ogretim-elemani', management] : [management, 'ogretim-elemani'];
}

function Files({ guide }: { guide: Guide }) {
  return (
    <>
      <a className={buttonClasses('primary', 'sm')} href={guideFile(guide.id, 'pdf')} download aria-label={`${guide.title} kılavuzu, PDF`}><Download className="size-4" /> PDF</a>
      <a className={buttonClasses('secondary', 'sm')} href={guideFile(guide.id, 'docx')} download aria-label={`${guide.title} kılavuzu, Word`}><FileText className="size-4" /> Word</a>
    </>
  );
}

function GuideCard({ guide }: { guide: Guide }) {
  const role = ROLES.find((r) => r.id === guide.id);
  const limits = role?.limits;
  return (
    <Card id={guide.id} className="scroll-mt-24">
      <CardHeader title={guide.title} description={role?.about} actions={<Files guide={guide} />} />
      <CardBody>
        {limits && <p className="mb-4 text-sm text-muted">{limits}</p>}
        <ol className="grid gap-x-8 gap-y-4 md:grid-cols-2">
          {guide.steps.map(([title, text], i) => (
            <li key={title} className="flex gap-3 text-sm">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gold-100 text-xs font-semibold text-ink">{i + 1}</span>
              <span><span className="font-medium text-ink">{title}</span><span className="block text-ink-700">{text}</span></span>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

/** /kilavuz: before signing in all guides; afterwards the own ones first, the others as downloads. */
export function HelpPage() {
  const { user } = useAuth();
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  }, [hash]);
  const own = user ? ownGuides(user) : ORDER;
  const others = ORDER.filter((id) => !own.includes(id));
  return (
    <>
      <PageHeader title="Kullanım Kılavuzu" description="Kısa adımlar aşağıdadır. Ekran görüntülü ayrıntılı kılavuzu PDF veya Word olarak indirebilirsiniz." />
      {!user && (
        <nav aria-label="Kılavuzlar" className="mb-6 flex flex-wrap gap-2">
          {own.map((id) => (
            <a key={id} href={`#${id}`} className="rounded-full border border-line bg-white px-3.5 py-1.5 text-sm text-ink-700 hover:border-gold-500 hover:text-ink">{GUIDES[id].title}</a>
          ))}
        </nav>
      )}
      <div className="space-y-6">
        {own.map((id) => <GuideCard key={id} guide={GUIDES[id]} />)}
        {others.length > 0 && (
          <Card>
            <CardHeader title="Diğer rollerin kılavuzları" />
            <ul className="divide-y divide-line">
              {others.map((id) => (
                <li key={id} id={id} className="flex flex-wrap items-center gap-2 px-5 py-3"><span className="mr-auto text-sm text-ink">{GUIDES[id].title}</span><Files guide={GUIDES[id]} /></li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
