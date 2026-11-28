import { AppShell, Badge, Card, CardButton, Rail } from '../components';
import type { Session } from '../lib/api';
import { haptic } from '../lib/telegram';
import { COPY } from '../lib/copy';
import { isAdmin, scopeLabel } from '../lib/session';

interface HomeScreenProps {
  session: Session;
  onAdmin: () => void;
}

const modules = [
  {
    title: 'Feedback',
    label: 'Anonymous reports',
    body: 'Send a report with an anonymous alias. Admin replies stay sealed to the original chat.',
  },
  {
    title: 'Overtime',
    label: 'Event signups',
    body: 'Join open events, review your signups and follow the approval flow in the bot.',
  },
  {
    title: 'Incentives',
    label: 'Monthly record',
    body: 'Link one nameId to your Telegram account and review the monthly incentive record.',
  },
];

export function HomeScreen({ session, onAdmin }: HomeScreenProps) {
  const admin = isAdmin(session);

  return (
    <AppShell
      actions={<Badge accent>Connected</Badge>}
      eyebrow="Department hub"
      scopeLabel={scopeLabel(session)}
      subtitle="One place for feedback, overtime and incentives."
      title={COPY.departmentHub}
    >
      <Rail items={['Feedback', 'Overtime', 'Incentives', 'Telegram Auth']} />

      <section className="vh-section">
        <div className="vh-grid vh-grid--3">
          {modules.map((module) => (
            <Card className="vh-module" compact key={module.title}>
              <span className="vh-eyebrow">{module.label}</span>
              <h2 className="vh-title">{module.title}</h2>
              <p className="vh-muted">{module.body}</p>
            </Card>
          ))}
          {admin ? (
            <CardButton
              className="vh-span-3 vh-module vh-module--action"
              onClick={() => {
                haptic('light');
                onAdmin();
              }}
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
