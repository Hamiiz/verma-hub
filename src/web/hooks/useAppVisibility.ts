import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';

interface AppVisibilityResponse {
  visibleAppIds: string[];
}

export function useAppVisibility(enabled: boolean) {
  const [visibleAppIds, setVisibleAppIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const result = await api<AppVisibilityResponse>('/api/apps');
      setVisibleAppIds(result.visibleAppIds);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load.');
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return { visibleAppIds, loading, error, retry: load };
}
