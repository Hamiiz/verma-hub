import { useCallback, useEffect, useState } from 'react';
import { signIn, type Session } from '../lib/api';
import { COPY } from '../lib/copy';
import { setupTelegram } from '../lib/telegram';

export type SessionState =
  | { status: 'loading'; session: null; error: null }
  | { status: 'ready'; session: Session; error: null }
  | { status: 'error'; session: null; error: string };

export function useSession() {
  const [state, setState] = useState<SessionState>({
    status: 'loading',
    session: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading', session: null, error: null });

    const webApp = setupTelegram();
    if (!webApp?.initData) {
      setState({ status: 'error', session: null, error: COPY.telegramRequired });
      return () => {
        active = false;
      };
    }

    signIn(webApp.initData)
      .then((session) => {
        if (active) setState({ status: 'ready', session, error: null });
      })
      .catch((error: Error) => {
        if (active) setState({ status: 'error', session: null, error: error.message });
      });

    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  return { ...state, retry };
}
