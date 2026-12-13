import { BookOpen, ChevronRight } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { selectedYearStorage } from '../../lib/academicYear';
import { TERM_STATUS_LABELS, fullName, termName } from '../../lib/roles';
import { useMyCourses, usePeriods } from '../../services/courseService';
import type { Course } from '../../types';

function CourseRow({ course }: { course: Course }) {
  const { user } = useAuth();
  const inactive = course.offeringStatus === 'PASIF';
  const others = course.instructors.filter((i) => i._id !== user?._id);
  return (
    <Link to={`/dersler/${course._id}`} className="group flex items-center gap-4 px-5 py-4 hover:bg-page focus-visible:bg-page">
      <span className="w-24 shrink-0 rounded-md border border-gold-300 bg-gold-50 px-2 py-1.5 text-center text-sm font-semibold text-ink">{course.courseCode}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-ink">{course.courseName}</span>
        <span className="block truncate text-sm text-muted">{course.department?.name ?? 'Bölüm belirlenmemiş'}{others.length ? `, birlikte: ${others.map(fullName).join(', ')}` : ''}</span>
      </span>
      {inactive && <Badge>Kapalı ders</Badge>}
      {!course.term && <Badge tone="gold">Dönemi belirlenmemiş</Badge>}
      <ChevronRight className="size-5 shrink-0 text-subtle group-hover:text-ink" />
    </Link>
  );
}

/** "Derslerim": one term at a time; the newest open term first. */
export function CoursesPage() {
  const [params, setParams] = useSearchParams();
  const periods = usePeriods();
  const yearParam = params.get('yil');
  const stored = selectedYearStorage.get();
  const terms = periods.data?.terms ?? [];
  const fallback = terms.find((t) => t._id === stored && t.totalCount > 0) ?? terms.find((t) => t.status === 'ACIK' && t.totalCount > 0) ?? terms.find((t) => t.totalCount > 0) ?? terms.find((t) => t.status === 'ACIK') ?? terms[0];
  const termId = params.get('donem') ?? (yearParam ? undefined : fallback?._id);
  const term = terms.find((t) => t._id === termId);
  const courses = useMyCourses({ termId, academicYear: yearParam ?? undefined, scope: 'all' }, !!termId || !!yearParam);
  const list = courses.data?.slice().sort((a, b) => Number(a.offeringStatus === 'PASIF') - Number(b.offeringStatus === 'PASIF') || a.courseCode.localeCompare(b.courseCode));

  return (
    <>
      <PageHeader
        title="Derslerim"
        actions={
          periods.data && (terms.length > 0 || periods.data.legacyYears.length > 0) ? (
            <SelectField
              aria-label="Dönem"
              containerClassName="w-64"
              value={yearParam ? `yil:${yearParam}` : termId ?? ''}
              onChange={(e) => {
                const v = e.target.value;
                selectedYearStorage.set(v);
                setParams(v.startsWith('yil:') ? { yil: v.slice(4) } : { donem: v });
              }}
            >
              {terms.map((t) => <option key={t._id} value={t._id}>{termName(t)} ({TERM_STATUS_LABELS[t.status].toLocaleLowerCase('tr-TR')})</option>)}
              {periods.data.legacyYears.map((y) => <option key={y.year} value={`yil:${y.year}`}>{y.year} (dönemi belirlenmemiş)</option>)}
            </SelectField>
          ) : undefined
        }
      />
      {(periods.isLoading || courses.isLoading) && <LoadingState label="Dersler yükleniyor..." />}
      {periods.error && <Card><ErrorState error={periods.error} onRetry={() => periods.refetch()} /></Card>}
      {courses.error && <Card><ErrorState error={courses.error} onRetry={() => courses.refetch()} /></Card>}
      {((periods.data && !termId && !yearParam) || list?.length === 0) && (
        <Card><EmptyState icon={<BookOpen className="size-6" />} title="Bu dönemde dersiniz yok" description="Dersleri Bölüm Başkanlığı açar ve size atar." /></Card>
      )}
      {!!list?.length && (
        <>
          {term && term.status !== 'ACIK' && <p className="mb-3 text-sm text-muted">Bu dönem {TERM_STATUS_LABELS[term.status].toLocaleLowerCase('tr-TR')}; kayıtlar yalnızca görüntülenir.</p>}
          <Card className="divide-y divide-line overflow-hidden">{list.map((c) => <CourseRow key={c._id} course={c} />)}</Card>
        </>
      )}
    </>
  );
}
