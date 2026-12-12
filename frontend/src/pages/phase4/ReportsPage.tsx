import { useQuery } from '@tanstack/react-query';
import { Eye } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { PageHeader } from '../../components/ui/PageHeader';
import { ErrorState, LoadingState } from '../../components/ui/States';
import { useAuth } from '../../context/AuthContext';
import { examLabel } from '../../lib/exams';
import { formatDateTime } from '../../lib/format';
import { isDean } from '../../lib/roles';
import { useDepartments, useFaculties, useTerms } from '../../services/adminService';
import { courseService } from '../../services/courseService';
import { p4 } from '../../services/phase4Service';
import type { ReportModel, ReportScope, ReportType } from '../../types/phase4';
import { ReportButtons, ReportPreview } from './common';

const TYPES: { type: ReportType; label: string; scope: 'exam' | 'course' | 'department' | 'faculty' }[] = [
  { type: 'SINAV_BASARI', label: 'Sınav Başarı Raporu', scope: 'exam' },
  { type: 'OGRENCI_PERFORMANS', label: 'Öğrenci Performans Raporu', scope: 'exam' },
  { type: 'SORU_ANALIZ', label: 'Soru Bazlı Analiz Raporu', scope: 'exam' },
  { type: 'OGRENME_CIKTISI', label: 'Öğrenme Çıktısı Raporu', scope: 'exam' },
  { type: 'DONEM_DEGERLENDIRME', label: 'Dönem Değerlendirme Raporu', scope: 'course' },
  { type: 'IYILESTIRME', label: 'İyileştirme Raporu', scope: 'course' },
  { type: 'MUDEK', label: 'MÜDEK Değerlendirme Raporu', scope: 'course' },
  { type: 'BOLUM', label: 'Bölüm Raporu', scope: 'department' },
  { type: 'FAKULTE', label: 'Fakülte Raporu', scope: 'faculty' },
];

/** /raporlar — every report type: preview (same model as the files) + PDF / Excel / Word + archive. */
export function ReportsPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [type, setType] = useState<ReportType>('SINAV_BASARI');
  const [courseId, setCourseId] = useState(params.get('courseId') ?? '');
  const [examId, setExamId] = useState(params.get('examId') ?? '');
  const [departmentId, setDepartmentId] = useState('');
  const [facultyId, setFacultyId] = useState('');
  const [termId, setTermId] = useState('');
  const [anonymize, setAnonymize] = useState(false);
  const [model, setModel] = useState<ReportModel | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const def = TYPES.find((t) => t.type === type)!;

  const courses = useQuery({ queryKey: ['courses', 'list', 'all-reports'], queryFn: () => courseService.list({ scope: 'all' }) });
  const detail = useQuery({ queryKey: ['courses', 'detail', courseId], queryFn: () => courseService.get(courseId), enabled: !!courseId });
  const departments = useDepartments();
  const faculties = useFaculties();
  const terms = useTerms();
  const archived = useQuery({
    queryKey: ['reports', 'archive', courseId, departmentId],
    queryFn: () => p4.archivedReports(courseId ? { courseId } : { departmentId }),
    enabled: !!courseId || !!departmentId,
  });

  const scope: ReportScope =
    def.scope === 'exam' ? { examId, anonymize } : def.scope === 'course' ? { courseId, anonymize } : def.scope === 'department' ? { departmentId, termId: termId || undefined } : { facultyId, termId: termId || undefined };
  const ready = def.scope === 'exam' ? !!examId : def.scope === 'course' ? !!courseId : def.scope === 'department' ? !!departmentId : !!facultyId;

  const preview = async () => {
    setLoading(true);
    setError(null);
    try {
      setModel(await p4.reportModel(type, scope));
    } catch (e) {
      setModel(null);
      setError(e);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PageHeader title="Raporlar" description="PDF, Excel ve Word dosyaları önizlemeyle aynı değerleri içerir." />
      <Card>
        <CardBody className="grid gap-4 md:grid-cols-3">
          <SelectField label="Rapor türü" value={type} onChange={(e) => { setType(e.target.value as ReportType); setModel(null); }}>
            {TYPES.filter((t) => t.scope !== 'faculty' || isDean(user)).map((t) => <option key={t.type} value={t.type}>{t.label}</option>)}
          </SelectField>
          {(def.scope === 'exam' || def.scope === 'course') && (
            <SelectField label="Ders" value={courseId} onChange={(e) => { setCourseId(e.target.value); setExamId(''); setModel(null); }}>
              <option value="">Seçin</option>
              {courses.data?.map((c) => <option key={c._id} value={c._id}>{c.courseCode} — {c.courseName} ({c.term ? `${c.term.academicYear} ${c.term.season === 'GUZ' ? 'Güz' : 'Bahar'}` : c.academicYear})</option>)}
            </SelectField>
          )}
          {def.scope === 'exam' && (
            <SelectField label="Sınav" value={examId} onChange={(e) => { setExamId(e.target.value); setModel(null); }} disabled={!courseId}>
              <option value="">Seçin</option>
              {detail.data?.exams.map((x) => <option key={x._id} value={x._id}>{examLabel(x)} {x.status === 'COMPLETED' ? '' : '(tamamlanmadı)'}</option>)}
            </SelectField>
          )}
          {def.scope === 'department' && (
            <SelectField label="Bölüm" value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setModel(null); }}>
              <option value="">Seçin</option>
              {departments.data?.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </SelectField>
          )}
          {def.scope === 'faculty' && (
            <SelectField label="Fakülte" value={facultyId} onChange={(e) => { setFacultyId(e.target.value); setModel(null); }}>
              <option value="">Seçin</option>
              {faculties.data?.map((f) => <option key={f._id} value={f._id}>{f.name}</option>)}
            </SelectField>
          )}
          {(def.scope === 'department' || def.scope === 'faculty') && (
            <SelectField label="Dönem" value={termId} onChange={(e) => { setTermId(e.target.value); setModel(null); }}>
              <option value="">Tüm dönemler</option>
              {terms.data?.terms.map((t) => <option key={t._id} value={t._id}>{t.academicYear} {t.season === 'GUZ' ? 'Güz' : 'Bahar'}</option>)}
            </SelectField>
          )}
          {(def.scope === 'exam' || def.scope === 'course') && (
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={anonymize} onChange={(e) => { setAnonymize(e.target.checked); setModel(null); }} />
              Öğrenci kimliklerini gizle (anonim rapor)
            </label>
          )}
        </CardBody>
        <CardBody className="flex flex-wrap items-center justify-between gap-3 border-t border-line">
          <Button variant="dark" icon={<Eye className="size-4" />} disabled={!ready} loading={loading} onClick={preview}>Önizle</Button>
          {ready && <ReportButtons type={type} scope={scope} />}
        </CardBody>
      </Card>
      <div className="mt-5">
        {loading && <LoadingState label="Rapor hazırlanıyor..." />}
        {!!error && <Card><ErrorState title="Rapor hazırlanamadı" error={error} /></Card>}
        {model && <ReportPreview model={model} />}
      </div>
      {!!archived.data?.length && (
        <Card className="mt-5">
          <CardHeader title="Arşivlenmiş raporlar" description="Arşivdeki rapor, onaylandığı andaki değerlerle indirilir." />
          <CardBody className="space-y-2">
            {archived.data.map((a) => (
              <div key={a._id} className="flex flex-wrap items-center gap-3 border-b border-line/60 pb-2 text-sm">
                <span className="font-medium text-ink">{a.title}</span>
                <span className="text-muted">{a.approvedByName} · {formatDateTime(a.createdAt)}{a.anonymized ? ' · anonim' : ''}{a.note ? ` · ${a.note}` : ''}</span>
                <span className="ml-auto flex gap-1">
                  {(['pdf', 'xlsx', 'docx'] as const).map((f) => <Button key={f} size="sm" variant="ghost" onClick={() => p4.archivedDownload(a._id, f)}>{f.toUpperCase()}</Button>)}
                </span>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </>
  );
}
