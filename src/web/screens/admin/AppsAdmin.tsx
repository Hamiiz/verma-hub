import { useCallback, useEffect, useState } from 'react';
import {
  AppIcon,
  Badge,
  Button,
  Card,
  ErrorState,
  LoadingState,
  Toast,
} from '../../components';
import type { AppId } from '../../../domain/apps';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api } from '../../lib/api';
import { COPY } from '../../lib/copy';

interface AdminApp {
  id: AppId;
  navLabel: string;
  title: string;
  label: string;
  body: string;
  available: boolean;
  isHidden: boolean;
}

interface AppsAdminProps {
  onChanged?: () => void;
}

export function AppsAdmin({ onChanged }: AppsAdminProps) {
  const action = useAdminAction();
  const [apps, setApps] = useState<AdminApp[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ apps: AdminApp[] }>('/api/admin/apps');
      setApps(result.apps);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (app: AdminApp) =>
    action.run(async () => {
      const next = await api<AdminApp>(`/api/admin/apps/${encodeURIComponent(app.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isHidden: !app.isHidden }),
      });
      setApps((rows) => rows.map((row) => (row.id === next.id ? next : row)));
      onChanged?.();
    }, nextStatus(app.isHidden));

  if (!loaded) return <LoadingState />;

  return (
    <div className="vh-stack">
      {loadError ? (
        <ErrorState body={loadError} onRetry={() => void load()} title={COPY.loadFailed} />
      ) : null}
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">App visibility</h2>
          <Badge>{apps.filter((app) => !app.isHidden).length} shown</Badge>
        </div>
        <p className="vh-muted">Hidden apps are removed from the Home screen and navigation.</p>
        <div className="vh-module-list vh-section">
          {apps.map((app) => (
            <div className="vh-module-row" key={app.id}>
              <span className="vh-module-row__icon" aria-hidden="true">
                <AppIcon className="vh-module-row__svg" id={app.id} />
              </span>
              <span className="vh-module-row__body">
                <span className="vh-module-row__title">{app.navLabel}</span>
                <span className="vh-module-row__label">{app.label}</span>
                <span className="vh-module-row__description">{app.body}</span>
              </span>
              <span className="vh-module-row__tail">
                <Badge accent={!app.isHidden}>{app.isHidden ? 'Hidden' : 'Shown'}</Badge>
                <Button
                  loading={action.busy}
                  onClick={() => void toggle(app)}
                  variant={app.isHidden ? 'primary' : 'secondary'}
                >
                  {app.isHidden ? 'Show' : 'Hide'}
                </Button>
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function nextStatus(isHidden: boolean): string {
  return isHidden ? 'App shown.' : 'App hidden.';
}
