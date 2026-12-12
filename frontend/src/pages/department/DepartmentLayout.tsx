import { useEffect, useState } from 'react';
import { Outlet, useOutletContext } from 'react-router-dom';
import { ManagementSideNav } from '../../components/layout/ManagementNav';
import { useAuth } from '../../context/AuthContext';
import { SelectField } from '../../components/ui/FormControls';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/States';
import { useDepartments } from '../../services/adminService';
import type { Department } from '../../types';

const STORAGE_KEY = 'sds_department';

/** The department management area works on one department at a time (heads of several departments can switch). */
export function DepartmentLayout() {
  const { user } = useAuth();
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

  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      <ManagementSideNav
        user={user}
        top={
          data && data.length > 1 ? (
            <SelectField aria-label="Bölüm" value={selected} onChange={(e) => setSelected(e.target.value)} containerClassName="mb-3">
              {data.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </SelectField>
          ) : null
        }
      />
      <section className="min-w-0 flex-1">
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => refetch()} />}
        {data && data.length === 0 && (
          <EmptyState title="Bölüm başkanlığı ataması bulunamadı" description="Dekanlık tarafından atandığınız bir bölüm yok." />
        )}
        {department && <Outlet context={{ department } satisfies DepartmentContext} />}
      </section>
    </div>
  );
}

export interface DepartmentContext {
  department: Department;
}

export const useDepartmentContext = () => useOutletContext<DepartmentContext>();

export const departmentCrumbs = (department: Department, label: string) => [{ label: `Bölüm Yönetimi · ${department.name}`, to: '/bolum' }, { label }];
