import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Toast,
} from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api } from '../../lib/api';
import { downloadText } from '../../lib/download';

interface SignupRow {
  id: number;
  agentName?: string;
  day: string;
  hours: number;
  classType: string;
}

interface AdminEvent {
  id: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline: string | null;
  allowedClasses: string[];
  disabledDays: string[];
  isOpen: boolean;
  signups?: SignupRow[];
}

interface OtAdmin {
  telegramId: string;
  telegramUsername: string | null;
  telegramName: string | null;
}

interface OvertimeAdminProps {
  onChanged?: () => void;
}

const DAY_LIST = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CLASSES = ['TOPLIST', 'IB', 'DIALER', 'SUPERVISOR'];

interface PendingAction {
  path: string;
  method: string;
  label: string;
}

export function OvertimeAdmin({ onChanged }: OvertimeAdminProps) {
  const action = useAdminAction();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [admins, setAdmins] = useState<OtAdmin[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [title, setTitle] = useState('');
  const [eventDays, setEventDays] = useState<string[]>([]);
  const [slotInputs, setSlotInputs] = useState<Record<string, string>>({});
  const [maxAgents, setMaxAgents] = useState('');
  const [deadline, setDeadline] = useState('');
  const [allowedClasses, setAllowedClasses] = useState<string[]>(CLASSES);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [reviewEvent, setReviewEvent] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [newAdminId, setNewAdminId] = useState('');

  const load = useCallback(async () => {
    try {
      const [nextEvents, nextAdmins] = await Promise.all([
        api<AdminEvent[]>('/api/overtime/admin/events'),
        api<OtAdmin[]>('/api/overtime/admin/admins'),
      ]);
      setEvents(nextEvents);
      setAdmins(nextAdmins);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load overtime admin data.');
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const slotInputValid = eventDays.every((day) => {
    const value = slotInputs[day]?.trim();
    return (
      !value ||
      value.split(',').every((part) => {
        const hours = Number(part.trim());
        return Number.isFinite(hours) && hours > 0;
      })
    );
  });

  const resetForm = () => {
    setTitle('');
    setEventDays([]);
    setSlotInputs({});
    setMaxAgents('');
    setDeadline('');
    setAllowedClasses(CLASSES);
    setEditingId(null);
    setReviewEvent(false);
  };

  const publish = async () => {
    if (!title.trim() || eventDays.length === 0 || allowedClasses.length === 0) return;
    await action.run(async () => {
      const timeSlots = Object.fromEntries(
        eventDays.map((day) => {
          const defaults = ['Saturday', 'Sunday'].includes(day) ? [8, 10, 12] : [2, 4];
          const values = slotInputs[day]
            ?.split(',')
            .map((value) => Number(value.trim()))
            .filter((value) => Number.isFinite(value) && value > 0);
          return [day, values?.length ? values : defaults];
        }),
      );
      await api(editingId ? `/api/overtime/admin/events/${editingId}` : '/api/overtime/admin/events', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: title.trim(),
          days: eventDays,
          timeSlots,
          maxAgents: maxAgents ? Number(maxAgents) : null,
          deadline: deadline ? new Date(deadline).toISOString() : null,
          allowedClasses,
        }),
      });
      resetForm();
      await load();
      onChanged?.();
    }, editingId ? 'Event updated.' : 'Event published.');
  };

  const editEvent = (row: AdminEvent) => {
    setEditingId(row.id);
    setTitle(row.title);
    setEventDays(row.days);
    setSlotInputs(
      Object.fromEntries(row.days.map((day) => [day, (row.timeSlots[day] ?? []).join(', ')])),
    );
    setMaxAgents(row.maxAgents?.toString() ?? '');
    setAllowedClasses(row.allowedClasses.length ? row.allowedClasses : CLASSES);
    if (row.deadline) {
      const date = new Date(row.deadline);
      date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      setDeadline(date.toISOString().slice(0, 16));
    } else {
      setDeadline('');
    }
    setReviewEvent(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const runAction = (path: string, method: string, body?: unknown) =>
    action.run(async () => {
      await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      await load();
      onChanged?.();
    }, 'Overtime updated.');

  const confirmPending = () => {
    if (!pendingAction) return;
    const current = pendingAction;
    void runAction(current.path, current.method).then(() => setPendingAction(null));
  };

  if (!loaded) return <LoadingState />;

  return (
    <div className="vh-stack">
      {loadError ? (
        <ErrorState body={loadError} onRetry={() => void load()} title="Could not load overtime" />
      ) : null}
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Card className="vh-stack">
        <div className="vh-section__head">
          <h2 className="vh-section__title">
            {editingId ? 'Edit overtime event' : 'Create overtime event'}
          </h2>
          {editingId ? <Badge accent>Editing</Badge> : null}
        </div>
        <Field htmlFor="ot-admin-title" label="Title">
          <Input
            id="ot-admin-title"
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
            value={title}
          />
        </Field>
        <Field label="Available days">
          <div className="vh-choice">
            {DAY_LIST.map((day) => (
              <Button
                aria-pressed={eventDays.includes(day)}
                key={day}
                onClick={() =>
                  setEventDays((old) =>
                    old.includes(day) ? old.filter((value) => value !== day) : [...old, day],
                  )
                }
                variant="ghost"
              >
                {day}
              </Button>
            ))}
          </div>
        </Field>
        {eventDays.map((day) => (
          <Field
            hint="Enter hours separated by commas"
            htmlFor={`ot-admin-slots-${day}`}
            key={day}
            label={`${day} hour options`}
          >
            <Input
              id={`ot-admin-slots-${day}`}
              inputMode="decimal"
              onChange={(event) =>
                setSlotInputs((old) => ({ ...old, [day]: event.target.value }))
              }
              placeholder={['Saturday', 'Sunday'].includes(day) ? '8, 10, 12' : '2, 4'}
              value={slotInputs[day] ?? ''}
            />
          </Field>
        ))}
        <Field hint="Leave empty for unlimited" htmlFor="ot-admin-capacity" label="Capacity">
          <Input
            id="ot-admin-capacity"
            min={1}
            onChange={(event) => setMaxAgents(event.target.value)}
            type="number"
            value={maxAgents}
          />
        </Field>
        <Field hint="Optional" htmlFor="ot-admin-deadline" label="Signup deadline">
          <Input
            id="ot-admin-deadline"
            onChange={(event) => setDeadline(event.target.value)}
            type="datetime-local"
            value={deadline}
          />
        </Field>
        <Field label="Allowed classes">
          <div className="vh-choice">
            {CLASSES.map((code) => (
              <Button
                aria-pressed={allowedClasses.includes(code)}
                key={code}
                onClick={() =>
                  setAllowedClasses((old) =>
                    old.includes(code) ? old.filter((value) => value !== code) : [...old, code],
                  )
                }
                variant="ghost"
              >
                {code}
              </Button>
            ))}
          </div>
        </Field>
        {!reviewEvent ? (
          <div className="vh-form-actions">
            <Button
              disabled={!title.trim() || eventDays.length === 0 || allowedClasses.length === 0 || !slotInputValid}
              onClick={() => setReviewEvent(true)}
              variant="primary"
            >
              Review event
            </Button>
            {editingId ? <Button onClick={resetForm}>Cancel edit</Button> : null}
          </div>
        ) : (
          <Card className="vh-stack">
            <h3>Review event before publishing</h3>
            <p>
              <strong>{title}</strong>
            </p>
            {eventDays.map((day) => (
              <p key={day}>
                {day}:{' '}
                {slotInputs[day] || (['Saturday', 'Sunday'].includes(day) ? '8, 10, 12' : '2, 4')}{' '}
                hours
              </p>
            ))}
            <p>Capacity: {maxAgents || 'Unlimited'}</p>
            <p>Deadline: {deadline ? new Date(deadline).toLocaleString() : 'None'}</p>
            <p>Allowed classes: {allowedClasses.join(', ')}</p>
            <div className="vh-form-actions">
              <Button loading={action.busy} onClick={() => void publish()} variant="primary">
                {editingId ? 'Save event changes' : 'Publish event'}
              </Button>
              <Button onClick={() => setReviewEvent(false)}>Edit event</Button>
            </div>
          </Card>
        )}
      </Card>

      <Card className="vh-stack">
        <div className="vh-section__head">
          <h2 className="vh-section__title">Events</h2>
          <Badge>{events.length}</Badge>
        </div>
        {events.length === 0 ? <p className="vh-muted">No overtime events yet.</p> : null}
        {events.map((row) => (
          <Card className="vh-stack" key={row.id}>
            <div className="vh-section__head">
              <strong>{row.title}</strong>
              <Badge accent={row.isOpen}>{row.isOpen ? 'Open' : 'Closed'}</Badge>
            </div>
            <p className="vh-muted">
              {row.days.join(' · ')}
              {row.maxAgents ? ` · Capacity ${row.maxAgents}` : ''}
              {row.disabledDays.length ? ` · Disabled: ${row.disabledDays.join(', ')}` : ''}
            </p>
            <div className="vh-form-actions">
              <Button
                onClick={() =>
                  void action.run(async () => {
                    const report = await api<{ csv: string }>(
                      `/api/overtime/admin/events/${row.id}/report`,
                    );
                    downloadText(`ot-${row.id}.csv`, report.csv, 'text/csv');
                  }, 'CSV exported.')
                }
              >
                Export CSV
              </Button>
              {row.isOpen ? <Button onClick={() => editEvent(row)}>Edit event</Button> : null}
              {row.isOpen ? (
                <>
                  <Button
                    onClick={() =>
                      void runAction(`/api/overtime/admin/events/${row.id}/disabled-days`, 'PATCH', {
                        days: row.disabledDays.length ? [] : row.days,
                      })
                    }
                  >
                    {row.disabledDays.length ? 'Reopen days' : 'Disable all days'}
                  </Button>
                  <Button
                    onClick={() =>
                      setPendingAction({
                        path: `/api/overtime/admin/events/${row.id}/close`,
                        method: 'POST',
                        label: `Close signups for ${row.title}? This sends the list to admins for review.`,
                      })
                    }
                    variant="danger"
                  >
                    Close for review
                  </Button>
                </>
              ) : (
                <Button
                  onClick={() =>
                    setPendingAction({
                      path: `/api/overtime/admin/events/${row.id}/approve-closure`,
                      method: 'POST',
                      label: `Publish the final signup list for ${row.title} to the group?`,
                    })
                  }
                  variant="primary"
                >
                  Approve final list
                </Button>
              )}
            </div>
            {(row.signups ?? []).map((signup) => (
              <div className="vh-row vh-row--between" key={signup.id}>
                <span>
                  {signup.agentName ?? 'Agent'} · {signup.day} · {signup.hours} hrs ·{' '}
                  {signup.classType}
                </span>
                <Button
                  onClick={() =>
                    setPendingAction({
                      path: `/api/overtime/admin/events/${row.id}/signups/${signup.id}`,
                      method: 'DELETE',
                      label: `Remove ${signup.agentName ?? 'this'} ${signup.day} signup? They will be notified.`,
                    })
                  }
                  variant="danger"
                >
                  Remove
                </Button>
              </div>
            ))}
            {pendingAction?.path.includes(`/events/${row.id}/`) ? (
              <Card className="vh-stack">
                <p>{pendingAction.label}</p>
                <div className="vh-form-actions">
                  <Button loading={action.busy} onClick={confirmPending} variant="danger">
                    Confirm
                  </Button>
                  <Button onClick={() => setPendingAction(null)}>Cancel</Button>
                </div>
              </Card>
            ) : null}
          </Card>
        ))}
      </Card>

      <Card className="vh-stack">
        <div className="vh-section__head">
          <h2 className="vh-section__title">Overtime admins</h2>
          <Badge>{admins.length}</Badge>
        </div>
        <Field hint="Telegram numeric ID" htmlFor="ot-admin-telegram-id" label="Add admin">
          <Input
            id="ot-admin-telegram-id"
            inputMode="numeric"
            onChange={(event) => setNewAdminId(event.target.value)}
            value={newAdminId}
          />
        </Field>
        <div className="vh-form-actions">
          <Button
            disabled={!/^\d+$/.test(newAdminId)}
            loading={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api('/api/overtime/admin/admins', {
                  method: 'POST',
                  body: JSON.stringify({ telegramId: newAdminId }),
                });
                setNewAdminId('');
                await load();
              }, 'Admin added.')
            }
            variant="primary"
          >
            Add admin
          </Button>
        </div>
        {admins.length === 0 ? (
          <p className="vh-muted">No additional overtime admins.</p>
        ) : null}
        {admins.map((row) => (
          <div className="vh-row vh-row--between" key={row.telegramId}>
            <span>{row.telegramName || row.telegramUsername || row.telegramId}</span>
            <Button
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await api(`/api/overtime/admin/admins/${row.telegramId}`, { method: 'DELETE' });
                  await load();
                }, 'Admin removed.')
              }
              variant="danger"
            >
              Remove
            </Button>
          </div>
        ))}
      </Card>
    </div>
  );
}
