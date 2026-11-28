import { AppShell } from '../components';
import type { Session } from '../lib/api';
import { scopeLabel } from '../lib/session';

interface AdminConsoleProps {
  session: Session;
  onHome: () => void;
}

export function AdminConsole({ session, onHome }: AdminConsoleProps) {
  return (
    <AppShell
      eyebrow="Administration"
      onHome={onHome}
      scopeLabel={scopeLabel(session)}
      showBack
      subtitle="Manage the three department services and platform roles."
      title="Admin Console"
    >
      <p className="vh-muted">Loading admin actions.</p>
    </AppShell>
  );
}
