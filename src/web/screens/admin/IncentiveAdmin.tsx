import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, DataTable, Field, Input, Select, Textarea, Toast } from '../../components';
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

interface PreviewRow {
  fullName: string;
  amount: number;
  resolution: 'create' | 'link' | 'ignore';
  employeeId?: number;
  nameId?: string;
  matchType?: string;
  similarity?: number;
}

interface Preview {
  month: string;
  rows: PreviewRow[];
  errors: unknown[];
}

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
  const [month, setMonth] = useState('');
  const [loadError, setLoadError] = useState('');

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
  const [preview, setPreview] = useState<Preview | null>(null);
  const [report, setReport] = useState('');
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
      setMonth(latest.month);
      setIncentiveMonth((current) => current || latest.month);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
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
      const text =
        data && typeof data === 'object' && 'text' in data && typeof data.text === 'string'
          ? data.text
          : JSON.stringify(data, null, 2);
      setReport(text);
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

  return (
    <div className="vh-stack">
      <Toast message={loadError} tone="error" />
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
          <span className="vh-metric__value">{month || 'No data'}</span>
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
              accept=".xlsx,.xls,.csv"
              id="incentive-file"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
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
          <Field label="Import month" htmlFor="incentive-import-month">
            <Input
              id="incentive-import-month"
              onChange={(event) => setIncentiveMonth(event.target.value)}
              value={incentiveMonth}
            />
          </Field>
        </div>
        {preview ? (
          <>
            <div className="vh-data vh-section">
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
                  {preview.rows.map((row, index) => (
                    <tr key={`${row.fullName}-${index}`}>
                      <td>
                        {row.fullName}
                        {row.matchType ? <div className="vh-muted">{row.matchType}</div> : null}
                      </td>
                      <td>{row.amount}</td>
                      <td>
                        <Select
                          aria-label={`Resolution for ${row.fullName}`}
                          onChange={(event) =>
                            updatePreviewRow(index, {
                              resolution: event.target.value as PreviewRow['resolution'],
                            })
                          }
                          value={row.resolution}
                        >
                          <option value="create">create</option>
                          <option value="link">link</option>
                          <option value="ignore">ignore</option>
                        </Select>
                      </td>
                      <td>
                        <Input
                          aria-label={`Employee ID for ${row.fullName}`}
                          inputMode="numeric"
                          onChange={(event) =>
                            updatePreviewRow(index, {
                              employeeId: event.target.value
                                ? Number(event.target.value)
                                : undefined,
                            })
                          }
                          value={row.employeeId ?? ''}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.errors.length ? (
              <pre className="vh-report">{JSON.stringify(preview.errors, null, 2)}</pre>
            ) : null}
            <div className="vh-form-actions">
              <Button
                loading={action.busy}
                onClick={() =>
                  void action.run(
                    () =>
                      refreshAfter(() =>
                        api('/api/incentives/import', {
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
                        }),
                      ),
                    'Import complete.',
                  )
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
                  setReport(JSON.stringify(parsed, null, 2));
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
                void action.run(
                  () =>
                    refreshAfter(() =>
                      api('/api/incentives/unlink', {
                        method: 'POST',
                        body: JSON.stringify({ nameId: unlinkNameId }),
                      }),
                    ),
                  'Account unlinked.',
                )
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
                void action.run(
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
                )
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
                    }).then((result) => setReport(JSON.stringify(result, null, 2))),
                  'Dry run ready.',
                )
              }
            >
              Dry Run
            </Button>
            <Button
              loading={action.busy}
              onClick={() =>
                void action.run(
                  () =>
                    refreshAfter(() =>
                      api('/api/incentives/cleanup', {
                        method: 'POST',
                        body: JSON.stringify({ dryRun: false }),
                      }),
                    ),
                  'Cleanup complete.',
                )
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
        {report ? <pre className="vh-report vh-section">{report}</pre> : null}
      </Card>
    </div>
  );
}

function duplicatesRowsSafe(rows: Duplicate[] | undefined): Duplicate[] {
  return Array.isArray(rows) ? rows : [];
}
