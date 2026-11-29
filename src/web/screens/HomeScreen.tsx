import { APP_CATALOG, isRoutableAppId, type RoutableAppId } from '../../domain/apps';
import { AppIcon, AppShell, Badge, Card, CardButton } from '../components';
import type { Session } from '../lib/api';
import { COPY } from '../lib/copy';
import { type AppScreen } from '../lib/navigation';
import { isAdmin, scopeLabel } from '../lib/session';
import { haptic } from '../lib/telegram';

interface HomeScreenProps {
  session: Session;
  visibleAppIds: readonly string[];
  onNavigate: (screen: AppScreen) => void;
}

export function HomeScreen({ session, visibleAppIds, onNavigate }: HomeScreenProps) {
  const admin = isAdmin(session);
  const modules = APP_CATALOG.filter(
    (app) => app.available && isRoutableAppId(app.id) && visibleAppIds.includes(app.id),
  ).map((app) => ({ ...app, id: app.id as RoutableAppId }));

  const navigate = (screen: AppScreen) => {
    haptic('light');
    onNavigate(screen);
  };

  return (
    <AppShell
      eyebrow="Department hub"
      scopeLabel={scopeLabel(session)}
      subtitle="One place for your department services."
      title={COPY.departmentHub}
    >
      <section className="vh-section vh-stack">
        <div className="vh-section__head">
          <h2 className="vh-section__title">Services</h2>
          <Badge>{modules.length} available</Badge>
        </div>
        <div className="vh-module-list">
          {modules.map((module) => (
            <CardButton
              className="vh-module-row"
              key={module.id}
              onClick={() => navigate(module.id)}
            >
              <span className="vh-module-row__icon" aria-hidden="true">
                <AppIcon className="vh-module-row__svg" id={module.id} />
              </span>
              <span className="vh-module-row__body">
                <span className="vh-module-row__title">{module.title}</span>
                <span className="vh-module-row__label">{module.label}</span>
                <span className="vh-module-row__description">{module.body}</span>
              </span>
              <span className="vh-module-row__tail" aria-hidden="true">
                <span className="vh-chevron" />
              </span>
            </CardButton>
          ))}
          {admin ? (
            <CardButton className="vh-module-row" onClick={() => navigate('admin')}>
              <span className="vh-module-row__icon" aria-hidden="true">
                <AppIcon className="vh-module-row__svg" id="admin" />
              </span>
              <span className="vh-module-row__body">
                <span className="vh-module-row__title">Admin Console</span>
                <span className="vh-module-row__label">Administration</span>
                <span className="vh-module-row__description">
                  Manage feedback, overtime, incentives, app visibility and roles.
                </span>
              </span>
              <span className="vh-module-row__tail" aria-hidden="true">
                <span className="vh-chevron" />
              </span>
            </CardButton>
          ) : null}
        </div>
      </section>

      <section className="vh-section">
        <Card compact>
          <div className="vh-row vh-row--between">
            <div className="vh-stack">
              <span className="vh-field__label">Account</span>
              <code className="vh-mono">{session.telegramId}</code>
            </div>
            <Badge>Verified</Badge>
          </div>
        </Card>
      </section>
    </AppShell>
  );
}
