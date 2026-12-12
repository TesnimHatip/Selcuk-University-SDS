import { useEffect, useState } from 'react';
import { Outlet, useOutletContext } from 'react-router-dom';
import { Card } from '../../components/ui/Card';
import { SelectField } from '../../components/ui/FormControls';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useDepartments } from '../../services/adminService';
import type { Department } from '../../types';

const STORAGE_KEY = 'sds_department';

/** The department area works on one department at a time; heads of several departments can switch. */
export function DepartmentLayout() {
  const { data, isLoading, error, refetch } = useDepartments();
  const [selected, setSelected] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (data && data.length > 0 && !data.some((d) => d._id === selected)) setSelected(data[0]._id);
  }, [data, selected]);
  useEffect(() => {
    try {
      if (selected) localStorage.setItem(STORAGE_KEY, selected);
    } catch {
      /* storage unavailable */
    }
  }, [selected]);

  const department = data?.find((d) => d._id === selected) ?? null;

  if (isLoading) return <LoadingState />;
  if (error) return <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>;
  if (!data?.length) return <Card><EmptyState title="Bölüm başkanlığı ataması bulunamadı" description="Dekanlık sizi bir bölüme başkan olarak atadığında bu alan açılır." /></Card>;
  return (
    <>
      {data.length > 1 && (
        <SelectField label="Çalışılan bölüm" value={selected} onChange={(e) => setSelected(e.target.value)} containerClassName="mb-5 max-w-sm">
          {data.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
        </SelectField>
      )}
      {department && <Outlet context={{ department } satisfies DepartmentContext} />}
    </>
  );
}

export interface DepartmentContext {
  department: Department;
}

export const useDepartmentContext = () => useOutletContext<DepartmentContext>();
