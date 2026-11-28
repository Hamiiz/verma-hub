import { useCallback, useState } from 'react';
import { ApiError } from '../lib/api';

export interface AdminActionState {
  busy: boolean;
  message: string;
  error: string;
}

export function useAdminAction() {
  const [state, setState] = useState<AdminActionState>({
    busy: false,
    message: '',
    error: '',
  });

  const run = useCallback(
    async (task: () => Promise<unknown>, successMessage: string) => {
      setState({ busy: true, message: '', error: '' });
      try {
        await task();
        setState({ busy: false, message: successMessage, error: '' });
        return true;
      } catch (error) {
        const message = error instanceof ApiError || error instanceof Error ? error.message : "That didn't work.";
        setState({ busy: false, message: '', error: message });
        return false;
      }
    },
    [],
  );

  const clear = useCallback(() => setState({ busy: false, message: '', error: '' }), []);
  return { ...state, run, clear };
}
