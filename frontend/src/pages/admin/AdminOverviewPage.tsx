import { BookOpen, CalendarRange, ChevronRight, KeyRound, Link2, ShieldCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { cn } from '../../lib/cn';
import { isDean, termName } from '../../lib/roles';
import { useAdminOverview } from '../../services/adminService';

interface StatProps {
  label: string;
  value: number;
  hint: string;
  icon: typeof Users;
  to: string;
  highlight?: boolean;
}

function Stat({ label, value, hint, icon: Icon, to, highlight }: StatProps) {
  return (
    <Link to={to} className="group block">
      <Card className={cn('p-5 transition-all group-hover:border-gold-500 group-hover:shadow-raised', highlight && 'border-gold-400')}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-muted">{label}</span>
          <span
            className={cn(
              'flex size-9 items-center justify-center rounded-lg',
              highlight ? 'bg-gold-500 text-ink' : 'bg-page text-ink-700',
            )}
          >
            <Icon className="size-4" />
          </span>
        </div>
        <div className="mt-3 text-3xl font-semibold text-ink tabular-nums">{value}</div>
        <div className="mt-1 flex items-center justify-between text-xs text-muted">
          {hint}
          <ChevronRight className="size-4 text-subtle group-hover:text-ink" />
        </div>
      </Card>
    </Link>
  );
}

export function AdminOverviewPage() {
  const { user } = useAuth();
  const dean = isDean(user);
  const { data, isLoading, error, refetch } = useAdminOverview();
  const open = data?.openTerms.map(termName).join(', ') || 'Açık dönem yok';

  return (
    <>
      <PageHeader
        title={dean ? 'Dekanlık Yönetimi' : 'Bölüm Yönetimi'}
        description={
          dean
            ? 'Fakülte, bölüm, dönem, kullanıcı ve değerlendirme ayarları.'
            : 'Bölümünüzün kullanıcıları, şifre talepleri ve işlem kayıtları.'
        }
      />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Stat
            label="Bekleyen Şifre Talebi"
            value={data.pendingResetCount}
            hint="İncelenmeyi bekliyor"
            icon={KeyRound}
            to="/yonetim/sifre-talepleri"
            highlight={data.pendingResetCount > 0}
          />
          <Stat
            label="Aktif Öğretim Elemanı"
            value={data.instructorCount}
            hint={`${data.activeUserCount} / ${data.userCount} kullanıcı aktif`}
            icon={Users}
            to="/yonetim/kullanicilar"
          />
          <Stat label="Açık Dönemdeki Aktif Ders" value={data.activeOfferingCount} hint={open} icon={BookOpen} to={dean ? '/yonetim/dersler' : '/bolum'} />
          {dean && (
            <>
              <Stat label="Dekanlık Hesabı" value={data.deanCount} hint="Aktif Dekanlık Yönetimi hesabı" icon={ShieldCheck} to="/yonetim/kullanicilar" />
              <Stat label="Açık Dönem" value={data.openTerms.length} hint="Akademik dönemleri yönetin" icon={CalendarRange} to="/yonetim/donemler" />
              <Stat
                label="Eşleştirilmemiş Eski Ders"
                value={data.legacyCourseCount}
                hint="Dönem/bölüm bilgisi bekleyen Faz 1-2 kayıtları"
                icon={Link2}
                to="/yonetim/eski-kayitlar"
                highlight={data.legacyCourseCount > 0}
              />
            </>
          )}
        </div>
      )}
    </>
  );
}
