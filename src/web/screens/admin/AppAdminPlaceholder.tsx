import { Card } from '../../components';

interface AppAdminPlaceholderProps {
  appName: string;
}

/**
 * Time Off and Overtime admin scopes exist before their web workspaces do.
 * Rendering an explicit placeholder keeps a scope-only admin from falling
 * through to another app's admin screen.
 */
export function AppAdminPlaceholder({ appName }: AppAdminPlaceholderProps) {
  return (
    <Card>
      <div className="vh-section__head">
        <h2 className="vh-section__title">{appName} administration</h2>
      </div>
      <p className="vh-muted">
        {appName} admin tools are not in the web console yet. Use this module's bot commands while
        the workspace is being built.
      </p>
    </Card>
  );
}
