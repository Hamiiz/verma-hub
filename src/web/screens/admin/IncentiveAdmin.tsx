import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, ErrorState, Field, Input, LoadingState, Modal, Select, Textarea, Toast } from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { fileToBase64 } from '../../lib/download';

interface EmployeeLink {
  telegramId?: string;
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

type PreviewResolution = 'create' | 'link' | 'ignore';

interface PreviewSuggestion {
  employeeId: number;
  nameId: string;
  fullName: string;
  isArchived: boolean;
  similarity: number;
}

interface PreviewRow {
  fullName: string;
  amount: number;
  resolution: PreviewResolution;
  employeeId?: number;
  nameId?: string;
  matchType?: 'AUTO_MATCH' | 'FUZZY_MATCH' | 'NEW_USER';
  suggestions?: PreviewSuggestion[];
  reason?: string;
}

interface Preview {
  month: string;
  rows: PreviewRow[];
  errors: string[];
}

interface ImportSummary {
  processed: number;
  newUsersCreated: number;
  errors: string[];
  month: string;
}

const MATCH_LABELS: Record<NonNullable<PreviewRow['matchType']>, string> = {
  AUTO_MATCH: 'Matched employee',
  FUZZY_MATCH: 'Possible match',
  NEW_USER: 'New employee',
};

const PREVIEW_LIMIT = 25;

const reportPaths = {
  monthly: '/api/incentives/reports/monthly',
  total: '/api/incentives/reports/total',
  top: '/api/incentives/reports/top',
  inactive: '/api/incentives/reports/inactive',
  recent: '/api/incentives/reports/recent',
  linking: '/api/incentives/reports/linking',
  notifications: '/api/incentives/reports/notifications',
};

type ReportKey = keyof typeof reportPaths;

export function IncentiveAdmin() {
  const action = useAdminAction();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [latestMonth, setLatestMonth] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [fullName, setFullName] = useState('');
  const [incentiveNameId, setIncentiveNameId] = useState('');
  const [incentiveMonth, setIncentiveMonth] = useState('');
  const [amount, setAmount] = useState('');
  const [aliasEmployeeId, setAliasEmployeeId] = useState('');
  const [alias, setAlias] = useState('');
  const [unlinkNameId, setUnlinkNameId] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [mergeSource, setMergeSource] = useState('');
  const [broadcast, setBroadcast] = useState('');
  const [confirmDanger, setConfirmDanger] = useState<{
    title: string;
    body: string;
    actionLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [report, setReport] = useState<unknown>(null);
  const [reportTitle, setReportTitle] = useState('Reports');

  const load = useCallback(async () => {
    try {
      const [employeeRows, duplicateRows, latest] = await Promise.all([
        api<Employee[]>('/api/incentives/employees'),
        api<{ duplicates: Duplicate[] }>('/api/incentives/duplicates'),
        api<{ month: string }>('/api/incentives/latest-month'),
      ]);
      setEmployees(employeeRows);
      setDuplicates(duplicatesRowsSafe(duplicateRows.duplicates));
      setLatestMonth(latest.month);
      setIncentiveMonth((current) => current || latest.month);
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

  const refreshAfter = async (task: () => Promise<unknown>) => {
    await task();
    await load();
  };

  const loadReport = (key: ReportKey) =>
    action.run(async () => {
      const data = await api<unknown>(reportPaths[key]);
      setReport(data);
      setReportTitle(`${key[0].toUpperCase()}${key.slice(1)} Report`);
    }, 'Report ready.');

  const updatePreviewRow = (index: number, changes: Partial<PreviewRow>) => {
    setPreview((current) =>
      current
        ? {
            ...current,
            rows: current.rows.map((row, rowIndex) =>
              rowIndex === index ? { ...row, ...changes } : row,
            ),
          }
        : current,
    );
  };

  const applyResolution = (index: number, value: string) => {
    if (value === '') return;
    if (value === 'create' || value === 'ignore') {
      updatePreviewRow(index, { resolution: value, employeeId: undefined });
      return;
    }
    const employeeId = Number(value.slice('link:'.length));
    if (Number.isInteger(employeeId) && employeeId > 0) {
      updatePreviewRow(index, { resolution: 'link', employeeId });
    }
  };

  if (!loaded) return <LoadingState />;

  return (
    <div className="vh-stack">
      {loadError ? (
        <ErrorState body={loadError} onRetry={() => void load()} title={COPY.loadFailed} />
      ) : null}
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <div className="vh-grid vh-grid--3">
        <Card compact className="vh-metric">
          <span className="vh-metric__value">{employees.length}</span>
          <span className="vh-metric__label">Employees</span>
        </Card>
        <Card compact className="vh-metric">
          <span className="vh-metric__value">{duplicates.length}</span>
          <span className="vh-metric__label">Duplicate pairs</span>
        </Card>
        <Card compact className="vh-metric">
          <span className="vh-metric__value">{latestMonth || 'No data'}</span>
          <span className="vh-metric__label">Latest month</span>
        </Card>
      </div>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Monthly Upload</h2>
          {preview ? <Badge accent>{preview.rows.length} rows</Badge> : null}
        </div>
        <div className="vh-inline-form">
          <Field label="Excel file" htmlFor="incentive-file">
            <Input
              accept=".xlsx,.xls"
              id="incentive-file"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                setPreview(null);
                setImportSummary(null);
                setShowAllRows(false);
                const ok = await action.run(async () => {
                  const contentBase64 = await fileToBase64(file);
                  const result = await api<Preview>('/api/incentives/upload/preview', {
                    method: 'POST',
                    body: JSON.stringify({ fileName: file.name, contentBase64 }),
                  });
                  setPreview(result);
                  setIncentiveMonth(result.month);
                }, 'Preview ready.');
                if (!ok) setPreview(null);
              }}
              type="file"
            />
          </Field>
          <Field
            hint="November-2026 or 2026-11"
            label="Import month"
            htmlFor="incentive-import-month"
          >
            <Input
              id="incentive-import-month"
              onChange={(event) => setIncentiveMonth(event.target.value)}
              value={incentiveMonth}
            />
          </Field>
        </div>
        {preview ? (
          <>
            <div className="vh-section vh-stack">
              <div className="vh-row vh-row--between">
                <span className="vh-muted">
                  Review each match before importing. Fuzzy matches are skipped until you choose a target.
                </span>
                <Badge>
                  {preview.rows.filter((row) => row.resolution === 'link').length} linked
                </Badge>
              </div>
              <div className="vh-data vh-data--scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Amount</th>
                      <th>Resolution</th>
                      <th>Employee ID</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, showAllRows ? undefined : PREVIEW_LIMIT).map((row, index) => {
                      const resolutionValue =
                        row.resolution === 'link' && row.employeeId
                          ? `link:${row.employeeId}`
                          : row.resolution === 'link'
                            ? ''
                            : row.resolution;
                      return (
                        <tr key={`${row.fullName}-${index}`}>
                          <td data-label="Name">
                            <span>{row.fullName}</span>
                            {row.matchType ? (
                              <div className="vh-muted">{MATCH_LABELS[row.matchType]}</div>
                            ) : null}
                            {row.nameId ? <div className="vh-muted">{row.nameId}</div> : null}
                            {row.reason ? <div className="vh-field__error">{row.reason}</div> : null}
                          </td>
                          <td data-label="Amount">ETB {row.amount.toFixed(2)}</td>
                          <td data-label="Resolution">
                            <Select
                              aria-label={`Resolution for ${row.fullName}`}
                              onChange={(event) => applyResolution(index, event.target.value)}
                              value={resolutionValue}
                            >
                              <option value="create">Create employee</option>
                              <option value="" disabled>
                                Select existing employee
                              </option>
                              {row.employeeId ? (
                                <option value={`link:${row.employeeId}`}>
                                  Link to {row.nameId ?? `#${row.employeeId}`}
                                </option>
                              ) : null}
                              {(row.suggestions ?? []).map((suggestion) => (
                                <option
                                  key={suggestion.employeeId}
                                  value={`link:${suggestion.employeeId}`}
                                >
                                  Link to {suggestion.fullName} ({suggestion.similarity}%)
                                </option>
                              ))}
                              <option value="ignore">Skip row</option>
                            </Select>
                          </td>
                          <td data-label="Employee ID">
                            <Input
                              aria-label={`Employee ID for ${row.fullName}`}
                              inputMode="numeric"
                              min={1}
                              onChange={(event) => {
                                const value = event.target.value.trim();
                                updatePreviewRow(index, {
                                  employeeId: /^\d+$/.test(value) ? Number(value) : undefined,
                                  resolution: value ? 'link' : 'create',
                                });
                              }}
                              type="number"
                              value={row.employeeId ?? ''}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {preview.rows.length > PREVIEW_LIMIT ? (
                <Button onClick={() => setShowAllRows((current) => !current)} variant="ghost">
                  {showAllRows
                    ? 'Show first 25 rows'
                    : `Show all ${preview.rows.length} rows`}
                </Button>
              ) : null}
              {preview.errors.length ? (
                <div className="vh-callout vh-callout--error">
                  <span className="vh-field__label">
                    {preview.errors.length} rows skipped during parsing
                  </span>
                  <ul className="vh-issue-list">
                    {preview.errors.slice(0, 6).map((message, index) => (
                      <li key={index}>{message}</li>
                    ))}
                  </ul>
                  {preview.errors.length > 6 ? (
                    <span className="vh-muted">And {preview.errors.length - 6} more issues.</span>
                  ) : null}
                </div>
              ) : null}
            </div>
            {importSummary ? (
              <div className="vh-callout">
                <span className="vh-field__label">Import summary</span>
                <span>
                  {importSummary.processed} rows imported · {importSummary.newUsersCreated} new
                  employees
                </span>
                {importSummary.errors.length ? (
                  <ul className="vh-issue-list">
                    {importSummary.errors.slice(0, 6).map((message, index) => (
                      <li key={index}>{message}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            <div className="vh-form-actions">
              <Button
                disabled={!preview.rows.length}
                loading={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    const result = await api<ImportSummary>('/api/incentives/import', {
                      method: 'POST',
                      body: JSON.stringify({
                        month: incentiveMonth,
                        rows: preview.rows.map((row) => ({
                          fullName: row.fullName,
                          amount: row.amount,
                          resolution: row.resolution,
                          ...(row.employeeId ? { employeeId: row.employeeId } : {}),
                        })),
                      }),
                    });
                    setImportSummary(result);
                    await load();
                  }, 'Import complete.')
                }
                variant="primary"
              >
                Import Rows
              </Button>
            </div>
          </>
        ) : null}
      </Card>

      <div className="vh-admin-grid">
        <Card>
          <h2 className="vh-section__title">Employee Records</h2>
          <DataTable
            columns={[
              { key: 'nameId', header: 'Name ID', render: (row) => row.nameId },
              { key: 'name', header: 'Full name', render: (row) => row.fullName },
              {
                key: 'link',
                header: 'Link',
                render: (row) =>
                  row.link ? <Badge accent>Linked</Badge> : <Badge>Unlinked</Badge>,
              },
              {
                key: 'actions',
                header: 'Actions',
                render: (row) => (
                  <div className="vh-table-actions">
                    <Button
                      onClick={() => {
                        setUnlinkNameId(row.nameId);
                        setAliasEmployeeId(String(row.id));
                      }}
                      variant="ghost"
                    >
                      Select
                    </Button>
                  </div>
                ),
              },
            ]}
            emptyTitle="No employees yet"
            getRowKey={(row) => row.id}
            rows={employees}
          />
        </Card>

        <Card>
          <h2 className="vh-section__title">Duplicate Review</h2>
          {duplicates.length ? (
            <div className="vh-stack">
              {duplicates.map((pair) => (
                <div className="vh-card vh-card--compact" key={`${pair.employee1.id}-${pair.employee2.id}`}>
                  <div className="vh-row vh-row--between">
                    <span>{pair.employee1.fullName}</span>
                    <span className="vh-accent">{pair.similarity.toFixed(2)}</span>
                    <span>{pair.employee2.fullName}</span>
                  </div>
                  <div className="vh-form-actions">
                    <Button
                      onClick={() => {
                        setMergeTarget(String(pair.employee1.id));
                        setMergeSource(String(pair.employee2.id));
                      }}
                      variant="ghost"
                    >
                      Select Pair
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="vh-muted">No duplicate pairs found.</p>
          )}
        </Card>
      </div>

      <div className="vh-admin-grid">
        <Card>
          <h2 className="vh-section__title">Records</h2>
          <div className="vh-form-grid">
            <Field label="Full name" htmlFor="incentive-full-name">
              <Input
                id="incentive-full-name"
                onChange={(event) => setFullName(event.target.value)}
                value={fullName}
              />
            </Field>
            <Field label="Name ID" htmlFor="incentive-name-id">
              <Input
                id="incentive-name-id"
                onChange={(event) => setIncentiveNameId(event.target.value)}
                value={incentiveNameId}
              />
            </Field>
            <Field label="Month" htmlFor="incentive-record-month">
              <Input
                id="incentive-record-month"
                onChange={(event) => setIncentiveMonth(event.target.value)}
                value={incentiveMonth}
              />
            </Field>
            <Field label="Amount" htmlFor="incentive-amount">
              <Input
                id="incentive-amount"
                inputMode="decimal"
                onChange={(event) => setAmount(event.target.value)}
                value={amount}
              />
            </Field>
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!fullName.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    refreshAfter(() =>
                      api('/api/incentives/employee', {
                        method: 'POST',
                        body: JSON.stringify({ fullName }),
                      }),
                    ),
                  'Employee ready.',
                )
              }
            >
              Create Employee
            </Button>
            <Button
              disabled={!fullName.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const parsed = await api<unknown>(
                    `/api/incentives/parse-name?fullName=${encodeURIComponent(fullName)}`,
                  );
                  setReport(parsed);
                  setReportTitle('Parsed Name');
                }, 'Name parsed.')
              }
              variant="ghost"
            >
              Parse Name
            </Button>
            <Button
              disabled={!incentiveNameId.trim() || !incentiveMonth.trim() || !amount.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    api('/api/incentives/incentive', {
                      method: 'POST',
                      body: JSON.stringify({
                        nameId: incentiveNameId,
                        month: incentiveMonth,
                        amount: Number(amount),
                      }),
                    }),
                  'Incentive saved.',
                )
              }
              variant="primary"
            >
              Save Incentive
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="vh-section__title">Links And Aliases</h2>
          <div className="vh-form-grid">
            <Field label="Unlink name ID" htmlFor="incentive-unlink">
              <Input
                id="incentive-unlink"
                onChange={(event) => setUnlinkNameId(event.target.value)}
                value={unlinkNameId}
              />
            </Field>
            <Field label="Alias employee ID" htmlFor="incentive-alias-id">
              <Input
                id="incentive-alias-id"
                inputMode="numeric"
                onChange={(event) => setAliasEmployeeId(event.target.value)}
                value={aliasEmployeeId}
              />
            </Field>
            <Field label="Alias" htmlFor="incentive-alias">
              <Input
                id="incentive-alias"
                onChange={(event) => setAlias(event.target.value)}
                value={alias}
              />
            </Field>
            <Field label="Merge target" htmlFor="incentive-merge-target">
              <Input
                id="incentive-merge-target"
                inputMode="numeric"
                onChange={(event) => setMergeTarget(event.target.value)}
                value={mergeTarget}
              />
            </Field>
            <Field label="Merge source" htmlFor="incentive-merge-source">
              <Input
                id="incentive-merge-source"
                inputMode="numeric"
                onChange={(event) => setMergeSource(event.target.value)}
                value={mergeSource}
              />
            </Field>
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!unlinkNameId.trim()}
              loading={action.busy}
              onClick={() =>
                setConfirmDanger({
                  title: 'Unlink account',
                  body: `Unlink ${unlinkNameId.trim()}? The user will need to link again before seeing incentives.`,
                  actionLabel: 'Unlink',
                  onConfirm: async () => {
                    await action.run(
                      () =>
                        refreshAfter(() =>
                          api('/api/incentives/unlink', {
                            method: 'POST',
                            body: JSON.stringify({ nameId: unlinkNameId }),
                          }),
                        ),
                      'Account unlinked.',
                    );
                    setUnlinkNameId('');
                  },
                })
              }
              variant="danger"
            >
              Unlink
            </Button>
            <Button
              disabled={!aliasEmployeeId.trim() || !alias.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    refreshAfter(() =>
                      api('/api/incentives/alias', {
                        method: 'POST',
                        body: JSON.stringify({ employeeId: Number(aliasEmployeeId), alias }),
                      }),
                    ),
                  'Alias added.',
                )
              }
            >
              Add Alias
            </Button>
            <Button
              disabled={!mergeTarget.trim() || !mergeSource.trim()}
              loading={action.busy}
              onClick={() =>
                setConfirmDanger({
                  title: 'Merge employees',
                  body: `Merge employee ${mergeSource} into ${mergeTarget}? This moves records to the target and cannot be undone from the UI.`,
                  actionLabel: 'Merge',
                  onConfirm: async () => {
                    await action.run(
                      () =>
                        refreshAfter(() =>
                          api('/api/incentives/merge', {
                            method: 'POST',
                            body: JSON.stringify({
                              targetEmployeeId: Number(mergeTarget),
                              sourceEmployeeId: Number(mergeSource),
                            }),
                          }),
                        ),
                      'Employees merged.',
                    );
                    setMergeTarget('');
                    setMergeSource('');
                  },
                })
              }
              variant="danger"
            >
              Merge
            </Button>
          </div>
        </Card>
      </div>

      <div className="vh-admin-grid">
        <Card>
          <h2 className="vh-section__title">Broadcast</h2>
          <Field label="Message" htmlFor="incentive-broadcast">
            <Textarea
              id="incentive-broadcast"
              onChange={(event) => setBroadcast(event.target.value)}
              rows={3}
              value={broadcast}
            />
          </Field>
          <div className="vh-form-actions">
            <Button
              disabled={!broadcast.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    api('/api/incentives/broadcast', {
                      method: 'POST',
                      body: JSON.stringify({ message: broadcast }),
                    }),
                  'Broadcast queued.',
                )
              }
              variant="primary"
            >
              Broadcast
            </Button>
          </div>
        </Card>

        <Card>
          <h2 className="vh-section__title">Cleanup</h2>
          <p className="vh-muted">Dry run reports the impact. Cleanup removes old incentives.</p>
          <div className="vh-form-actions">
            <Button
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    api('/api/incentives/cleanup', {
                      method: 'POST',
                      body: JSON.stringify({ dryRun: true }),
                    }).then((result) => setReport(result)),
                  'Dry run ready.',
                )
              }
            >
              Dry Run
            </Button>
            <Button
              loading={action.busy}
              onClick={() =>
                setConfirmDanger({
                  title: 'Run incentive cleanup',
                  body: 'Run cleanup for old incentives? This is destructive. Use Dry Run first if you are unsure.',
                  actionLabel: 'Run Cleanup',
                  onConfirm: async () => {
                    await action.run(
                      () =>
                        refreshAfter(() =>
                          api('/api/incentives/cleanup', {
                            method: 'POST',
                            body: JSON.stringify({ dryRun: false }),
                          }),
                        ),
                      'Cleanup complete.',
                    );
                  },
                })
              }
              variant="danger"
            >
              Run Cleanup
            </Button>
          </div>
        </Card>
      </div>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">{reportTitle}</h2>
        </div>
        <div className="vh-row">
          {(Object.keys(reportPaths) as ReportKey[]).map((key) => (
            <Button
              key={key}
              loading={action.busy}
              onClick={() => void loadReport(key)}
              variant="ghost"
            >
              {key}
            </Button>
          ))}
        </div>
        {report ? <ReportView report={report} /> : null}
      </Card>

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirmDanger(null)} variant="ghost">
              Cancel
            </Button>
            <Button
              loading={action.busy}
              onClick={() => {
                const confirm = confirmDanger;
                setConfirmDanger(null);
                if (confirm) void confirm.onConfirm();
              }}
              variant="danger"
            >
              {confirmDanger?.actionLabel ?? 'Confirm'}
            </Button>
          </>
        }
        onClose={() => setConfirmDanger(null)}
        open={confirmDanger !== null}
        title={confirmDanger?.title ?? 'Confirm action'}
      >
        <p>{confirmDanger?.body}</p>
      </Modal>
    </div>
  );
}

function ReportView({ report }: { report: unknown }) {
  if (report && typeof report === "object" && "text" in report && typeof (report as { text?: unknown }).text === "string") {
    return <pre className="vh-report vh-section">{(report as { text: string }).text}</pre>;
  }
  if (Array.isArray(report)) {
    if (report.length === 0) return <p className="vh-muted vh-section">No report rows.</p>;
    if (report.every((r) => r && typeof r === "object" && !Array.isArray(r))) {
      const cols = Array.from(new Set(report.flatMap((r) => Object.keys(r as Record<string, unknown>)))).slice(0, 6);
      return (
        <div className="vh-section">
          <DataTable
            columns={cols.map((key) => ({
              key,
              header: key,
              render: (row: Record<string, unknown>) => String(row[key] ?? ''),
            }))}
            emptyTitle="No report rows"
            getRowKey={(row: Record<string, unknown>) => String(row.id ?? JSON.stringify(row))}
            rows={report as Record<string, unknown>[]}
          />
        </div>
      );
    }
    return <pre className="vh-report vh-section">{JSON.stringify(report, null, 2)}</pre>;
  }
  if (report && typeof report === "object") {
    const entries = Object.entries(report as Record<string, unknown>);
    return <div className="vh-section vh-stack">{entries.map(([k,v]) => <div key={k} className="vh-row vh-row--between"><span className="vh-muted">{k}</span><span>{typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v)}</span></div>)}</div>;
  }
  return <pre className="vh-report vh-section">{String(report)}</pre>;
}

function duplicatesRowsSafe(rows: Duplicate[] | undefined): Duplicate[] {
  return Array.isArray(rows) ? rows : [];
}
