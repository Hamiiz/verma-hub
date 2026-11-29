import { useState } from 'react';
import { AppShell, Tabs } from '../components';
import type { Session } from '../lib/api';
import { COPY } from '../lib/copy';
import { canManage, scopeLabel, SCOPES } from '../lib/session';
import { AppsAdmin } from './admin/AppsAdmin';
import { FeedbackAdmin } from './admin/FeedbackAdmin';
import { IncentiveAdmin } from './admin/IncentiveAdmin';
import { OvertimeAdmin } from './admin/OvertimeAdmin';
import { RolesAdmin } from './admin/RolesAdmin';

type AdminTab = 'feedback' | 'overtime' | 'incentives' | 'apps' | 'roles';

interface AdminConsoleProps {
  session: Session;
  onHome: () => void;
  onAppsChanged?: () => void;
}

const tabs = [
  { id: 'feedback', label: 'Feedback', scope: SCOPES.FEEDBACK_ADMIN },
  { id: 'overtime', label: 'Overtime', scope: SCOPES.OVERTIME_ADMIN },
  { id: 'incentives', label: 'Incentives', scope: SCOPES.INCENTIVE_ADMIN },
  { id: 'apps', label: 'Apps', scope: SCOPES.PLATFORM_ADMIN },
  { id: 'roles', label: 'Roles', scope: SCOPES.PLATFORM_ADMIN },
] as const;

export function AdminConsole({ session, onHome, onAppsChanged }: AdminConsoleProps) {
  const [tab, setTab] = useState<AdminTab>('feedback');
  const available = tabs.filter((item) => canManage(session, item.scope));
  const active = available.some((item) => item.id === tab) ? tab : available[0]?.id ?? 'feedback';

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
        value={active}
      />
      <section className="vh-section">
        {active === 'feedback' ? <FeedbackAdmin /> : null}
        {active === 'overtime' ? <OvertimeAdmin /> : null}
        {active === 'incentives' ? <IncentiveAdmin /> : null}
        {active === 'apps' ? <AppsAdmin onChanged={onAppsChanged} /> : null}
        {active === 'roles' ? <RolesAdmin /> : null}
      </section>
    </AppShell>
  );
}
