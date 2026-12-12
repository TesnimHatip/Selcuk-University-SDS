import { Building2, CalendarRange, ChevronRight, KeyRound, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/format';
import { isTechnical, termName } from '../../lib/roles';
import { useAdminOverview, useDepartments } from '../../services/adminService';
import { useAuditLogs } from '../../services/auditService';

/** One figure with the screen it leads to. */
export function StatLink({ to, icon, label, value, note, alert }: { to: string; icon: ReactNode; label: string; value: ReactNode; note?: ReactNode; alert?: boolean }) {
  return (
    <Link to={to} className="group block h-full rounded-xl">
      <Card className={`flex h-full items-center gap-4 p-4 transition-colors group-hover:border-gold-500 ${alert ? 'border-gold-500 bg-gold-50' : ''}`}>
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${alert ? 'bg-gold-500 text-ink' : 'bg-page text-ink-700'}`}>{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-muted">{label}</span>
          <span className="block text-xl font-semibold text-ink tabular-nums">{value}</span>
          {note && <span className="block truncate text-xs text-muted">{note}</span>}
        </span>
        <ChevronRight className="size-5 shrink-0 text-subtle group-hover:text-ink" />
      </Card>
    </Link>
  );
}

/** Last entries of the person's audit scope. */
export function RecentActivity({ to, view }: { to: string; view?: 'yonetim' | 'ders' }) {
  const logs = useAuditLogs({ page: 1, view });
  return (
    <Card>
      <CardHeader title="Son işlemler" actions={<ButtonLink size="sm" variant="ghost" to={to}>Tümünü Gör</ButtonLink>} />
      {logs.isLoading && <LoadingState className="py-8" />}
      {logs.error && <ErrorState error={logs.error} className="py-8" />}
      <ul className="divide-y divide-line">
        {logs.data?.logs.slice(0, 6).map((l) => (
          <li key={l._id} className="px-5 py-3 text-sm">
            <p className="text-ink">{l.summary}</p>
            <p className="mt-0.5 text-xs text-muted">{l.actorName}, {formatDateTime(l.createdAt)}</p>
          </li>
        ))}
        {logs.data?.logs.length === 0 && <li className="px-5 py-6 text-center text-sm text-muted">Henüz işlem yok.</li>}
      </ul>
    </Card>
  );
}

/** Landing page of Dekanlık and of the technical administrator. */
export function AdminOverviewPage() {
  const { user } = useAuth();
  const technical = isTechnical(user);
  const { data, isLoading, error, refetch } = useAdminOverview();
  const departments = useDepartments();
  const withoutHead = departments.data?.filter((d) => d.isActive && !d.head) ?? [];

  return (
    <>
      <PageHeader title={technical ? 'Sistem Yönetimi' : data?.faculty?.name ?? 'Dekanlık'} />
      {isLoading && <LoadingState />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatLink to="/yonetim/kullanicilar?sekme=talepler" icon={<KeyRound className="size-5" />} label="Bekleyen şifre talebi" value={data.pendingResetCount} alert={data.pendingResetCount > 0} />
            <StatLink to="/yonetim/kullanicilar" icon={<Users className="size-5" />} label={technical ? 'Yönetici hesabı' : 'Aktif hesap'} value={data.activeUserCount} note={`Toplam ${data.userCount}`} />
            {technical ? (
              <StatLink to="/yonetim/fakulteler" icon={<Building2 className="size-5" />} label="Fakülte ve bölüm" value={departments.data?.length ?? '–'} note="Tanımlı bölüm sayısı" />
            ) : (
              <>
                <StatLink to="/yonetim/bolumler" icon={<Building2 className="size-5" />} label="Bölüm" value={data.departmentCount ?? 0} note={withoutHead.length ? `${withoutHead.length} bölümün başkanı yok` : 'Tüm bölümlerin başkanı var'} alert={withoutHead.length > 0} />
                <StatLink to="/yonetim/donemler" icon={<CalendarRange className="size-5" />} label="Açık dönem" value={data.openTerms.length ? data.openTerms.map(termName).join(', ') : 'Yok'} alert={data.openTerms.length === 0} />
              </>
            )}
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            {!technical && (
              <Card>
                <CardHeader title="Bölümler" actions={<ButtonLink size="sm" variant="ghost" to="/yonetim/bolumler">Yönet</ButtonLink>} />
                <CardBody className="space-y-3 text-sm">
                  {departments.data?.map((d) => (
                    <div key={d._id} className="flex items-center justify-between gap-3">
                      <span className="text-ink">{d.name}</span>
                      {d.head ? <span className="text-muted">{d.head.user.name} {d.head.user.surname}</span> : <Badge tone="gold">Başkan atanmadı</Badge>}
                    </div>
                  ))}
                  {departments.data?.length === 0 && <p className="text-muted">Henüz bölüm yok.</p>}
                </CardBody>
              </Card>
            )}
            <RecentActivity to="/yonetim/islem-kayitlari" />
          </div>
        </>
      )}
    </>
  );
}
