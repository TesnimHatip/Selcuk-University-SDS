import { CalendarDays, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { selectedYearStorage } from '../../lib/academicYear';
import { cn } from '../../lib/cn';
import { SEASON_LABELS, TERM_STATUS_LABELS, TERM_STATUS_TONE } from '../../lib/roles';
import { usePeriods } from '../../services/courseService';

/** "Dönemler": academic terms in which the person teaches, plus legacy (unmapped) academic years. */
export function AcademicYearPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = usePeriods();
  const lastSelected = selectedYearStorage.get();

  const go = (key: string, query: string) => {
    selectedYearStorage.set(key);
    navigate(`/dersler?${query}`);
  };

  const empty = data && data.terms.length === 0 && data.legacyYears.length === 0;

  return (
    <>
      <PageHeader
        eyebrow={user ? `Hoş geldiniz, ${user.name} ${user.surname}` : undefined}
        title="Dönemler"
        description="Bir dönem seçin. Sınav işlemleri yalnızca açık dönemlerde yapılır."
      />

      {isLoading && <LoadingState label="Dönemler yükleniyor..." />}
      {error && <ErrorState error={error} onRetry={() => refetch()} />}
      {empty && (
        <EmptyState
          icon={<CalendarDays className="size-6" />}
          title="Size atanmış ders bulunmuyor"
          description="Dersler Bölüm Başkanlığı tarafından açılır ve atanır."
        />
      )}

      {data && data.terms.length > 0 && (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.terms.map((t) => {
            const open = t.status === 'ACIK';
            return (
              <li key={t._id}>
                <button type="button" onClick={() => go(t._id, `donem=${t._id}`)} className="group block w-full text-left">
                  <Card className={cn('flex items-center gap-4 p-5 transition-all group-hover:-translate-y-0.5 group-hover:border-gold-500 group-hover:shadow-raised', open && 'border-gold-400')}>
                    <span className={cn('flex size-12 shrink-0 items-center justify-center rounded-xl', open ? 'bg-gold-500 text-ink' : 'bg-page text-ink-700')}>
                      <CalendarDays className="size-6" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-lg font-semibold text-ink">{t.academicYear}</span>
                        <Badge tone={TERM_STATUS_TONE[t.status]}>{TERM_STATUS_LABELS[t.status]}</Badge>
                        {t._id === lastSelected && !open && <Badge>Son seçilen</Badge>}
                      </span>
                      <span className="mt-0.5 block text-sm text-muted">
                        {SEASON_LABELS[t.season]} · {t.totalCount > 0 ? `${t.totalCount} ders` : 'Henüz ders yok'}
                      </span>
                    </span>
                    <ChevronRight className="size-5 text-subtle transition-colors group-hover:text-ink" />
                  </Card>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {data && data.legacyYears.length > 0 && (
        <>
          <h2 className="mt-10 mb-3 text-sm font-semibold text-ink">Dönemi belirlenmemiş eski kayıtlar</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.legacyYears.map(({ year, courseCount }) => (
              <li key={year}>
                <button type="button" onClick={() => go(year, `yil=${encodeURIComponent(year)}`)} className="group block w-full text-left">
                  <Card className="flex items-center gap-4 p-5 transition-all group-hover:border-gold-500">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-page text-ink-700"><CalendarDays className="size-6" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="text-lg font-semibold text-ink">{year}</span>
                      <span className="mt-0.5 block text-sm text-muted">{courseCount} ders · Dekanlık eşleştirmesi bekliyor</span>
                    </span>
                    <ChevronRight className="size-5 text-subtle" />
                  </Card>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
