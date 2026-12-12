import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Modal,
  Select,
  Textarea,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { ApiError, api } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { fileToBase64 } from '../../lib/download';

// ── API types ───────────────────────────────────────────────────────────────

interface Stats {
  totalUsers: number;
  linkedUsers: number;
  unlinkedUsers: number;
  totalIncentives: number;
  totalAdmins: number;
  latestMonth: string;
  latestMonthTotal: number;
  monthlyData: Array<{ month: string; total: number }>;
}

interface EmployeeLink {
  telegramId?: string;
  isLinked?: boolean;
  linkedAt?: string;
}

interface Employee {
  id: number;
  nameId: string;
  fullName: string;
  isArchived?: boolean;
  link?: EmployeeLink | null;
}

interface Duplicate {
  employee1: Employee;
  employee2: Employee;
  similarity: number;
}

interface RecentIncentive {
  id: number;
  month: string;
  amount: number;
  createdAt: string;
  employeeName?: string;
  employeeNameId?: string;
}

interface NotificationRow {
  id: number;
  type: string;
  month?: string | null;
  message?: string | null;
  processedBy: string;
  successCount: number;
  failCount: number;
  sentAt: string;
}

interface AdminRow {
  telegramId: string;
  name: string;
  username?: string | null;
  addedAt: string | null;
  isEnvSuperAdmin: boolean;
}

interface MatchUser {
  id: number;
  nameId: string;
  fullName: string;
  isArchived: boolean;
  isLinked: boolean;
}

interface Suggestion extends MatchUser {
  similarity: number;
}

type RowResolution = 'create' | 'link' | 'ignore';
type DuplicateAction = 'sum' | 'first' | 'last' | 'skip';

interface PreviewRow {
  rowNumber: number;
  fullName: string;
  amount: number;
  matchType: 'AUTO_MATCH' | 'ARCHIVED_MATCH' | 'FUZZY_MATCH' | 'NEW_USER';
  user: MatchUser | null;
  suggestions: Suggestion[];
  resolution: RowResolution;
  employeeId?: number;
  nameId?: string;
  reason?: string;
  warnings?: string[];
}

interface DuplicateRowGroup {
  id: string;
  names: string[];
  totalAmount: number;
  count: number;
  rows: Array<{ rowNumber: number; fullName: string; amount: number; matchType: string }>;
  action?: DuplicateAction;
}

interface DatabasePair {
  user1: MatchUser;
  user2: MatchUser;
  similarity: number;
}

interface Preview {
  reconciliationId?: string;
  month: string;
  sheetName: string;
  availableSheets: string[];
  sheetSelection: { reason: string; needsChoice: boolean; warning?: string };
  rows: PreviewRow[];
  errors: string[];
  ignoredStats: Array<{ rowNumber: number; name: string }>;
  duplicates: { inFile: DuplicateRowGroup[]; inDatabase: DatabasePair[] };
  summary: {
    totalRows: number;
    autoMatched: number;
    needsReview: number;
    newUsers: number;
    ignoredStatistics: number;
    inFileDuplicateGroups: number;
    databaseDuplicateGroups: number;
  };
  warnings: string[];
  decidedRows: number[];
  mergedTransferredMonths?: string[];
}

interface ImportResult {
  month: string;
  processed: number;
  newUsersCreated: number;
  errors: string[];
  notificationResults?: { notified: number; success?: number; failed: number } | null;
  ignoredRows: number;
  duplicateGroups: Array<{ id: string; action: string; count: number }>;
  warnings: string[];
}

interface DecisionsState {
  rows: Record<number, string>;
  groups: Record<string, string>;
}

type AdminTab =
  | 'overview'
  | 'upload'
  | 'broadcast'
  | 'users'
  | 'duplicates'
  | 'history'
  | 'reports'
  | 'admins';

const TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'upload', label: 'Upload' },
  { id: 'broadcast', label: 'Broadcast' },
  { id: 'users', label: 'Users' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'history', label: 'History' },
  { id: 'reports', label: 'Reports' },
  { id: 'admins', label: 'Admins' },
];

const PENDING_KEY = 'pendingReconciliationId';
const SHEET_REASONS: Record<string, string> = {
  requested: 'Using the worksheet you selected.',
  'month-total': 'Matched the expected month worksheet.',
  'single-total': 'The workbook has a single Total worksheet.',
  'month-in-multiple-totals': 'Several Total worksheets exist; the one containing this month was selected.',
  'multiple-totals': 'Several Total worksheets exist; the last one was selected. Verify it before importing.',
  'second-sheet': 'No Total worksheet was found; the second worksheet was selected.',
  'first-sheet': 'No Total worksheet was found; the first worksheet was selected.',
};

const MATCH_LABELS: Record<PreviewRow['matchType'], string> = {
  AUTO_MATCH: 'Auto matched',
  ARCHIVED_MATCH: 'Archived match',
  FUZZY_MATCH: 'Needs review',
  NEW_USER: 'New employee',
};

function initialDecisions(preview: Preview): DecisionsState {
  const rows: Record<number, string> = {};
  const decided = new Set(preview.decidedRows ?? []);
  for (const row of preview.rows) {
    if (row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH') {
      if (!decided.has(row.rowNumber)) {
        rows[row.rowNumber] = '';
        continue;
      }
    }
    rows[row.rowNumber] =
      row.resolution === 'link' && row.employeeId ? `link:${row.employeeId}` : row.resolution;
  }
  const groups: Record<string, string> = {};
  for (const group of preview.duplicates.inFile) {
    groups[group.id] = group.action ?? '';
  }
  return { rows, groups };
}

function amount(value: number): string {
  return `ETB ${value.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
}

export function IncentiveAdmin() {
  const action = useAdminAction();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [stats, setStats] = useState<Stats | null>(null);
  const [recent, setRecent] = useState<RecentIncentive[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [topEarners, setTopEarners] = useState<Array<Record<string, unknown>>>([]);
  const [inactive, setInactive] = useState<Array<Record<string, unknown>>>([]);
  const [inactiveMonth, setInactiveMonth] = useState('');
  const [reportText, setReportText] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [decisions, setDecisions] = useState<DecisionsState>({ rows: {}, groups: {} });
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [dragging, setDragging] = useState(false);

  const [broadcast, setBroadcast] = useState('');

  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'linked' | 'unlinked' | 'archived'>('all');
  const [userPage, setUserPage] = useState(1);

  const [recordFullName, setRecordFullName] = useState('');
  const [recordNameId, setRecordNameId] = useState('');
  const [recordMonth, setRecordMonth] = useState('');
  const [recordAmount, setRecordAmount] = useState('');

  const [adminTelegramId, setAdminTelegramId] = useState('');
  const [adminName, setAdminName] = useState('');

  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    label: string;
    run: () => Promise<void>;
  } | null>(null);

  const loadCore = useCallback(async () => {
    try {
      const [nextStats, nextRecent] = await Promise.all([
        api<Stats>('/api/incentives/stats'),
        api<RecentIncentive[]>('/api/incentives/recent-incentives?limit=10'),
      ]);
      setStats(nextStats);
      setRecent(nextRecent);
      setRecordMonth((current) => current || nextStats.latestMonth);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
    }
  }, []);

  const loadEmployees = useCallback(async () => {
    setEmployees(await api<Employee[]>('/api/incentives/employees'));
  }, []);
  const loadDuplicates = useCallback(async () => {
    const result = await api<{ duplicates: Duplicate[] }>('/api/incentives/duplicates');
    setDuplicates(result.duplicates ?? []);
  }, []);
  const loadNotifications = useCallback(async () => {
    setNotifications(await api<NotificationRow[]>('/api/incentives/notifications?limit=20'));
  }, []);
  const loadAdmins = useCallback(async () => {
    setAdmins(await api<AdminRow[]>('/api/incentives/admins'));
  }, []);
  const loadReports = useCallback(async () => {
    const [top, inactiveRows] = await Promise.all([
      api<{ rows: Array<Record<string, unknown>> }>('/api/incentives/reports/top'),
      api<{ latestMonth: string | null; rows: Array<Record<string, unknown>> }>(
        '/api/incentives/reports/inactive',
      ),
    ]);
    setTopEarners(top.rows ?? []);
    setInactive(inactiveRows.rows ?? []);
    setInactiveMonth(inactiveRows.latestMonth ?? '');
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadCore(),
      loadEmployees(),
      loadDuplicates(),
      loadNotifications(),
      loadAdmins(),
      loadReports(),
    ]);
  }, [loadCore, loadEmployees, loadDuplicates, loadNotifications, loadAdmins, loadReports]);

  useEffect(() => {
    void refreshAll().finally(() => setLoaded(true));
  }, [refreshAll]);

  // Restore a pending draft after a refresh. Drafts created by the bot have no
  // localStorage entry, so fall back to the newest pending draft on the server.
  useEffect(() => {
    let cancelled = false;
    const restore = async () => {
      const stored = localStorage.getItem(PENDING_KEY);
      try {
        const result = stored
          ? await api<{ data: Preview }>(`/api/incentives/reconciliations/${stored}`)
          : await api<{ data: Preview | null }>('/api/incentives/reconciliations/pending');
        const draft = result.data;
        if (cancelled || !draft?.reconciliationId) return;
        if (!stored) localStorage.setItem(PENDING_KEY, draft.reconciliationId);
        setPreview(draft);
        setDecisions(initialDecisions(draft));
        setTab('upload');
      } catch {
        if (!cancelled) localStorage.removeItem(PENDING_KEY);
      }
    };
    void restore();
    return () => {
      cancelled = true;
    };
  }, []);

  const resetUpload = () => {
    setPreview(null);
    setImportResult(null);
    setDecisions({ rows: {}, groups: {} });
    localStorage.removeItem(PENDING_KEY);
  };

  const uploadFile = async (file: File) => {
    resetUpload();
    const ok = await action.run(async () => {
      const contentBase64 = await fileToBase64(file);
      const result = await api<{ data: Preview }>('/api/incentives/upload', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, contentBase64 }),
      });
      setPreview(result.data);
      setDecisions(initialDecisions(result.data));
      if (result.data.reconciliationId) {
        localStorage.setItem(PENDING_KEY, result.data.reconciliationId);
      }
      setTab('upload');
    }, 'Workbook reconciled. Review the rows before importing.');
    if (!ok) resetUpload();
  };

  const changeSheet = async (sheetName: string) => {
    if (!preview?.reconciliationId) return;
    await action.run(async () => {
      const result = await api<{ data: Preview }>(
        `/api/incentives/reconciliations/${preview.reconciliationId}`,
        { method: 'PATCH', body: JSON.stringify({ sheetName }) },
      );
      setPreview(result.data);
      setDecisions(initialDecisions(result.data));
    }, 'Worksheet changed.');
  };

  const mergeDatabasePair = (pair: DatabasePair, target: MatchUser, source: MatchUser) =>
    setConfirm({
      title: 'Merge duplicate employees',
      body: `Merge ${source.fullName} (${source.nameId}) into ${target.fullName} (${target.nameId})? ${pair.similarity}% similarity. The source record will be deleted.`,
      label: 'Merge',
      run: async () => {
        if (!preview?.reconciliationId) return;
        await action.run(async () => {
          const result = await api<{ data: Preview }>(
            `/api/incentives/reconciliations/${preview.reconciliationId}/merge`,
            {
              method: 'POST',
              body: JSON.stringify({ targetUserId: target.id, sourceUserId: source.id }),
            },
          );
          setPreview(result.data);
          setDecisions(initialDecisions(result.data));
          await refreshAll();
        }, 'Employees merged.');
      },
    });

  const approve = async () => {
    if (!preview?.reconciliationId) return;
    const requestRows = Object.entries(decisions.rows)
      .filter(([, value]) => value !== '')
      .map(([rowNumber, value]) => {
        if (value.startsWith('link:')) {
          return {
            rowNumber: Number(rowNumber),
            resolution: 'link' as const,
            employeeId: Number(value.slice('link:'.length)),
          };
        }
        return { rowNumber: Number(rowNumber), resolution: value as RowResolution };
      });
    const duplicateGroups = Object.entries(decisions.groups)
      .filter(([, value]) => value !== '')
      .map(([id, value]) => ({ id, action: value as DuplicateAction }));

    const missingRow = preview.rows.find(
      (row) =>
        (row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH') &&
        decisions.rows[row.rowNumber] === '',
    );
    if (missingRow) {
      action.clear();
      return void setConfirm({
        title: 'Decision required',
        body: `Choose link, create or ignore for ${missingRow.fullName} (row ${missingRow.rowNumber}).`,
        label: 'Close',
        run: async () => undefined,
      });
    }

    const ok = await action.run(async () => {
      try {
        const result = await api<{ data: ImportResult }>(
          `/api/incentives/reconciliations/${preview.reconciliationId}/approve`,
          { method: 'POST', body: JSON.stringify({ decisions: { rows: requestRows, duplicateGroups } }) },
        );
        setImportResult(result.data);
        localStorage.removeItem(PENDING_KEY);
        await refreshAll();
      } catch (error) {
        if (error instanceof ApiError && error.issues) {
          const refreshed = error.issues as Preview;
          if (refreshed?.rows) {
            setPreview(refreshed);
            setDecisions(initialDecisions(refreshed));
          }
        }
        throw error;
      }
    }, 'Import complete.');
    if (!ok) await loadCore().catch(() => undefined);
  };

  const cancelUpload = () =>
    setConfirm({
      title: 'Cancel upload',
      body: 'Discard this reconciliation draft? No incentive rows will be imported.',
      label: 'Discard',
      run: async () => {
        if (preview?.reconciliationId) {
          await action.run(
            () =>
              api(`/api/incentives/reconciliations/${preview.reconciliationId}`, {
                method: 'DELETE',
              }),
            'Upload cancelled.',
          );
        }
        resetUpload();
      },
    });

  const removeEmployee = (employee: Employee) =>
    setConfirm({
      title: 'Delete employee',
      body: `Permanently delete ${employee.fullName} (${employee.nameId}) and all of their incentive history?`,
      label: 'Delete',
      run: async () => {
        await action.run(async () => {
          await api(`/api/incentives/employees/${employee.id}`, { method: 'DELETE' });
          await Promise.all([loadEmployees(), loadCore()]);
        }, 'Employee deleted.');
      },
    });

  const unlinkEmployee = (employee: Employee) =>
    setConfirm({
      title: 'Unlink account',
      body: `Unlink ${employee.nameId}? They will have to link again before viewing incentives.`,
      label: 'Unlink',
      run: async () => {
        await action.run(async () => {
          await api('/api/incentives/unlink', {
            method: 'POST',
            body: JSON.stringify({ nameId: employee.nameId }),
          });
          await loadEmployees();
        }, 'Account unlinked.');
      },
    });

  const mergePair = (pair: Duplicate, target: Employee, source: Employee) =>
    setConfirm({
      title: 'Merge employees',
      body: `Merge ${source.fullName} into ${target.fullName}? Incentives transfer except same-month conflicts; the source record is deleted.`,
      label: 'Merge',
      run: async () => {
        await action.run(async () => {
          await api('/api/incentives/merge', {
            method: 'POST',
            body: JSON.stringify({ targetEmployeeId: target.id, sourceEmployeeId: source.id }),
          });
          await Promise.all([loadDuplicates(), loadEmployees(), loadCore()]);
        }, `Merged ${pair.employee2.fullName === source.fullName ? 'pair' : 'records'}.`);
      },
    });

  const sendBroadcast = () =>
    setConfirm({
      title: 'Send broadcast',
      body: `Send this announcement to ${stats?.linkedUsers ?? 0} linked employees?`,
      label: 'Send',
      run: async () => {
        await action.run(async () => {
          await api('/api/incentives/broadcast', {
            method: 'POST',
            body: JSON.stringify({ message: broadcast }),
          });
          setBroadcast('');
          await loadNotifications();
        }, 'Broadcast queued.');
      },
    });

  const loadReport = (kind: 'monthly' | 'total' | 'linking' | 'recent') =>
    action.run(async () => {
      const result = await api<{ text: string }>(`/api/incentives/reports/${kind}`);
      setReportText(result.text);
      setReportTitle(`${kind[0].toUpperCase()}${kind.slice(1)} report`);
    }, 'Report ready.');

  const filteredUsers = useMemo(() => {
    const query = userSearch.trim().toLowerCase();
    return employees.filter((employee) => {
      const linked = Boolean(employee.link?.isLinked);
      if (userFilter === 'linked' && (!linked || employee.isArchived)) return false;
      if (userFilter === 'unlinked' && (linked || employee.isArchived)) return false;
      if (userFilter === 'archived' && !employee.isArchived) return false;
      if (!query) return true;
      return [employee.nameId, employee.fullName, employee.link?.telegramId]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [employees, userSearch, userFilter]);

  const pageSize = 20;
  const pageCount = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const page = Math.min(userPage, pageCount);
  const visibleUsers = filteredUsers.slice((page - 1) * pageSize, page * pageSize);

  if (!loaded) return <LoadingState />;

  return (
    <div className="vh-stack">
      {loadError ? (
        <ErrorState body={loadError} onRetry={() => void refreshAll()} title={COPY.loadFailed} />
      ) : null}
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <div aria-label="Incentive admin sections" className="vh-tabs" role="group">
        {TABS.map((item) => (
          <button
            aria-pressed={item.id === tab}
            className="vh-tab"
            key={item.id}
            onClick={() => setTab(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <Overview
          recent={recent}
          stats={stats}
          onNavigate={setTab}
          onRefresh={() => void loadCore()}
        />
      ) : null}

      {tab === 'upload' ? (
        <UploadScreen
          decisions={decisions}
          dragging={dragging}
          importResult={importResult}
          preview={preview}
          onApprove={() => void approve()}
          onCancel={cancelUpload}
          onChangeSheet={(sheet) => void changeSheet(sheet)}
          onDecision={(rowNumber, value) =>
            setDecisions((current) => ({ ...current, rows: { ...current.rows, [rowNumber]: value } }))
          }
          onDrag={setDragging}
          onDrop={(file) => void uploadFile(file)}
          onFile={(file) => void uploadFile(file)}
          onGroup={(id, value) =>
            setDecisions((current) => ({ ...current, groups: { ...current.groups, [id]: value } }))
          }
          onMergePair={mergeDatabasePair}
          busy={action.busy}
        />
      ) : null}

      {tab === 'broadcast' ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Broadcast</h2>
            <Badge>{stats?.linkedUsers ?? 0} linked recipients</Badge>
          </div>
          <Field label="Announcement" htmlFor="incentive-broadcast">
            <Textarea
              id="incentive-broadcast"
              onChange={(event) => setBroadcast(event.target.value)}
              placeholder="Write the announcement employees will receive in Telegram."
              rows={5}
              value={broadcast}
            />
          </Field>
          <div className="vh-row vh-row--between vh-section">
            <span className="vh-muted">{broadcast.length} characters</span>
            <Badge>{stats?.linkedUsers ?? 0} linked users will receive this</Badge>
          </div>
          {broadcast.trim() ? (
            <div className="vh-callout">
              <span className="vh-field__label">Preview</span>
              <p className="vh-pre-wrap">{broadcast}</p>
            </div>
          ) : null}
          <div className="vh-form-actions">
            <Button
              disabled={!broadcast.trim()}
              loading={action.busy}
              onClick={sendBroadcast}
              variant="primary"
            >
              Send broadcast
            </Button>
          </div>
        </Card>
      ) : null}

      {tab === 'users' ? (
        <UsersScreen
          employees={employees}
          filter={userFilter}
          page={page}
          pageCount={pageCount}
          search={userSearch}
          visible={visibleUsers}
          onChangeFilter={(value) => {
            setUserFilter(value);
            setUserPage(1);
          }}
          onChangePage={setUserPage}
          onChangeSearch={(value) => {
            setUserSearch(value);
            setUserPage(1);
          }}
          onDelete={removeEmployee}
          onUnlink={unlinkEmployee}
          record={{
            amount: recordAmount,
            fullName: recordFullName,
            month: recordMonth,
            nameId: recordNameId,
            setAmount: setRecordAmount,
            setFullName: setRecordFullName,
            setMonth: setRecordMonth,
            setNameId: setRecordNameId,
          }}
          onCreateEmployee={() =>
            action.run(async () => {
              await api('/api/incentives/employee', {
                method: 'POST',
                body: JSON.stringify({ fullName: recordFullName }),
              });
              setRecordFullName('');
              await Promise.all([loadEmployees(), loadCore()]);
            }, 'Employee ready.')
          }
          onParseName={() =>
            action.run(async () => {
              const parsed = await api<Record<string, unknown>>(
                `/api/incentives/parse-name?fullName=${encodeURIComponent(recordFullName)}`,
              );
              setReportText(JSON.stringify(parsed, null, 2));
              setReportTitle('Parsed name');
              setTab('reports');
            }, 'Name parsed.')
          }
          onSaveIncentive={() =>
            action.run(async () => {
              await api('/api/incentives/incentive', {
                method: 'POST',
                body: JSON.stringify({
                  nameId: recordNameId,
                  month: recordMonth,
                  amount: Number(recordAmount),
                }),
              });
              await loadCore();
            }, 'Incentive saved.')
          }
          busy={action.busy}
        />
      ) : null}

      {tab === 'duplicates' ? (
        <DuplicatesScreen
          duplicates={duplicates}
          onMerge={mergePair}
          onRefresh={() => void action.run(loadDuplicates, 'Duplicates refreshed.')}
        />
      ) : null}

      {tab === 'history' ? (
        <HistoryScreen
          rows={notifications}
          onRefresh={() => void action.run(loadNotifications, 'History refreshed.')}
        />
      ) : null}

      {tab === 'reports' ? (
        <ReportsScreen
          inactive={inactive}
          inactiveMonth={inactiveMonth}
          reportText={reportText}
          reportTitle={reportTitle}
          topEarners={topEarners}
          onLoadReport={(kind) => void loadReport(kind)}
          onRefresh={() =>
            void action.run(async () => {
              await loadReports();
            }, 'Reports refreshed.')
          }
        />
      ) : null}

      {tab === 'admins' ? (
        <AdminsScreen
          admins={admins}
          name={adminName}
          telegramId={adminTelegramId}
          onName={setAdminName}
          onTelegramId={setAdminTelegramId}
          onAdd={() =>
            action.run(async () => {
              await api('/api/incentives/admins', {
                method: 'POST',
                body: JSON.stringify({
                  telegramId: adminTelegramId.trim(),
                  ...(adminName.trim() ? { name: adminName.trim() } : {}),
                }),
              });
              setAdminTelegramId('');
              setAdminName('');
              await loadAdmins();
            }, 'Incentive admin added.')
          }
          onRemove={(admin) =>
            setConfirm({
              title: 'Remove admin',
              body: `Remove the incentive admin scope from ${admin.name} (${admin.telegramId})?`,
              label: 'Remove',
              run: async () => {
                await action.run(async () => {
                  await api('/api/incentives/admins/remove', {
                    method: 'POST',
                    body: JSON.stringify({ telegramId: admin.telegramId }),
                  });
                  await loadAdmins();
                }, 'Admin removed.');
              },
            })
          }
          busy={action.busy}
        />
      ) : null}

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirm(null)} variant="ghost">
              Cancel
            </Button>
            <Button
              loading={action.busy}
              onClick={() => {
                const current = confirm;
                setConfirm(null);
                if (current) void current.run();
              }}
              variant="danger"
            >
              {confirm?.label ?? 'Confirm'}
            </Button>
          </>
        }
        onClose={() => setConfirm(null)}
        open={confirm !== null}
        title={confirm?.title ?? 'Confirm action'}
      >
        <p>{confirm?.body}</p>
      </Modal>
    </div>
  );
}

// ── Overview ────────────────────────────────────────────────────────────────

function Overview({
  stats,
  recent,
  onNavigate,
  onRefresh,
}: {
  stats: Stats | null;
  recent: RecentIncentive[];
  onNavigate: (tab: AdminTab) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="vh-stack">
      <div className="vh-grid vh-grid--3">
        <Metric label="Total employees" value={stats?.totalUsers ?? 0} />
        <Metric label="Linked" value={stats?.linkedUsers ?? 0} />
        <Metric label="Unlinked" value={stats?.unlinkedUsers ?? 0} />
        <Metric label="Incentive records" value={stats?.totalIncentives ?? 0} />
        <Metric label="Active admins" value={stats?.totalAdmins ?? 0} />
      </div>

      {stats?.latestMonth ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Latest month</h2>
            <Badge accent>{stats.latestMonth}</Badge>
          </div>
          <p className="vh-muted">Total: {amount(stats.latestMonthTotal)}</p>
        </Card>
      ) : null}

      <Card>
        <h2 className="vh-section__title">Quick actions</h2>
        <div className="vh-row vh-section">
          <Button onClick={() => onNavigate('upload')} variant="primary">
            Upload incentives
          </Button>
          <Button onClick={() => onNavigate('broadcast')}>Send broadcast</Button>
          <Button onClick={() => onNavigate('users')}>Manage users</Button>
          <Button onClick={() => onNavigate('duplicates')}>Review duplicates</Button>
        </div>
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Recent updates</h2>
          <Button onClick={onRefresh} variant="ghost">
            Refresh
          </Button>
        </div>
        <DataTable
          columns={[
            {
              key: 'employee',
              header: 'Employee',
              render: (row: RecentIncentive) => (
                <div>
                  <span>{row.employeeName ?? `Employee #${row.id}`}</span>
                  <div className="vh-muted">{row.employeeNameId}</div>
                </div>
              ),
            },
            { key: 'month', header: 'Month', render: (row: RecentIncentive) => row.month },
            {
              key: 'amount',
              header: 'Amount',
              render: (row: RecentIncentive) => (
                <span className="vh-accent">{amount(row.amount)}</span>
              ),
            },
            {
              key: 'added',
              header: 'Added',
              render: (row: RecentIncentive) =>
                new Date(row.createdAt).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
            },
          ]}
          emptyTitle="No incentive records yet"
          getRowKey={(row) => row.id}
          rows={recent}
        />
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <Card compact className="vh-metric">
      <span className="vh-metric__value">{value}</span>
      <span className="vh-metric__label">{label}</span>
    </Card>
  );
}

// ── Upload / reconciliation ─────────────────────────────────────────────────

function UploadScreen(props: {
  preview: Preview | null;
  decisions: DecisionsState;
  importResult: ImportResult | null;
  dragging: boolean;
  busy: boolean;
  onFile: (file: File) => void;
  onDrop: (file: File) => void;
  onDrag: (value: boolean) => void;
  onChangeSheet: (sheet: string) => void;
  onDecision: (rowNumber: number, value: string) => void;
  onGroup: (id: string, value: string) => void;
  onApprove: () => void;
  onCancel: () => void;
  onMergePair: (pair: DatabasePair, target: MatchUser, source: MatchUser) => void;
}) {
  const { preview } = props;
  if (!preview) {
    return (
      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Upload incentives</h2>
          <Badge>.xlsx / .xls</Badge>
        </div>
        <label
          className={`vh-dropzone ${props.dragging ? 'vh-dropzone--over' : ''}`}
          onDragLeave={() => props.onDrag(false)}
          onDragOver={(event) => {
            event.preventDefault();
            props.onDrag(true);
          }}
          onDrop={(event) => {
            event.preventDefault();
            props.onDrag(false);
            const file = event.dataTransfer.files?.[0];
            if (file) props.onDrop(file);
          }}
        >
          <input
            accept=".xlsx,.xls"
            className="vh-visually-hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) props.onFile(file);
              event.target.value = '';
            }}
            type="file"
          />
          <span className="vh-dropzone__title">Drop the payroll workbook here</span>
          <span className="vh-muted">
            or click to choose a file. The month is derived from the previous calendar month.
          </span>
        </label>
      </Card>
    );
  }

  const flagged = preview.rows.filter(
    (row) => row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH',
  );
  const newRows = preview.rows.filter((row) => row.matchType === 'NEW_USER');
  const autoRows = preview.rows.filter((row) => row.matchType === 'AUTO_MATCH');
  const groups = preview.duplicates.inFile;

  return (
    <div className="vh-stack">
      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Reconcile upload: {preview.month}</h2>
          {props.importResult ? null : (
            <div className="vh-row">
              <Button onClick={props.onCancel} variant="ghost">
                Cancel
              </Button>
              <Button loading={props.busy} onClick={props.onApprove} variant="primary">
                Approve &amp; import
              </Button>
            </div>
          )}
        </div>

        {preview.warnings.length ? (
          <div className="vh-callout vh-callout--warning">
            <span className="vh-field__label">Review warnings</span>
            <ul className="vh-issue-list">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="vh-inline-form vh-section">
          <Field label="Worksheet" htmlFor="reconciliation-sheet">
            <Select
              id="reconciliation-sheet"
              onChange={(event) => props.onChangeSheet(event.target.value)}
              value={preview.sheetName}
            >
              {preview.availableSheets.map((sheet) => (
                <option key={sheet} value={sheet}>
                  {sheet}
                </option>
              ))}
            </Select>
          </Field>
          <p className="vh-muted">
            {SHEET_REASONS[preview.sheetSelection.reason] ?? 'Worksheet selected automatically.'}
          </p>
        </div>

        {preview.errors.length ? (
          <div className="vh-callout vh-callout--error vh-section">
            <span className="vh-field__label">
              {preview.errors.length} rows skipped during parsing
            </span>
            <ul className="vh-issue-list">
              {preview.errors.slice(0, 8).map((message, index) => (
                <li key={`${index}-${message}`}>{message}</li>
              ))}
            </ul>
            {preview.errors.length > 8 ? (
              <span className="vh-muted">And {preview.errors.length - 8} more issues.</span>
            ) : null}
          </div>
        ) : null}

        <div className="vh-grid vh-grid--3 vh-section">
          <Metric label="Total rows" value={preview.summary.totalRows} />
          <Metric label="Auto matched" value={preview.summary.autoMatched} />
          <Metric label="Needs review" value={preview.summary.needsReview} />
          <Metric label="New employees" value={preview.summary.newUsers} />
        </div>
      </Card>

      {preview.duplicates.inDatabase.length ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Possible duplicate agents in database</h2>
            <Badge>{preview.duplicates.inDatabase.length} pairs</Badge>
          </div>
          <div className="vh-stack">
            {preview.duplicates.inDatabase.map((pair) => (
              <div className="vh-card vh-card--compact" key={`${pair.user1.id}-${pair.user2.id}`}>
                <div className="vh-row vh-row--between">
                  <span className="vh-accent">{pair.similarity}% match</span>
                  <span className="vh-muted">Merging removes the source record.</span>
                </div>
                <DuplicateUser user={pair.user1} />
                <DuplicateUser user={pair.user2} />
                <div className="vh-form-actions">
                  <Button
                    onClick={() => props.onMergePair(pair, pair.user1, pair.user2)}
                    variant="outline"
                  >
                    Keep 1, merge 2
                  </Button>
                  <Button
                    onClick={() => props.onMergePair(pair, pair.user2, pair.user1)}
                    variant="outline"
                  >
                    Keep 2, merge 1
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {groups.length ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Duplicate rows in file</h2>
            <Badge>{groups.length} groups</Badge>
          </div>
          <div className="vh-stack">
            {groups.map((group) => (
              <div className="vh-card vh-card--compact" key={group.id}>
                <div className="vh-row vh-row--between">
                  <span>
                    {group.names.join(' · ')} — {amount(group.totalAmount)}
                  </span>
                  <Badge>{group.count} rows</Badge>
                </div>
                <ul className="vh-issue-list">
                  {group.rows.map((row) => (
                    <li key={row.rowNumber}>
                      Row {row.rowNumber}: {row.fullName} — {amount(row.amount)} ({row.matchType})
                    </li>
                  ))}
                </ul>
                <Field label="Required action" htmlFor={`group-${group.id}`}>
                  <Select
                    id={`group-${group.id}`}
                    onChange={(event) => props.onGroup(group.id, event.target.value)}
                    value={props.decisions.groups[group.id] ?? ''}
                  >
                    <option value="" disabled>
                      Choose an action
                    </option>
                    <option value="sum">Sum amounts</option>
                    <option value="first">Keep first</option>
                    <option value="last">Keep last</option>
                    <option value="skip">Skip all</option>
                  </Select>
                </Field>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {flagged.length ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Names needing approval</h2>
            <Badge>{flagged.length} rows</Badge>
          </div>
          <div className="vh-data vh-data--scroll">
            <table>
              <thead>
                <tr>
                  <th>Uploaded name</th>
                  <th>Amount</th>
                  <th>Suggestions</th>
                  <th>Resolution</th>
                </tr>
              </thead>
              <tbody>
                {flagged.map((row) => (
                  <tr key={row.rowNumber}>
                    <td data-label="Uploaded name">
                      <span>{row.fullName}</span>
                      <div className="vh-muted">
                        Row {row.rowNumber} · {MATCH_LABELS[row.matchType]}
                      </div>
                    </td>
                    <td data-label="Amount">{amount(row.amount)}</td>
                    <td data-label="Suggestions">
                      {row.suggestions.length
                        ? row.suggestions.map((suggestion) => (
                            <div className="vh-muted" key={suggestion.id}>
                              {suggestion.fullName} ({suggestion.nameId}) · {suggestion.similarity}%
                              {suggestion.isArchived ? ' · archived' : ''}
                            </div>
                          ))
                        : row.user
                          ? `${row.user.fullName} (${row.user.nameId})`
                          : 'No close match'}
                    </td>
                    <td data-label="Resolution">
                      <Select
                        aria-label={`Resolution for ${row.fullName}`}
                        onChange={(event) => props.onDecision(row.rowNumber, event.target.value)}
                        value={props.decisions.rows[row.rowNumber] ?? ''}
                      >
                        <option value="" disabled>
                          Choose
                        </option>
                        {row.user ? (
                          <option value={`link:${row.user.id}`}>
                            Link to {row.user.fullName} ({row.user.nameId})
                          </option>
                        ) : null}
                        {row.suggestions.map((suggestion) => (
                          <option key={suggestion.id} value={`link:${suggestion.id}`}>
                            Link to {suggestion.fullName} ({suggestion.similarity}%)
                            {suggestion.isArchived ? ' & unarchive' : ''}
                          </option>
                        ))}
                        <option value="create">Create new employee</option>
                        <option value="ignore">Ignore row</option>
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {newRows.length ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">New employees</h2>
            <Badge accent>Create automatically</Badge>
          </div>
          <div className="vh-data">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {newRows.map((row) => (
                  <tr key={row.rowNumber}>
                    <td data-label="Name">{row.fullName}</td>
                    <td data-label="Amount">{amount(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {autoRows.length ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Auto matched</h2>
            <Badge>{autoRows.length} rows</Badge>
          </div>
          <div className="vh-data vh-data--scroll">
            <table>
              <thead>
                <tr>
                  <th>Uploaded name</th>
                  <th>Amount</th>
                  <th>Employee</th>
                </tr>
              </thead>
              <tbody>
                {autoRows.map((row) => (
                  <tr key={row.rowNumber}>
                    <td data-label="Uploaded name">{row.fullName}</td>
                    <td data-label="Amount">{amount(row.amount)}</td>
                    <td data-label="Employee">
                      {row.user?.fullName ?? '—'}
                      <div className="vh-muted">{row.user?.nameId}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {preview.ignoredStats.length ? (
        <p className="vh-muted">
          Ignored statistics rows: {preview.ignoredStats.map((row) => row.name).join(', ')}
        </p>
      ) : null}

      {props.importResult ? (
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">✅ Imported successfully for {props.importResult.month}</h2>
          </div>
          <p>
            Processed {props.importResult.processed} rows ·{' '}
            {props.importResult.newUsersCreated} new employees · Notifications sent:{' '}
            {props.importResult.notificationResults?.success ??
              props.importResult.notificationResults?.notified ??
              0}
          </p>
          {props.importResult.errors.length ? (
            <ul className="vh-issue-list">
              {props.importResult.errors.slice(0, 8).map((error, index) => (
                <li key={`${index}-${error}`}>{error}</li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

function DuplicateUser({ user }: { user: MatchUser }) {
  return (
    <div className="vh-row vh-row--between">
      <span>
        {user.fullName} <span className="vh-muted">({user.nameId})</span>
      </span>
      {user.isArchived ? <Badge>Archived</Badge> : <Badge accent>Active</Badge>}
    </div>
  );
}

// ── Users ───────────────────────────────────────────────────────────────────

function UsersScreen(props: {
  employees: Employee[];
  visible: Employee[];
  search: string;
  filter: 'all' | 'linked' | 'unlinked' | 'archived';
  page: number;
  pageCount: number;
  busy: boolean;
  record: {
    fullName: string;
    nameId: string;
    month: string;
    amount: string;
    setFullName: (value: string) => void;
    setNameId: (value: string) => void;
    setMonth: (value: string) => void;
    setAmount: (value: string) => void;
  };
  onChangeSearch: (value: string) => void;
  onChangeFilter: (value: 'all' | 'linked' | 'unlinked' | 'archived') => void;
  onChangePage: (page: number) => void;
  onUnlink: (employee: Employee) => void;
  onDelete: (employee: Employee) => void;
  onCreateEmployee: () => void;
  onParseName: () => void;
  onSaveIncentive: () => void;
}) {
  return (
    <div className="vh-stack">
      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Users</h2>
          <Badge>{props.employees.length} records</Badge>
        </div>
        <div className="vh-inline-form">
          <Field label="Search" htmlFor="incentive-user-search">
            <Input
              id="incentive-user-search"
              onChange={(event) => props.onChangeSearch(event.target.value)}
              placeholder="Name, Name ID or Telegram ID"
              value={props.search}
            />
          </Field>
          <Field label="Filter" htmlFor="incentive-user-filter">
            <Select
              id="incentive-user-filter"
              onChange={(event) =>
                props.onChangeFilter(
                  event.target.value as 'all' | 'linked' | 'unlinked' | 'archived',
                )
              }
              value={props.filter}
            >
              <option value="all">All</option>
              <option value="linked">Linked</option>
              <option value="unlinked">Unlinked</option>
              <option value="archived">Archived</option>
            </Select>
          </Field>
        </div>
        <DataTable
          columns={[
            {
              key: 'nameId',
              header: 'Name ID',
              render: (row: Employee) => <code className="vh-mono">{row.nameId}</code>,
            },
            { key: 'name', header: 'Full name', render: (row: Employee) => row.fullName },
            {
              key: 'telegram',
              header: 'Telegram',
              render: (row: Employee) => row.link?.telegramId ?? '—',
            },
            {
              key: 'status',
              header: 'Status',
              render: (row: Employee) =>
                row.isArchived ? (
                  <Badge>Archived</Badge>
                ) : row.link?.isLinked ? (
                  <Badge accent>Linked</Badge>
                ) : (
                  <Badge>Pending</Badge>
                ),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (row: Employee) => (
                <div className="vh-table-actions">
                  {row.link?.isLinked ? (
                    <Button onClick={() => props.onUnlink(row)} variant="ghost">
                      Unlink
                    </Button>
                  ) : null}
                  <Button onClick={() => props.onDelete(row)} variant="danger">
                    Delete
                  </Button>
                </div>
              ),
            },
          ]}
          emptyTitle="No employees match this view"
          getRowKey={(row) => row.id}
          rows={props.visible}
        />
        <div className="vh-row vh-row--between vh-section">
          <span className="vh-muted">
            {props.pageCount === 1
              ? `${props.employees.length} records`
              : `Page ${props.page} of ${props.pageCount}`}
          </span>
          <div className="vh-row">
            <Button
              disabled={props.page <= 1}
              onClick={() => props.onChangePage(props.page - 1)}
              variant="ghost"
            >
              Previous
            </Button>
            <Button
              disabled={props.page >= props.pageCount}
              onClick={() => props.onChangePage(props.page + 1)}
              variant="ghost"
            >
              Next
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="vh-section__title">Records</h2>
        <div className="vh-form-grid">
          <Field label="Full name" htmlFor="incentive-record-name">
            <Input
              id="incentive-record-name"
              onChange={(event) => props.record.setFullName(event.target.value)}
              value={props.record.fullName}
            />
          </Field>
          <Field label="Name ID" htmlFor="incentive-record-nameid">
            <Input
              id="incentive-record-nameid"
              onChange={(event) => props.record.setNameId(event.target.value)}
              value={props.record.nameId}
            />
          </Field>
          <Field hint="November-2026" label="Month" htmlFor="incentive-record-month">
            <Input
              id="incentive-record-month"
              onChange={(event) => props.record.setMonth(event.target.value)}
              value={props.record.month}
            />
          </Field>
          <Field label="Amount" htmlFor="incentive-record-amount">
            <Input
              id="incentive-record-amount"
              inputMode="decimal"
              onChange={(event) => props.record.setAmount(event.target.value)}
              value={props.record.amount}
            />
          </Field>
        </div>
        <div className="vh-form-actions">
          <Button
            disabled={!props.record.fullName.trim()}
            loading={props.busy}
            onClick={props.onCreateEmployee}
          >
            Create employee
          </Button>
          <Button
            disabled={!props.record.fullName.trim()}
            loading={props.busy}
            onClick={props.onParseName}
            variant="ghost"
          >
            Parse name
          </Button>
          <Button
            disabled={
              !props.record.nameId.trim() ||
              !props.record.month.trim() ||
              !props.record.amount.trim()
            }
            loading={props.busy}
            onClick={props.onSaveIncentive}
            variant="primary"
          >
            Save incentive
          </Button>
        </div>
      </Card>
    </div>
  );
}

// ── Duplicates ──────────────────────────────────────────────────────────────

function DuplicatesScreen({
  duplicates,
  onMerge,
  onRefresh,
}: {
  duplicates: Duplicate[];
  onMerge: (pair: Duplicate, target: Employee, source: Employee) => void;
  onRefresh: () => void;
}) {
  return (
    <Card>
      <div className="vh-section__head">
        <h2 className="vh-section__title">Duplicates</h2>
        <Button onClick={onRefresh} variant="ghost">
          Refresh
        </Button>
      </div>
      {duplicates.length === 0 ? (
        <EmptyState title="✅ No potential duplicates found" />
      ) : (
        <div className="vh-stack">
          <p className="vh-muted">Found {duplicates.length} potential duplicate pair(s):</p>
          {duplicates.map((pair, index) => (
            <div className="vh-card" key={`${pair.employee1.id}-${pair.employee2.id}`}>
              <div className="vh-row vh-row--between">
                <span className="vh-field__label">
                  Pair {index + 1} — {pair.similarity}% match
                </span>
              </div>
              {[pair.employee1, pair.employee2].map((employee, record) => (
                <div className="vh-row vh-row--between vh-section" key={employee.id}>
                  <span>
                    Record {record + 1}: {employee.fullName}{' '}
                    <span className="vh-muted">({employee.nameId})</span>
                  </span>
                  <Button
                    onClick={() =>
                      onMerge(
                        pair,
                        employee,
                        employee.id === pair.employee1.id ? pair.employee2 : pair.employee1,
                      )
                    }
                    variant="outline"
                  >
                    Merge other → this
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ── History ─────────────────────────────────────────────────────────────────

function HistoryScreen({ rows, onRefresh }: { rows: NotificationRow[]; onRefresh: () => void }) {
  return (
    <Card>
      <div className="vh-section__head">
        <h2 className="vh-section__title">History</h2>
        <Button onClick={onRefresh} variant="ghost">
          Refresh
        </Button>
      </div>
      <DataTable
        columns={[
          {
            key: 'type',
            header: 'Type',
            render: (row: NotificationRow) =>
              row.type === 'BROADCAST' ? <Badge>📢 Broadcast</Badge> : <Badge accent>📊 Incentive</Badge>,
          },
          {
            key: 'details',
            header: 'Details',
            render: (row: NotificationRow) =>
              row.type === 'BROADCAST'
                ? `${(row.message ?? '').slice(0, 60)}${(row.message ?? '').length > 60 ? '…' : ''}`
                : `Month: ${row.month ?? '—'}`,
          },
          { key: 'processedBy', header: 'Processed by', render: (row: NotificationRow) => row.processedBy },
          {
            key: 'results',
            header: 'Results',
            render: (row: NotificationRow) => `✅ ${row.successCount} / ❌ ${row.failCount}`,
          },
          {
            key: 'sentAt',
            header: 'Time',
            render: (row: NotificationRow) => new Date(row.sentAt).toLocaleString(),
          },
        ]}
        emptyTitle="No notifications sent yet"
        getRowKey={(row) => row.id}
        rows={rows}
      />
    </Card>
  );
}

// ── Reports ─────────────────────────────────────────────────────────────────

function ReportsScreen(props: {
  topEarners: Array<Record<string, unknown>>;
  inactive: Array<Record<string, unknown>>;
  inactiveMonth: string;
  reportTitle: string;
  reportText: string;
  onLoadReport: (kind: 'monthly' | 'total' | 'linking' | 'recent') => void;
  onRefresh: () => void;
}) {
  return (
    <div className="vh-stack">
      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Top earners</h2>
          <Button onClick={props.onRefresh} variant="ghost">
            Refresh
          </Button>
        </div>
        <DataTable
          columns={[
            { key: 'rank', header: 'Rank', render: (row) => String(row.rank ?? '') },
            {
              key: 'employee',
              header: 'Employee',
              render: (row) => (
                <div>
                  <span>{String(row.fullName ?? '')}</span>
                  <div className="vh-muted">{String(row.nameId ?? '')}</div>
                </div>
              ),
            },
            { key: 'months', header: 'Months', render: (row) => String(row.months ?? '') },
            {
              key: 'total',
              header: 'Total',
              render: (row) => (
                <span className="vh-accent">
                  {typeof row.total === 'number' ? amount(row.total) : String(row.total ?? '')}
                </span>
              ),
            },
            {
              key: 'linked',
              header: 'Link',
              render: (row) => (row.isLinked ? <Badge accent>Linked</Badge> : <Badge>Pending</Badge>),
            },
          ]}
          emptyTitle="No incentive data available"
          getRowKey={(row) => String(row.employeeId ?? row.nameId ?? JSON.stringify(row))}
          rows={props.topEarners}
        />
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Inactive users</h2>
          {props.inactiveMonth ? <Badge>{props.inactiveMonth}</Badge> : null}
        </div>
        <DataTable
          columns={[
            { key: 'nameId', header: 'Name ID', render: (row) => String(row.nameId ?? '') },
            { key: 'fullName', header: 'Full name', render: (row) => String(row.fullName ?? '') },
            {
              key: 'linked',
              header: 'Link',
              render: (row) => (row.isLinked ? <Badge accent>Linked</Badge> : <Badge>Pending</Badge>),
            },
          ]}
          emptyTitle="✅ All users received incentives this month"
          getRowKey={(row) => String(row.employeeId ?? row.nameId ?? JSON.stringify(row))}
          rows={props.inactive}
        />
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">{props.reportTitle || 'Report text'}</h2>
        </div>
        <div className="vh-row">
          <Button onClick={() => props.onLoadReport('monthly')} variant="ghost">
            Monthly
          </Button>
          <Button onClick={() => props.onLoadReport('total')} variant="ghost">
            Total
          </Button>
          <Button onClick={() => props.onLoadReport('linking')} variant="ghost">
            Linking
          </Button>
          <Button onClick={() => props.onLoadReport('recent')} variant="ghost">
            Recent
          </Button>
        </div>
        {props.reportText ? <pre className="vh-report vh-section">{props.reportText}</pre> : null}
      </Card>
    </div>
  );
}

// ── Admins ──────────────────────────────────────────────────────────────────

function AdminsScreen(props: {
  admins: AdminRow[];
  telegramId: string;
  name: string;
  busy: boolean;
  onTelegramId: (value: string) => void;
  onName: (value: string) => void;
  onAdd: () => void;
  onRemove: (admin: AdminRow) => void;
}) {
  return (
    <div className="vh-stack">
      <Card>
        <h2 className="vh-section__title">Add incentive admin</h2>
        <div className="vh-inline-form">
          <Field label="Telegram ID" htmlFor="incentive-admin-id">
            <Input
              id="incentive-admin-id"
              inputMode="numeric"
              onChange={(event) => props.onTelegramId(event.target.value)}
              value={props.telegramId}
            />
          </Field>
          <Field label="Name (optional)" htmlFor="incentive-admin-name">
            <Input
              id="incentive-admin-name"
              onChange={(event) => props.onName(event.target.value)}
              value={props.name}
            />
          </Field>
          <Button
            disabled={!/^\d+$/.test(props.telegramId.trim())}
            loading={props.busy}
            onClick={props.onAdd}
            variant="primary"
          >
            Add admin
          </Button>
        </div>
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Incentive admins</h2>
          <Badge>{props.admins.length} active</Badge>
        </div>
        <div className="vh-stack">
          {props.admins.map((admin) => (
            <div className="vh-card vh-card--compact" key={admin.telegramId}>
              <div className="vh-row vh-row--between">
                <span>
                  {admin.name} <span className="vh-muted">ID: {admin.telegramId}</span>
                </span>
                {admin.isEnvSuperAdmin ? (
                  <Badge accent>Environment super admin</Badge>
                ) : (
                  <Button onClick={() => props.onRemove(admin)} variant="danger">
                    Remove
                  </Button>
                )}
              </div>
              <span className="vh-muted">
                {admin.username ? `@${admin.username}` : 'No username'}
                {admin.addedAt ? ` · Added ${new Date(admin.addedAt).toLocaleDateString()}` : ''}
              </span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
