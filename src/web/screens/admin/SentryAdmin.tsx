import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorState, LoadingState, Tabs } from '../../components';
import type { DataColumn } from '../../components/DataTable';
import { api } from '../../lib/api';

type IssueStatus = 'unresolved' | 'all';

interface SentryIssue {
  id: string;
  shortId: string;
  title: string;
  status: string;
  level: string;
  count: string;
  firstSeen: string | null;
  lastSeen: string | null;
  permalink: string;
}

const columns: DataColumn<SentryIssue>[] = [
  {
    key: 'issue',
    header: 'Issue',
    render: (issue) => (
      <span>
        <strong>{issue.title}</strong>
        <br />
        {issue.permalink ? (
          <a href={issue.permalink} rel="noreferrer" target="_blank">
            {issue.shortId || issue.id} · Open in Sentry
          </a>
        ) : (
          <span>{issue.shortId || issue.id}</span>
        )}
      </span>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    render: (issue) => <Badge accent={issue.status === 'unresolved'}>{issue.status}</Badge>,
  },
  { key: 'level', header: 'Level', render: (issue) => issue.level },
  { key: 'events', header: 'Events', render: (issue) => issue.count },
  { key: 'lastSeen', header: 'Last seen', render: (issue) => formatDate(issue.lastSeen) },
];

export function SentryAdmin() {
  const [status, setStatus] = useState<IssueStatus>('unresolved');
  const [issues, setIssues] = useState<SentryIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<{ issues: SentryIssue[] }>(
        `/api/admin/sentry/issues?status=${status}`,
      );
      setIssues(result.issues);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load Sentry issues.');
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="vh-stack">
      <Card>
        <div className="vh-section__head">
          <div>
            <h2 className="vh-section__title">Sentry issues</h2>
            <p className="vh-muted">Recent errors from the connected Sentry project.</p>
          </div>
          <Button loading={loading} onClick={() => void load()} variant="secondary">
            Refresh
          </Button>
        </div>
        <Tabs
          items={[
            { id: 'unresolved', label: 'Unresolved' },
            { id: 'all', label: 'All issues' },
          ]}
          label="Filter Sentry issues"
          onChange={(value) => setStatus(value as IssueStatus)}
          value={status}
        />
      </Card>

      {error ? <ErrorState body={error} onRetry={() => void load()} title="Sentry unavailable" /> : null}
      {loading && issues.length === 0 ? (
        <LoadingState />
      ) : (
        <DataTable columns={columns} getRowKey={(issue) => issue.id} rows={issues} />
      )}
      {!error && !loading && issues.length === 0 ? (
        <p className="vh-muted">No matching issues were found.</p>
      ) : null}
    </div>
  );
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}
