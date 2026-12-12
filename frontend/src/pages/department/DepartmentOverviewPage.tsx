import { BookMarked, ClipboardCheck, Inbox, KeyRound, Link2, ToggleRight } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Notice } from '../../components/ui/Notice';
import { PageHeader } from '../../components/ui/PageHeader';
import { formatDateTime } from '../../lib/format';
import { termName } from '../../lib/roles';
import { useAdminOverview } from '../../services/adminService';
import { useCompletion, useDefinitions } from '../../services/departmentService';
import { RecentActivity, StatLink } from '../admin/AdminOverviewPage';
import { useDepartmentContext } from './DepartmentLayout';
import { useTermSelection } from './OfferingsPage';
import { useHeadSubmissions } from './SubmittedReportsPage';

/** Landing page of the department head: what waits for a decision, then the state of the term. */
export function DepartmentOverviewPage() {
  const { department } = useDepartmentContext();
  const overview = useAdminOverview();
  const definitions = useDefinitions(department._id);
  const { term, termId } = useTermSelection();
  const completion = useCompletion(department._id, termId);
  const reports = useHeadSubmissions(department._id);
  const fresh = reports.data?.filter((r) => !r.versions[0]?.viewedAt) ?? [];
  const active = completion.data?.filter((c) => c.offeringStatus === 'AKTIF') ?? [];
  const unassigned = active.filter((c) => c.instructors.length === 0);
  const finished = active.filter((c) => c.examCount > 0 && c.examCount === c.completedCount).length;

  return (
    <>
      <PageHeader title={department.name} description={term ? termName(term) : undefined} />
      {definitions.data?.length === 0 && (
        <Notice tone="warning" title="Ders kataloğu boş" className="mb-5" action={<ButtonLink size="sm" to="/bolum/bologna">Dersleri İçe Aktar</ButtonLink>}>Önce Bologna derslerini alın, sonra bu dönem açılacak dersleri seçin.</Notice>
      )}
      {!!overview.data?.legacyCourseCount && (
        <Notice tone="warning" title={`${overview.data.legacyCourseCount} eski ders kaydının dönemi belirlenmemiş`} className="mb-5" action={<ButtonLink size="sm" variant="secondary" icon={<Link2 className="size-4" />} to="/bolum/eski-kayitlar">Eşleştir</ButtonLink>} />
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatLink to="/bolum/raporlar" icon={<Inbox className="size-5" />} label="Yeni gelen rapor" value={fresh.length} note={`Toplam ${reports.data?.length ?? 0} rapor`} alert={fresh.length > 0} />
        <StatLink to="/yonetim/kullanicilar?sekme=talepler" icon={<KeyRound className="size-5" />} label="Bekleyen şifre talebi" value={overview.data?.pendingResetCount ?? '–'} alert={!!overview.data?.pendingResetCount} />
        <StatLink to="/bolum/dersler" icon={<ToggleRight className="size-5" />} label="Bu dönem açık ders" value={active.length} note={unassigned.length ? `${unassigned.length} dersin öğretim elemanı yok` : definitions.data ? `Katalogda ${definitions.data.length} ders` : undefined} alert={unassigned.length > 0} />
        <StatLink to="/bolum/takip" icon={<ClipboardCheck className="size-5" />} label="Sınavları tamamlanan ders" value={`${finished} / ${active.length}`} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Son gelen raporlar" actions={<ButtonLink size="sm" variant="ghost" to="/bolum/raporlar">Tümünü Gör</ButtonLink>} />
          <CardBody className="space-y-4">
            {reports.data?.slice(0, 5).map((r) => (
              <div key={r._id} className="flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0"><p className="truncate text-ink"><span className="font-semibold">{r.course.courseCode}</span> {r.examLabel ?? r.title}</p><p className="text-xs text-muted">{r.versions[0]?.submittedByName}, {formatDateTime(r.versions[0]?.submittedAt)}</p></div>
                <div className="flex shrink-0 items-center gap-2">{!r.versions[0]?.viewedAt && <Badge tone="gold">Yeni</Badge>}<ButtonLink size="sm" variant="secondary" to={`/bolum/raporlar/${r._id}`}>İncele</ButtonLink></div>
              </div>
            ))}
            {reports.data?.length === 0 && <p className="flex items-center gap-2 text-sm text-muted"><BookMarked className="size-4" /> Henüz gönderilmiş rapor yok.</p>}
          </CardBody>
        </Card>
        <RecentActivity to="/yonetim/islem-kayitlari" />
      </div>
    </>
  );
}
