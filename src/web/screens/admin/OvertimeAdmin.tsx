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

interface CleanupEvent {
  id: number;
  title: string;
  signupCount: number;
  basis: string;
  basisLabel: 'closed' | 'deadline' | 'created';
}

interface CleanupPreview {
  days: number;
  events: CleanupEvent[];
  totalSignups: number;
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

/** Preset slots offered by the original OTLock bot: weekdays 2/4, weekends 8/10/12. */
const presetSlots = (day: string) =>
  ['Saturday', 'Sunday'].includes(day) ? [8, 10, 12] : [2, 4];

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
  const [slotSelections, setSlotSelections] = useState<Record<string, number[]>>({});
  const [customSlotInputs, setCustomSlotInputs] = useState<Record<string, string>>({});
  const [customSlotOpen, setCustomSlotOpen] = useState<Record<string, boolean>>({});
  const [maxAgents, setMaxAgents] = useState('');
  const [deadline, setDeadline] = useState('');
  const [allowedClasses, setAllowedClasses] = useState<string[]>(CLASSES);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [reviewEvent, setReviewEvent] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [newAdminId, setNewAdminId] = useState('');
  const [cleanupDays, setCleanupDays] = useState('30');
  const [cleanupPreview, setCleanupPreview] = useState<CleanupPreview | null>(null);
  const [confirmCleanup, setConfirmCleanup] = useState(false);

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

  const slotSelectionValid = eventDays.every((day) => (slotSelections[day] ?? []).length > 0);

  const toggleDay = (day: string) => {
    if (eventDays.includes(day)) {
      setEventDays(eventDays.filter((value) => value !== day));
      setSlotSelections((old) => {
        const next = { ...old };
        delete next[day];
        return next;
      });
      setCustomSlotOpen((old) => ({ ...old, [day]: false }));
      return;
    }
    setEventDays([...eventDays, day]);
    // Start empty so admins explicitly opt in to the hours they need.
    setSlotSelections((old) => ({ ...old, [day]: [] }));
  };

  const toggleSlot = (day: string, hours: number) =>
    setSlotSelections((old) => {
      const current = old[day] ?? [];
      const next = current.includes(hours)
        ? current.filter((value) => value !== hours)
        : [...current, hours];
      return { ...old, [day]: next };
    });

  const addCustomSlot = (day: string) => {
    const hours = Number((customSlotInputs[day] ?? '').trim());
    if (!Number.isFinite(hours) || hours <= 0) return;
    setSlotSelections((old) => {
      const current = old[day] ?? [];
      return current.includes(hours) ? old : { ...old, [day]: [...current, hours] };
    });
    setCustomSlotInputs((old) => ({ ...old, [day]: '' }));
    setCustomSlotOpen((old) => ({ ...old, [day]: false }));
  };

  const customSlotDraftValid = (day: string) => {
    const hours = Number((customSlotInputs[day] ?? '').trim());
    return Number.isFinite(hours) && hours > 0;
  };

  const resetForm = () => {
    setTitle('');
    setEventDays([]);
    setSlotSelections({});
    setCustomSlotInputs({});
    setCustomSlotOpen({});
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
        eventDays.map((day) => [day, [...(slotSelections[day] ?? [])].sort((a, b) => a - b)]),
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
    setSlotSelections(
      Object.fromEntries(
        row.days.map((day) => [day, [...(row.timeSlots[day] ?? presetSlots(day))].sort((a, b) => a - b)]),
      ),
    );
    setCustomSlotInputs({});
    setCustomSlotOpen({});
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

  const previewCleanup = () =>
    action.run(async () => {
      const days = Number(cleanupDays);
      const preview = await api<CleanupPreview>(`/api/overtime/admin/cleanup?days=${days}`);
      setCleanupPreview(preview);
      setConfirmCleanup(false);
    }, 'Cleanup preview loaded.');

  const runCleanup = () => {
    if (!cleanupPreview) return;
    void action
      .run(async () => {
        await api('/api/overtime/admin/cleanup', {
          method: 'POST',
          body: JSON.stringify({
            days: cleanupPreview.days,
            eventIds: cleanupPreview.events.map((event) => event.id),
          }),
        });
        setCleanupPreview(null);
        setConfirmCleanup(false);
        await load();
        onChanged?.();
      }, 'Old overtime events deleted.')
      .finally(() => setConfirmCleanup(false));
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
                onClick={() => toggleDay(day)}
                variant="ghost"
              >
                {day}
              </Button>
            ))}
          </div>
        </Field>
        {eventDays.map((day) => {
          const presets = presetSlots(day);
          const selected = slotSelections[day] ?? [];
          const custom = selected.filter((value) => !presets.includes(value));
          return (
            <Field
              hint={`Weekend presets are 8, 10, 12 hours; weekdays are 2 and 4. Pick any or add a custom amount.`}
              key={day}
              label={`${day} hour options`}
            >
              <div className="vh-hours-picker">
                <div className="vh-choice" role="group" aria-label={`${day} hour options`}>
                  {presets.map((hours) => (
                    <Button
                      aria-pressed={selected.includes(hours)}
                      key={hours}
                      onClick={() => toggleSlot(day, hours)}
                      variant="ghost"
                    >
                      {hours} hrs
                    </Button>
                  ))}
                  {custom.map((hours) => (
                    <Button
                      key={`custom-${hours}`}
                      onClick={() => toggleSlot(day, hours)}
                      title={`Remove ${hours} hrs`}
                      variant="ghost"
                    >
                      {hours} hrs ✕
                    </Button>
                  ))}
                </div>
                {customSlotOpen[day] ? (
                  <div className="vh-hours-picker__custom">
                    <Field htmlFor={`ot-admin-custom-${day}`} label="Custom hours">
                      <Input
                        id={`ot-admin-custom-${day}`}
                        inputMode="decimal"
                        onChange={(event) =>
                          setCustomSlotInputs((old) => ({ ...old, [day]: event.target.value }))
                        }
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addCustomSlot(day);
                          }
                        }}
                        placeholder="e.g. 6 or 3.5"
                        value={customSlotInputs[day] ?? ''}
                      />
                    </Field>
                    <Button disabled={!customSlotDraftValid(day)} onClick={() => addCustomSlot(day)}>
                      Add
                    </Button>
                  </div>
                ) : (
                  <Button onClick={() => setCustomSlotOpen((old) => ({ ...old, [day]: true }))} variant="ghost">
                    + Add custom hours
                  </Button>
                )}
              </div>
            </Field>
          );
        })}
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
              disabled={!title.trim() || eventDays.length === 0 || allowedClasses.length === 0 || !slotSelectionValid}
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
                {day}: {(slotSelections[day] ?? []).join(', ')} hours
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
          <h2 className="vh-section__title">Clean up old events</h2>
        </div>
        <p className="vh-muted">
          Delete closed events older than a number of days, including their signups. Agents and
          Telegram group messages are kept.
        </p>
        <div className="vh-inline-form">
          <Field hint="1–3650 days" htmlFor="ot-admin-cleanup-days" label="Older than (days)">
            <Input
              id="ot-admin-cleanup-days"
              min={1}
              onChange={(event) => {
                setCleanupDays(event.target.value);
                setCleanupPreview(null);
                setConfirmCleanup(false);
              }}
              type="number"
              value={cleanupDays}
            />
          </Field>
          <Button
            disabled={
              !/^\d+$/.test(cleanupDays) ||
              Number(cleanupDays) < 1 ||
              Number(cleanupDays) > 3650
            }
            loading={action.busy}
            onClick={() => void previewCleanup()}
          >
            Preview cleanup
          </Button>
        </div>
        {cleanupPreview ? (
          cleanupPreview.events.length === 0 ? (
            <p className="vh-muted">
              No closed events older than {cleanupPreview.days} days. Nothing to clean.
            </p>
          ) : (
            <div className="vh-stack">
              <p>
                Delete <strong>{cleanupPreview.events.length}</strong> event(s) and{' '}
                <strong>{cleanupPreview.totalSignups}</strong> signup(s)? This cannot be undone.
              </p>
              {cleanupPreview.events.slice(0, 15).map((event) => (
                <div className="vh-row vh-row--between" key={event.id}>
                  <span>
                    {event.title} · {event.signupCount} signup(s)
                  </span>
                  <span className="vh-muted">
                    {event.basisLabel} {new Date(event.basis).toLocaleDateString()}
                  </span>
                </div>
              ))}
              {cleanupPreview.events.length > 15 ? (
                <p className="vh-muted">
                  …and {cleanupPreview.events.length - 15} more event(s).
                </p>
              ) : null}
              <div className="vh-form-actions">
                {confirmCleanup ? (
                  <>
                    <Button loading={action.busy} onClick={runCleanup} variant="danger">
                      Confirm delete
                    </Button>
                    <Button onClick={() => setConfirmCleanup(false)}>Cancel</Button>
                  </>
                ) : (
                  <Button onClick={() => setConfirmCleanup(true)} variant="danger">
                    Delete old events
                  </Button>
                )}
              </div>
            </div>
          )
        ) : null}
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
