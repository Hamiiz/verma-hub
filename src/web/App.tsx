import { useCallback, useState } from 'react';
import { AppShell, Card, ErrorState, NavBar, Skeleton } from './components';
import { useSession } from './hooks/useSession';
import { COPY } from './lib/copy';
import { type AppScreen } from './lib/navigation';
import { isAdmin } from './lib/session';
import { haptic } from './lib/telegram';
import { AdminConsole } from './screens/AdminConsole';
import { FeedbackScreen } from './screens/member/FeedbackScreen';
import { HomeScreen } from './screens/HomeScreen';
import { IncentivesScreen } from './screens/member/IncentivesScreen';
import { OvertimeScreen } from './screens/member/OvertimeScreen';

export function App() {
  const { status, session, error, retry } = useSession();
  const [requested, setRequested] = useState<AppScreen>('home');

  const navigate = useCallback((screen: AppScreen) => {
    haptic('light');
    setRequested(screen);
    window.scrollTo({ top: 0 });
  }, []);
  const goHome = useCallback(() => navigate('home'), [navigate]);

  if (status === 'loading') {
    return (
      <AppShell
        eyebrow="Department hub"
        subtitle={COPY.checkingSession}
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
        subtitle={COPY.auth}
        title="Telegram Access"
      >
        <ErrorState body={error} onRetry={retry} title="Open In Telegram" />
      </AppShell>
    );
  }

  const canAdmin = isAdmin(session);
  const active: AppScreen = requested === 'admin' && !canAdmin ? 'home' : requested;

  const screen = (() => {
    if (active === 'feedback') {
      return <FeedbackScreen onHome={goHome} session={session} />;
    }
    if (active === 'overtime') {
      return <OvertimeScreen onHome={goHome} session={session} />;
    }
    if (active === 'incentives') {
      return <IncentivesScreen onHome={goHome} session={session} />;
    }
    if (active === 'admin' && canAdmin) {
      return <AdminConsole onHome={goHome} session={session} />;
    }
    return <HomeScreen onNavigate={navigate} session={session} />;
  })();

  return (
    <div className="vh-app">
      {screen}
      <NavBar active={active} canAdmin={canAdmin} onNavigate={navigate} />
    </div>
  );
}
