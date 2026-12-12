import { useCallback, useEffect, useState } from 'react';
import {
  AppShell,
  Badge,
  Button,
  Card,
  DataTable,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Tabs,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { ApiError, api } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { telegramWebApp } from '../../lib/telegram';
import { hasScope, SCOPES } from '../../lib/session';
import type { Session } from '../../lib/api';

interface Profile {
  nameId: string;
  fullName: string;
  isLinked: boolean;
  linkedAt: string | null;
  username: string | null;
}

interface CurrentIncentive {
  month: string;
  amount: number;
  currency: string;
}

interface HistoryRow {
  id: number;
  month: string;
  amount: number;
  currency: string;
  createdAt: string;
}

interface Alias {
  id: number;
  alias: string;
}

interface LookupRow {
  nameId: string;
  fullName: string;
  isArchived?: boolean;
}

interface LookupResult {
  exact: LookupRow[];
  suggestions: LookupRow[];
}

type IncentiveTab = 'record' | 'link' | 'aliases';

interface IncentivesScreenProps {
  session: Session;
  onHome: () => void;
}

const formatAmount = (amount: number, currency: string) =>
  `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;

export function IncentivesScreen({ session, onHome }: IncentivesScreenProps) {
  const action = useAdminAction();
  const [tab, setTab] = useState<IncentiveTab>('record');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [current, setCurrent] = useState<CurrentIncentive | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [nameId, setNameId] = useState('');
  const [selectedNameId, setSelectedNameId] = useState('');
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [newAlias, setNewAlias] = useState('');
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [confirmChange, setConfirmChange] = useState(false);

  const load = useCallback(async () => {
    try {
      const nextProfile = await api<Profile>('/api/incentives/me');
      const [nextCurrent, nextHistory, nextAliases] = await Promise.all([
        api<CurrentIncentive | null>('/api/incentives/current'),
        api<HistoryRow[]>('/api/incentives/history?months=12'),
        api<{ aliases: Alias[] }>('/api/incentives/me/aliases'),
      ]);
      setProfile(nextProfile);
      setCurrent(nextCurrent);
      setHistory(nextHistory);
      setAliases(nextAliases.aliases);
      setLoadError('');
      setTab((value) => (value === 'link' ? 'record' : value));
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        setProfile(null);
        setCurrent(null);
        setHistory([]);
        setAliases([]);
        setLoadError('');
        setTab('link');
      } else {
        setLoadError(error instanceof Error ? error.message : COPY.error);
      }
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runLookup = () =>
    action.run(async () => {
      const result = await api<LookupResult>(
        `/api/incentives/lookup?nameId=${encodeURIComponent(nameId.trim())}`,
      );
      setLookup(result);
      setSelectedNameId('');
    }, 'Matches ready.');

  const runLink = () =>
    action.run(async () => {
      const user = telegramWebApp()?.initDataUnsafe.user;
      await api('/api/incentives/link', {
        method: 'POST',
        body: JSON.stringify({
          nameId: selectedNameId,
          username: user?.username ?? null,
          firstName: user?.first_name,
          lastName: user?.last_name,
        }),
      });
      setLookup(null);
      setNameId('');
      setSelectedNameId('');
      setConfirmChange(false);
      await load();
    }, profile ? 'Name ID changed.' : 'Name ID linked.');

  const runUnlink = () =>
    action.run(async () => {
      await api('/api/incentives/me/unlink', { method: 'POST' });
      setConfirmUnlink(false);
      setNameId('');
      setSelectedNameId('');
      setLookup(null);
      await load();
    }, 'Name ID unlinked.');

  const runAlias = () =>
    action.run(async () => {
      await api('/api/incentives/me/alias', {
        method: 'POST',
        body: JSON.stringify({ alias: newAlias.trim() }),
      });
      setNewAlias('');
      await load();
    }, 'Alias saved.');

  const suggestions = lookup?.exact.length
    ? lookup.exact
    : lookup?.suggestions ?? [];
  const canUnlink = hasScope(session, SCOPES.INCENTIVE_ADMIN);

  if (!loaded) {
    return (
      <AppShell
        eyebrow="Incentives"
        subtitle="Review the monthly record and control the Telegram link."
        title="Incentives"
      >
        <LoadingState />
      </AppShell>
    );
  }

  return (
    <AppShell
      eyebrow="Incentives"
      subtitle="Review the monthly record and control the Telegram link."
      title="Incentives"
    >
      {loadError ? (
        <ErrorState
          body={loadError}
          onRetry={() => void load()}
          title={COPY.loadFailed}
        />
      ) : null}
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Tabs
        items={
          profile
            ? [
                { id: 'record', label: 'Record' },
                { id: 'link', label: 'Link' },
                { id: 'aliases', label: 'Aliases' },
              ]
            : [{ id: 'link', label: 'Link' }]
        }
        label="Incentive sections"
        onChange={(value) => setTab(value as IncentiveTab)}
        value={profile ? tab : 'link'}
      />

      {tab === 'record' && profile ? (
        <section className="vh-section vh-stack">
          <div className="vh-grid vh-grid--3">
            <Card compact className="vh-metric">
              <span className="vh-metric__value">{profile.nameId}</span>
              <span className="vh-metric__label">Name ID</span>
            </Card>
            <Card compact className="vh-metric">
              <span className="vh-metric__value">{profile.fullName}</span>
              <span className="vh-metric__label">Full name</span>
            </Card>
            <Card compact className="vh-metric">
              <span className="vh-metric__value">
                {current ? formatAmount(current.amount, current.currency) : 'No record'}
              </span>
              <span className="vh-metric__label">{current?.month ?? 'Latest month'}</span>
            </Card>
          </div>

          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Monthly history</h2>
              <Badge>{history.length} months</Badge>
            </div>
            <DataTable
              columns={[
                { key: 'month', header: 'Month', render: (row) => row.month },
                {
                  key: 'amount',
                  header: 'Amount',
                  render: (row) => formatAmount(row.amount, row.currency),
                },
                {
                  key: 'recorded',
                  header: 'Recorded',
                  render: (row) => new Date(row.createdAt).toLocaleDateString(),
                },
              ]}
              emptyTitle="No incentive rows yet"
              getRowKey={(row) => row.id}
              rows={history}
            />
          </Card>
        </section>
      ) : null}

      {tab === 'link' ? (
        <Card className="vh-section">
          <div className="vh-section__head">
            <h2 className="vh-section__title">{profile ? 'Change Name ID' : 'Link Telegram'}</h2>
            {profile ? <Badge accent>Linked</Badge> : <Badge>Not linked</Badge>}
          </div>
          <p className="vh-muted">
            {profile
              ? `This Telegram account is linked to ${profile.nameId} (${profile.fullName}). You can change the linked record here.`
              : 'Choose the employee record that belongs to this Telegram account.'}
            {' '}Each Name ID can link to one Telegram account.
          </p>
          <div className="vh-row vh-section">
            <span className="vh-field__label">Telegram ID</span>
            <code className="vh-mono">{session.telegramId}</code>
          </div>
          <div className="vh-inline-form vh-section">
            <Field
              hint="Search by nameId or full name."
              htmlFor="incentive-name-id"
              label="Name ID"
            >
              <Input
                id="incentive-name-id"
                onChange={(event) => {
                  setNameId(event.target.value);
                  setSelectedNameId('');
                  setLookup(null);
                }}
                value={nameId}
              />
            </Field>
            <Button
              disabled={nameId.trim().length < 2}
              loading={action.busy}
              onClick={() => void runLookup()}
            >
              Find Matches
            </Button>
            <Button
              disabled={!selectedNameId || selectedNameId === profile?.nameId}
              loading={action.busy}
              onClick={() => profile ? setConfirmChange(true) : void runLink()}
              variant="primary"
            >
              {profile ? 'Change Name ID' : 'Link'}
            </Button>
          </div>
          {lookup ? (
            <div className="vh-section">
              <span className="vh-field__label">Matches</span>
              {suggestions.length ? (
                <div className="vh-row vh-section">
                  {suggestions.map((row) => (
                    <Button
                      key={`${row.nameId}-${row.fullName}`}
                      onClick={() => {
                        setNameId(row.nameId);
                        setSelectedNameId(row.nameId);
                        setLookup(null);
                      }}
                      variant={selectedNameId === row.nameId ? 'primary' : 'ghost'}
                    >
                      {row.nameId} · {row.fullName}
                    </Button>
                  ))}
                </div>
              ) : (
                <p className="vh-muted">No matches found.</p>
              )}
              {!selectedNameId ? (
                <p className="vh-muted">
                  Select a match before {profile ? 'changing your Name ID' : 'linking'}.
                </p>
              ) : null}
            </div>
          ) : null}
          {profile && canUnlink ? (
            <div className="vh-form-actions">
              <Button loading={action.busy} onClick={() => setConfirmUnlink(true)} variant="danger">
                Unlink This Account
              </Button>
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === 'aliases' && profile ? (
        <Card className="vh-section">
          <div className="vh-section__head">
            <h2 className="vh-section__title">Aliases</h2>
            <Badge>{aliases.length} saved</Badge>
          </div>
          <p className="vh-muted">Aliases help match imported names to your record.</p>
          <div className="vh-inline-form vh-section">
            <Field htmlFor="incentive-alias" label="Alias">
              <Input
                id="incentive-alias"
                onChange={(event) => setNewAlias(event.target.value)}
                value={newAlias}
              />
            </Field>
            <Button
              disabled={!newAlias.trim()}
              loading={action.busy}
              onClick={() => void runAlias()}
              variant="primary"
            >
              Add Alias
            </Button>
          </div>
          <div className="vh-row vh-section">
            {aliases.length ? (
              aliases.map((alias) => <Badge key={alias.id}>{alias.alias}</Badge>)
            ) : (
              <p className="vh-muted">No aliases saved.</p>
            )}
          </div>
        </Card>
      ) : null}

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirmChange(false)} variant="ghost">Keep Current Name ID</Button>
            <Button disabled={!selectedNameId} loading={action.busy} onClick={() => void runLink()} variant="primary">Confirm Change</Button>
          </>
        }
        onClose={() => setConfirmChange(false)}
        open={confirmChange}
        title="Change linked Name ID?"
      >
        <p className="vh-muted">
          This will move your Telegram link from {profile?.nameId} to {selectedNameId}. The previous record will become available to link again.
        </p>
      </Modal>

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirmUnlink(false)} variant="ghost">Keep Link</Button>
            <Button loading={action.busy} onClick={() => void runUnlink()} variant="danger">
              Unlink
            </Button>
          </>
        }
        onClose={() => setConfirmUnlink(false)}
        open={confirmUnlink}
        title="Unlink Telegram"
      >
        <p className="vh-muted">This releases the nameId for another Telegram account.</p>
      </Modal>
    </AppShell>
  );
}
