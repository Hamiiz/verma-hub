import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  LoadingState,
  Select,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api } from '../../lib/api';
import { COPY } from '../../lib/copy';

interface Role {
  id: number;
  telegramId: string;
  scope: string;
  isActive: boolean;
  addedBy: string | null;
  createdAt: string;
  isEnvSuperAdmin?: boolean;
}

const SCOPE_LABELS: Record<string, string> = {
  feedback: 'Feedback admin',
  incentive: 'Incentive admin',
  overtime: 'Overtime admin',
  timeoff: 'Time Off admin',
  platform_admin: 'Platform admin',
};

function scopeLabel(scope: string): string {
  const [prefix] = scope.split('.');
  return SCOPE_LABELS[prefix] ?? SCOPE_LABELS[scope] ?? scope;
}

export function RolesAdmin() {
  const action = useAdminAction();
  const [roles, setRoles] = useState<Role[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [telegramId, setTelegramId] = useState('');
  const [scope, setScope] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    try {
      const [roleRows, scopeRows] = await Promise.all([
        api<Role[]>('/api/admin/roles'),
        api<{ scopes: string[]; adminScopes?: string[] }>('/api/admin/scopes'),
      ]);
      const adminScopes = scopeRows.adminScopes ?? scopeRows.scopes;
      setRoles(roleRows);
      setScopes(adminScopes);
      setScope((current) => current || adminScopes[0] || '');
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

  if (!loaded) {
    return <LoadingState />;
  }

  return (
    <div className="vh-stack">
      <Toast message={loadError} tone="error" />
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Card>
        <h2 className="vh-section__title">Grant Scope</h2>
        <div className="vh-form-grid">
          <Field label="Telegram ID" htmlFor="role-telegram-id">
            <Input
              id="role-telegram-id"
              inputMode="numeric"
              onChange={(event) => setTelegramId(event.target.value)}
              value={telegramId}
            />
          </Field>
          <Field label="Scope" htmlFor="role-scope">
            <Select id="role-scope" onChange={(event) => setScope(event.target.value)} value={scope}>
              {scopes.map((item) => (
                <option key={item} value={item}>
                  {scopeLabel(item)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="vh-form-actions">
          <Button
            disabled={!telegramId.trim() || !scope}
            loading={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api('/api/admin/roles', {
                  method: 'POST',
                  body: JSON.stringify({ telegramId, scope }),
                });
                setTelegramId('');
                await load();
              }, 'Scope granted.')
            }
            variant="primary"
          >
            Grant Scope
          </Button>
        </div>
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Role Grants</h2>
          <Badge>{roles.filter((role) => role.isActive).length} active</Badge>
        </div>
        <DataTable
          columns={[
            { key: 'telegramId', header: 'Telegram ID', render: (row) => row.telegramId },
            { key: 'scope', header: 'Scope', render: (row) => scopeLabel(row.scope) },
            {
              key: 'state',
              header: 'State',
              render: (row) =>
                row.isEnvSuperAdmin ? (
                  <Badge accent>Environment</Badge>
                ) : row.isActive ? (
                  <Badge accent>Active</Badge>
                ) : (
                  <Badge>Revoked</Badge>
                ),
            },
            {
              key: 'revoke',
              header: 'Action',
              render: (row) =>
                row.isEnvSuperAdmin ? (
                  <span className="vh-muted">Immutable</span>
                ) : row.isActive ? (
                  <Button
                    loading={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api(
                          `/api/admin/roles/${encodeURIComponent(row.telegramId)}/${encodeURIComponent(row.scope)}`,
                          { method: 'DELETE' },
                        );
                        await load();
                      }, 'Scope revoked.')
                    }
                    variant="danger"
                  >
                    Revoke
                  </Button>
                ) : (
                  <span className="vh-muted">—</span>
                ),
            },
          ]}
          emptyTitle="No role grants"
          getRowKey={(row) => `${row.telegramId}-${row.scope}`}
          rows={roles}
        />
      </Card>
    </div>
  );
}
