import { useCallback, useState } from 'react';
import { AppShell, Card, ErrorState, Skeleton } from './components';
import { useSession } from './hooks/useSession';
import { isAdmin } from './lib/session';
import { AdminConsole } from './screens/AdminConsole';
import { HomeScreen } from './screens/HomeScreen';

export function App() {
  const { status, session, error, retry } = useSession();
  const [admin, setAdmin] = useState(false);
  const goHome = useCallback(() => setAdmin(false), []);
  const goAdmin = useCallback(() => setAdmin(true), []);

  if (status === 'loading') {
    return (
      <AppShell
        eyebrow="Department hub"
        subtitle="Checking your Telegram session."
        title="Verma Hub"
      >
        <Card compact className="vh-stack">
          <Skeleton />
          <Skeleton width="60%" />
        </Card>
      </AppShell>
    );
  }

  if (status === 'error') {
    return (
      <AppShell
        eyebrow="Department hub"
        subtitle="Telegram handles auth through telegram_id."
        title="Telegram Access"
      >
        <ErrorState body={error} onRetry={retry} title="Open In Telegram" />
      </AppShell>
    );
  }

  if (admin && isAdmin(session)) {
    return <AdminConsole onHome={goHome} session={session} />;
  }

  return <HomeScreen onAdmin={goAdmin} session={session} />;
}
