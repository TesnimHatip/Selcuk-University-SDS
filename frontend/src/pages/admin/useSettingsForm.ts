import { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage, getFieldErrors } from '../../lib/api';
import { adminService, useAdminMutation, useSystemSettings } from '../../services/adminService';
import type { SystemSettings } from '../../types';

/**
 * Shared state for the settings pages: loads settings, keeps a local draft of
 * one section and saves only that section.
 */
export function useSettingsForm<K extends keyof SystemSettings>(pick: (s: SystemSettings) => Pick<SystemSettings, K>) {
  const toast = useToast();
  const query = useSystemSettings();
  const [draft, setDraft] = useState<Pick<SystemSettings, K> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mutation = useAdminMutation(adminService.updateSettings);

  useEffect(() => {
    if (query.data && !draft) setDraft(structuredClone(pick(query.data)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data]);

  const save = async () => {
    if (!draft) return;
    setErrors({});
    try {
      const saved = await mutation.mutateAsync(draft);
      setDraft(structuredClone(pick(saved)));
      toast.success('Ayarlar kaydedildi.');
    } catch (error) {
      setErrors(getFieldErrors(error));
      toast.error('Ayarlar kaydedilemedi.', getErrorMessage(error));
    }
  };

  const reset = () => query.data && setDraft(structuredClone(pick(query.data)));
  const dirty = !!draft && !!query.data && JSON.stringify(draft) !== JSON.stringify(pick(query.data));

  return { query, draft, setDraft, errors, save, reset, dirty, saving: mutation.isPending };
}
