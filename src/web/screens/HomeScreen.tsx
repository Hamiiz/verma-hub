import { AppShell, Badge, Card, CardButton } from '../components';
import type { Session } from '../lib/api';
import { COPY } from '../lib/copy';
import { type AppScreen } from '../lib/navigation';
import { isAdmin, scopeLabel } from '../lib/session';
import { haptic } from '../lib/telegram';

interface HomeScreenProps {
  session: Session;
  onNavigate: (screen: AppScreen) => void;
}

const modules = [
  {
    id: 'feedback' as const,
    title: 'Feedback',
    label: 'Anonymous reports',
    body: 'Submit a report, choose an alias and follow replies without exposing your identity.',
  },
  {
    id: 'overtime' as const,
    title: 'Overtime',
    label: 'Event signups',
    body: 'Browse open events, review your signups and check your agent status.',
  },
  {
    id: 'incentives' as const,
    title: 'Incentives',
    label: 'Monthly record',
    body: 'Link one nameId to Telegram and review the monthly incentive record.',
  },
];

export function HomeScreen({ session, onNavigate }: HomeScreenProps) {
  const admin = isAdmin(session);
  const navigate = (screen: AppScreen) => {
    haptic('light');
    onNavigate(screen);
  };

  return (
    <AppShell
      actions={<Badge accent>Connected</Badge>}
      eyebrow="Department hub"
      scopeLabel={scopeLabel(session)}
      subtitle="One place for feedback, overtime and incentives."
      title={COPY.departmentHub}
    >
      <section className="vh-section">
        <div className="vh-grid vh-grid--3">
          {modules.map((module) => (
            <CardButton
              className="vh-module"
              key={module.id}
              onClick={() => navigate(module.id)}
            >
              <span className="vh-eyebrow">{module.label}</span>
              <span className="vh-title">{module.title}</span>
              <span className="vh-muted">{module.body}</span>
              <span className="vh-accent">Open</span>
            </CardButton>
          ))}
          {admin ? (
            <CardButton
              className="vh-span-3 vh-module vh-module--action"
              onClick={() => navigate('admin')}
            >
              <span className="vh-eyebrow">Administration</span>
              <span className="vh-title">Open Admin Console</span>
              <span className="vh-muted">Manage feedback, overtime, incentives and roles.</span>
            </CardButton>
          ) : null}
        </div>
      </section>

      <section className="vh-section">
        <Card compact>
          <div className="vh-row vh-row--between">
            <div>
              <div className="vh-title">Telegram session</div>
              <p className="vh-muted">Telegram handles auth through telegram_id.</p>
            </div>
            <div className="vh-row">
              <span aria-hidden="true" className="vh-live-dot" />
              <Badge>Verified</Badge>
            </div>
          </div>
          <div className="vh-stack vh-module__session">
            <span className="vh-field__label">Telegram ID</span>
            <code className="vh-mono">{session.telegramId}</code>
          </div>
        </Card>
      </section>
    </AppShell>
  );
}
