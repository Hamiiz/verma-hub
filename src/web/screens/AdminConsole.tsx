import { useState } from 'react';
import { AppShell, EmptyState, Tabs } from '../components';
import type { Session } from '../lib/api';
import { COPY } from '../lib/copy';
import { canManage, scopeLabel, SCOPES } from '../lib/session';
import { AppAdminPlaceholder } from './admin/AppAdminPlaceholder';
import { AppsAdmin } from './admin/AppsAdmin';
import { FeedbackAdmin } from './admin/FeedbackAdmin';
import { IncentiveAdmin } from './admin/IncentiveAdmin';
import { OvertimeAdmin } from './admin/OvertimeAdmin';
import { RolesAdmin } from './admin/RolesAdmin';
import { SentryAdmin } from './admin/SentryAdmin';

type AdminTab = 'feedback' | 'incentives' | 'overtime' | 'timeoff' | 'apps' | 'roles' | 'sentry';

interface AdminConsoleProps {
  session: Session;
  onHome: () => void;
  onAppsChanged?: () => void;
}

const tabs = [
  { id: 'feedback', label: 'Feedback', scope: SCOPES.FEEDBACK_ADMIN },
  { id: 'incentives', label: 'Incentives', scope: SCOPES.INCENTIVE_ADMIN },
  { id: 'overtime', label: 'Overtime', scope: SCOPES.OVERTIME_ADMIN },
  { id: 'timeoff', label: 'Time Off', scope: SCOPES.TIMEOFF_ADMIN },
  { id: 'apps', label: 'Apps', scope: SCOPES.PLATFORM_ADMIN },
  { id: 'roles', label: 'Roles', scope: SCOPES.PLATFORM_ADMIN },
  { id: 'sentry', label: 'Sentry', scope: SCOPES.PLATFORM_ADMIN },
] as const;

export function AdminConsole({ session, onHome, onAppsChanged }: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('feedback');
  const available = tabs.filter((item) => canManage(session, item.scope));
  const active: AdminTab | undefined = available.some((item) => item.id === tab)
    ? tab
    : available[0]?.id;

  return (
    <AppShell
      eyebrow="Administration"
      onHome={onHome}
      scopeLabel={scopeLabel(session)}
      showBack
      subtitle="Manage department services, app visibility and platform roles."
      title={COPY.adminConsole}
    >
      <Tabs
        items={available.map((item) => ({ id: item.id, label: item.label }))}
        label="Admin sections"
        onChange={(value) => setTab(value as AdminTab)}
        value={active ?? ''}
      />
      <section className="vh-section">
        {!active ? (
          <EmptyState
            body="Ask a platform admin to grant the matching app admin scope."
            title="No admin sections"
          />
        ) : null}
        {active === 'feedback' ? <FeedbackAdmin /> : null}
        {active === 'incentives' ? <IncentiveAdmin /> : null}
        {active === 'overtime' ? <OvertimeAdmin /> : null}
        {active === 'timeoff' ? <AppAdminPlaceholder appName="Time Off" /> : null}
        {active === 'apps' ? <AppsAdmin onChanged={onAppsChanged} /> : null}
        {active === 'roles' ? <RolesAdmin /> : null}
        {active === 'sentry' ? <SentryAdmin /> : null}
      </section>
    </AppShell>
  );
}
