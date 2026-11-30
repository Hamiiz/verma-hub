import { useCallback, useState } from 'react';
import { AppShell, Card, ErrorState, NavBar, Skeleton } from './components';
import { useAppVisibility } from './hooks/useAppVisibility';
import { useSession } from './hooks/useSession';
import { COPY } from './lib/copy';
import { isAppScreen, type AppScreen } from './lib/navigation';
import { isAdmin } from './lib/session';
import { haptic } from './lib/telegram';
import { AdminConsole } from './screens/AdminConsole';
import { FeedbackScreen } from './screens/member/FeedbackScreen';
import { HomeScreen } from './screens/HomeScreen';
import { IncentivesScreen } from './screens/member/IncentivesScreen';
import { OvertimeScreen } from './screens/member/OvertimeScreen';
import { TimeOffScreen } from './screens/member/TimeOffScreen';

function initialScreen(): AppScreen {
  if (typeof window === 'undefined') return 'home';
  const requested = new URLSearchParams(window.location.search).get('screen');
  return requested && isAppScreen(requested) ? requested : 'home';
}

export function App() {
  const { status, session, error, retry } = useSession();
  const visibility = useAppVisibility(status === 'ready');
  const [requested, setRequested] = useState<AppScreen>(initialScreen);

  const navigate = useCallback((screen: AppScreen) => {
    haptic('light');
    setRequested(screen);
    window.scrollTo({ top: 0 });
  }, []);
  const goHome = useCallback(() => navigate('home'), [navigate]);

  if (status === 'loading') {
    return (
      <AppShell eyebrow="Department hub" subtitle={COPY.checkingSession} title="Verma Hub">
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
        subtitle={COPY.telegramRequired}
        title="Telegram Access"
      >
        <ErrorState body={error} onRetry={retry} title="Open In Telegram" />
      </AppShell>
    );
  }

  if (visibility.loading) {
    return (
      <AppShell eyebrow="Department hub" subtitle={COPY.loading} title="Verma Hub">
        <Card compact className="vh-stack">
          <Skeleton />
          <Skeleton width="60%" />
        </Card>
      </AppShell>
    );
  }

  if (visibility.error) {
    return (
      <AppShell eyebrow="Department hub" title="Verma Hub">
        <ErrorState
          body={visibility.error}
          onRetry={() => void visibility.retry()}
          title={COPY.loadFailed}
        />
      </AppShell>
    );
  }

  const canAdmin = isAdmin(session);
  const hiddenRequested =
    requested !== 'home' && requested !== 'admin' && !visibility.visibleAppIds.includes(requested);
  const active: AppScreen =
    (requested === 'admin' && !canAdmin) || hiddenRequested ? 'home' : requested;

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
    if (active === 'timeoff') {
      return <TimeOffScreen onHome={goHome} />;
    }
    if (active === 'admin' && canAdmin) {
      return (
        <AdminConsole
          onAppsChanged={() => void visibility.retry()}
          onHome={goHome}
          session={session}
        />
      );
    }
    return (
      <HomeScreen
        onNavigate={navigate}
        session={session}
        visibleAppIds={visibility.visibleAppIds}
      />
    );
  })();

  return (
    <div className="vh-app">
      {screen}
      <NavBar
        active={active}
        canAdmin={canAdmin}
        onNavigate={navigate}
        visibleAppIds={visibility.visibleAppIds}
      />
    </div>
  );
}
