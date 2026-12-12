import { BookOpen, ChevronRight, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { selectedYearStorage } from '../../lib/academicYear';
import { TERM_STATUS_LABELS, fullName, termName } from '../../lib/roles';
import { useMyCourses, usePeriods } from '../../services/courseService';
import type { Course } from '../../types';

function CourseCard({ course }: { course: Course }) {
  const inactive = course.offeringStatus === 'PASIF';
  const closed = course.term && course.term.status !== 'ACIK';
  return (
    <Link to={`/dersler/${course._id}`} className="group block h-full">
      <Card className="flex h-full flex-col overflow-hidden transition-all group-hover:-translate-y-0.5 group-hover:border-gold-500 group-hover:shadow-raised">
        <div className={inactive || closed ? 'h-1 bg-line-strong' : 'h-1 bg-gold-500'} />
        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-start justify-between gap-3">
            <span className="rounded-md bg-ink px-2.5 py-1 text-xs font-semibold tracking-wide text-gold-400">{course.courseCode}</span>
            <span className="text-right text-xs font-medium text-muted">{course.term ? termName(course.term) : course.academicYear}</span>
          </div>
          <h3 className="mt-4 text-lg leading-snug font-semibold text-ink">{course.courseName}</h3>
          <div className="mt-2 flex flex-wrap gap-1">
            {inactive && <Badge>Pasif ders</Badge>}
            {closed && <Badge tone="gold">Dönem {TERM_STATUS_LABELS[course.term!.status].toLocaleLowerCase('tr-TR')}</Badge>}
            {!course.term && <Badge tone="gold">Dönemi belirlenmemiş</Badge>}
          </div>
          <div className="mt-auto flex items-end justify-between gap-3 pt-5">
            <p className="flex min-w-0 items-center gap-1.5 text-sm text-muted">
              <Users className="size-4 shrink-0" />
              <span className="truncate">{course.instructors.map(fullName).join(', ') || '—'}</span>
            </p>
            <ChevronRight className="size-5 shrink-0 text-subtle transition-colors group-hover:text-ink" />
          </div>
        </div>
      </Card>
    </Link>
  );
}

export function CoursesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const periods = usePeriods();
  const termParam = searchParams.get('donem');
  const yearParam = searchParams.get('yil');
  const showAll = searchParams.get('tumu') === '1';

  // Default: last selected period, else the first open term.
  const fallback = selectedYearStorage.get();
  const defaultTerm = periods.data?.terms.find((t) => t._id === fallback) ?? periods.data?.terms.find((t) => t.status === 'ACIK') ?? periods.data?.terms[0];
  const termId = termParam ?? (yearParam ? undefined : defaultTerm?._id);
  const term = periods.data?.terms.find((t) => t._id === termId);
  // Closed and archived terms are history: show everything assigned there.
  const scope = showAll || (term && term.status !== 'ACIK') ? 'all' : 'active';
  const courses = useMyCourses({ termId, academicYear: yearParam ?? undefined, scope }, !!termId || !!yearParam);

  const select = (value: string) => {
    selectedYearStorage.set(value);
    if (value.startsWith('yil:')) setSearchParams({ yil: value.slice(4) });
    else setSearchParams({ donem: value });
  };
  const selectValue = yearParam ? `yil:${yearParam}` : termId ?? '';

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Dönemler', to: '/akademik-yil' }, { label: 'Derslerim' }]}
        title="Derslerim"
        description="Sorumlu veya yardımcı olarak atandığınız dersler."
        actions={
          periods.data && (
            <>
              <SelectField aria-label="Dönem" value={selectValue} onChange={(e) => select(e.target.value)} containerClassName="w-60">
                {periods.data.terms.map((t) => <option key={t._id} value={t._id}>{termName(t)} ({TERM_STATUS_LABELS[t.status]})</option>)}
                {periods.data.legacyYears.map((y) => <option key={y.year} value={`yil:${y.year}`}>{y.year} (dönemi belirlenmemiş)</option>)}
              </SelectField>
              {term?.status === 'ACIK' && (
                <label className="flex items-center gap-2 text-sm text-ink-700">
                  <input
                    type="checkbox"
                    checked={showAll}
                    onChange={(e) => setSearchParams({ ...(termId && { donem: termId }), ...(e.target.checked && { tumu: '1' }) })}
                  />
                  Pasif dersleri de göster
                </label>
              )}
            </>
          )
        }
      />

      {(periods.isLoading || courses.isLoading) && <LoadingState label="Dersler yükleniyor..." />}
      {periods.error && <ErrorState error={periods.error} onRetry={() => periods.refetch()} />}
      {courses.error && <ErrorState error={courses.error} onRetry={() => courses.refetch()} />}

      {periods.data && !termId && !yearParam && (
        <Card><EmptyState icon={<BookOpen className="size-6" />} title="Size atanmış ders bulunmuyor" description="Dersler Bölüm Başkanlığı tarafından açılır ve atanır." /></Card>
      )}
      {courses.data && courses.data.length === 0 && (
        <Card>
          <EmptyState
            icon={<BookOpen className="size-6" />}
            title="Bu dönemde aktif dersiniz bulunmuyor"
            description="Dersiniz listede yoksa bölüm başkanınızın dersi bu dönem için açması ve sizi ataması gerekir."
          />
        </Card>
      )}
      {courses.data && courses.data.length > 0 && (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {courses.data.map((course) => (
            <li key={course._id}>
              <CourseCard course={course} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
