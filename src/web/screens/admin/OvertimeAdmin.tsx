import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Modal,
  OptionChips,
  Select,
  Toast,
} from '../../components';
import {
  ALL_DAYS,
  DEFAULT_CLASS_CODES,
  defaultSlotsForDay,
  hourOptionsForDay,
} from '../../../domain/overtime/rules';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, apiText } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { downloadText } from '../../lib/download';

interface OvertimeEvent {
  id: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline: string | null;
  allowedClasses: string[];
  disabledDays: string[];
  groupChatId?: string;
}

interface Signup {
  id: number;
  day: string;
  hours: number;
  classType: string;
  confirmedAt?: string | null;
  agentName?: string;
  agent?: { agentName?: string };
}

interface EventStatus {
  event: OvertimeEvent;
  signups: Signup[];
  text: string;
  distinctAgents: number;
}

interface EventSummary {
  uniqueAgents: number;
  slots: unknown;
  totalHours: number;
  byClass: Record<string, number>;
  byDay: Record<string, number>;
}

interface AdminList {
  envAdmins: string[];
  dynamic: Array<{ telegramId: string; addedBy: string | null; createdAt: string; name?: string }>;
}

const CLASS_OPTIONS: readonly string[] = DEFAULT_CLASS_CODES;
const defaultSlots = defaultSlotsForDay;

function HoursPicker({
  day,
  value,
  onChange,
}: {
  day: string;
  value: number[];
  onChange: (next: number[]) => void;
}) {
  const [custom, setCustom] = useState('');
  const options = [...new Set([...hourOptionsForDay(day), ...value])].sort((a, b) => a - b);
  const customValue = Number(custom);
  const customValid =
    Boolean(custom.trim()) &&
    Number.isFinite(customValue) &&
    customValue > 0 &&
    customValue <= 999.9 &&
    Math.round(customValue * 10) === customValue * 10;
  const toggle = (hour: number) =>
    onChange(
      value.includes(hour)
        ? value.filter((item) => item !== hour)
        : [...value, hour].sort((a, b) => a - b),
    );
  const addCustom = () => {
    const parsed = Number(custom);
    if (
      !Number.isFinite(parsed) ||
      parsed <= 0 ||
      parsed > 999.9 ||
      Math.round(parsed * 10) !== parsed * 10
    ) {
      return;
    }
    if (!value.includes(parsed)) onChange([...value, parsed].sort((a, b) => a - b));
    setCustom('');
  };
  return (
    <div className="vh-hours-picker">
      <div className="vh-choice" role="group" aria-label={`${day} hours`}>
        {options.map((hour) => (
          <Button
            aria-pressed={value.includes(hour)}
            key={hour}
            onClick={() => toggle(hour)}
            variant="ghost"
          >
            {hour}h
          </Button>
        ))}
      </div>
      <div className="vh-hours-picker__custom">
        <Input
          aria-label={`Custom hours for ${day}`}
          inputMode="decimal"
          max="999.9"
          min="0.1"
          onChange={(event) => setCustom(event.target.value)}
          placeholder="Custom hours"
          step="0.1"
          type="number"
          value={custom}
        />
        <Button disabled={!customValid} onClick={addCustom} variant="outline">
          Add custom
        </Button>
      </div>
    </div>
  );
}

export function OvertimeAdmin() {
  const action = useAdminAction();
  const [events, setEvents] = useState<OvertimeEvent[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [status, setStatus] = useState<EventStatus | null>(null);
  const [summary, setSummary] = useState<EventSummary | null>(null);
  const [signups, setSignups] = useState<Signup[]>([]);
  const [admins, setAdmins] = useState<AdminList>({ envAdmins: [], dynamic: [] });
  const [currentAdmin, setCurrentAdmin] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const [title, setTitle] = useState('');
  const [days, setDays] = useState<string[]>(['Monday', 'Tuesday', 'Wednesday']);
  const [dayHours, setDayHours] = useState<Record<string, number[]>>({
    Monday: defaultSlotsForDay('Monday'),
    Tuesday: defaultSlotsForDay('Tuesday'),
    Wednesday: defaultSlotsForDay('Wednesday'),
  });
  const [maxAgents, setMaxAgents] = useState('10');
  const [deadline, setDeadline] = useState('');
  const [allowedClasses, setAllowedClasses] = useState<string[]>([...DEFAULT_CLASS_CODES]);
  const [groupChatId, setGroupChatId] = useState('');

  const [editTitle, setEditTitle] = useState('');
  const [editDays, setEditDays] = useState<string[]>([]);
  const [editDayHours, setEditDayHours] = useState<Record<string, number[]>>({});
  const [editMaxAgents, setEditMaxAgents] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [editAllowedClasses, setEditAllowedClasses] = useState<string[]>([]);
  const [confirmDayRemoval, setConfirmDayRemoval] = useState<{
    days: string[];
    count: number;
  } | null>(null);
  const [botUsername, setBotUsername] = useState('');
  const [closeReason, setCloseReason] = useState('manual');
  const [disabledDays, setDisabledDays] = useState<string[]>([]);
  const [cleanupDays, setCleanupDays] = useState('30');
  const [adminId, setAdminId] = useState('');
  const [adminName, setAdminName] = useState('');
  const [agents, setAgents] = useState<Array<{ telegramId: string; agentName: string }>>([]);
  const [renameAgentId, setRenameAgentId] = useState('');
  const [renameAgentName, setRenameAgentName] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      const [eventResult, adminResult, isAdminResult, agentResult] = await Promise.all([
        api<{ events: OvertimeEvent[] }>('/api/overtime/events'),
        api<AdminList>('/api/overtime/admins'),
        api<{ isAdmin: boolean }>('/api/overtime/is-admin'),
        api<{ agents: Array<{ telegramId: string; agentName: string }> }>('/api/overtime/agents').catch(() => ({ agents: [] })),
      ]);
      setEvents(eventResult.events);
      setAdmins(adminResult);
      setCurrentAdmin(isAdminResult.isAdmin);
      setAgents(agentResult.agents);
      if (!eventResult.events.some((event) => String(event.id) === selectedId)) {
        setSelectedId(eventResult.events[0] ? String(eventResult.events[0].id) : '');
      }
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : COPY.error);
    }
  }, [selectedId]);

  const loadEventDetails = useCallback(async () => {
    if (!selectedId) {
      setStatus(null);
      setSummary(null);
      setSignups([]);
      return;
    }
    try {
      const [nextStatus, nextSummary, nextSignups] = await Promise.all([
        api<EventStatus>(`/api/overtime/events/${selectedId}/status`),
        api<EventSummary>(`/api/overtime/events/${selectedId}/summary`),
        api<{ signups: Signup[] }>(`/api/overtime/events/${selectedId}/signups`),
      ]);
      setStatus(nextStatus);
      setSummary(nextSummary);
      setSignups(nextSignups.signups);
    } catch (error) {
      setStatus(null);
      setSummary(null);
      setSignups([]);
    }
  }, [selectedId]);

  const toLocalInput = (value: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 16);
  };

  const loadEditDraft = useCallback(
    (event: OvertimeEvent) => {
      setEditTitle(event.title);
      setEditDays([...event.days]);
      setEditDayHours(
        Object.fromEntries(event.days.map((day) => [day, [...(event.timeSlots[day] ?? [])]])),
      );
      setEditMaxAgents(event.maxAgents === null ? '' : String(event.maxAgents));
      setEditDeadline(toLocalInput(event.deadline));
      setEditAllowedClasses([...event.allowedClasses]);
    },
    [],
  );

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    void loadEventDetails();
  }, [loadEventDetails]);

  useEffect(() => {
    const selected = events.find((event) => String(event.id) === selectedId);
    if (selected) loadEditDraft(selected);
  }, [selectedId, events, loadEditDraft]);

  const updateDays = (next: string[]) => {
    setDays(next);
    setDayHours((current) =>
      Object.fromEntries(next.map((day) => [day, current[day] ?? defaultSlots(day)])),
    );
  };

  const editUpdateDays = (next: string[]) => {
    setEditDays(next);
    setEditDayHours((current) =>
      Object.fromEntries(next.map((day) => [day, current[day] ?? defaultSlots(day)])),
    );
  };

  const buildEditPatch = () => {
    const selected = events.find((event) => String(event.id) === selectedId);
    if (!selected) throw new Error('Select an event first.');
    const nextDays = [...editDays];
    const nextSlots = Object.fromEntries(
      nextDays.map((day) => [day, [...(editDayHours[day] ?? [])].sort((a, b) => a - b)]),
    );
    const nextMax = editMaxAgents.trim() ? Number(editMaxAgents) : null;
    const nextDeadline = editDeadline ? new Date(editDeadline).toISOString() : null;
    const nextClasses = [...editAllowedClasses];
    const patch: Record<string, unknown> = {};
    if (editTitle.trim() && editTitle.trim() !== selected.title) patch.title = editTitle.trim();
    if (nextDays.join('|') !== selected.days.join('|')) patch.days = nextDays;
    if (JSON.stringify(nextSlots) !== JSON.stringify(selected.timeSlots)) patch.timeSlots = nextSlots;
    if (nextMax !== selected.maxAgents) patch.maxAgents = nextMax;
    if (nextDeadline !== selected.deadline) patch.deadline = nextDeadline;
    if (nextClasses.join('|') !== selected.allowedClasses.join('|')) patch.allowedClasses = nextClasses;
    return patch;
  };

  const applyEdit = () => {
    void eventAction(async () => {
      const patch = buildEditPatch();
      if (!Object.keys(patch).length) throw new Error('No changes to save.');
      await api(`/api/overtime/events/${selectedId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
    }, 'Event updated.');
  };

  const requestEdit = () => {
    const selected = events.find((event) => String(event.id) === selectedId);
    if (!selected) {
      void action.run(async () => {
        throw new Error('Select an event first.');
      }, 'Select an event first.');
      return;
    }
    const patch = buildEditPatch();
    if (!('days' in patch)) {
      applyEdit();
      return;
    }
    const removed = selected.days.filter((day) => !editDays.includes(day));
    const affected = signups.filter((signup) => removed.includes(signup.day)).length;
    if (affected > 0) {
      setConfirmDayRemoval({ days: removed, count: affected });
      return;
    }
    applyEdit();
  };

  const eventPayload = () => {
    const parsedMax = maxAgents.trim() ? Number(maxAgents) : null;
    if (
      !title.trim() ||
      (parsedMax !== null && (!Number.isInteger(parsedMax) || parsedMax < 0))
    ) {
      throw new Error('Add a title and a whole-number capacity.');
    }
    if (!days.length) throw new Error('Select at least one day.');
    if (!allowedClasses.length) throw new Error('Select at least one class.');
    const timeSlots = Object.fromEntries(
      days.map((day) => [day, [...(dayHours[day] ?? [])].sort((a, b) => a - b)]),
    );
    if (Object.values(timeSlots).some((hours) => hours.length === 0)) {
      throw new Error('Select at least one time slot for every day.');
    }
    return {
      title: title.trim(),
      days,
      timeSlots,
      maxAgents: parsedMax,
      deadline: deadline ? new Date(deadline).toISOString() : null,
      allowedClasses,
      groupChatId: groupChatId.trim() || undefined,
    };
  };

  const eventAction = (task: () => Promise<unknown>, message: string) =>
    action.run(async () => {
      await task();
      await loadEvents();
      await loadEventDetails();
    }, message);

  return (
    <div className="vh-stack">
      <Toast message={loadError} tone="error" />
      <Toast message={action.error} tone="error" />
      <Toast message={action.message} />

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Create Event</h2>
          {currentAdmin ? <Badge accent>Overtime admin</Badge> : <Badge>Scope required</Badge>}
        </div>
        <div className="vh-form-grid">
          <Field label="Title" htmlFor="ot-title">
            <Input id="ot-title" onChange={(event) => setTitle(event.target.value)} value={title} />
          </Field>
          <Field hint="Leave blank for no signup limit." label="Capacity" htmlFor="ot-capacity">
            <Input
              id="ot-capacity"
              inputMode="numeric"
              onChange={(event) => setMaxAgents(event.target.value)}
              value={maxAgents}
            />
          </Field>
          <Field hint="Optional closing time." label="Deadline" htmlFor="ot-deadline">
            <Input
              id="ot-deadline"
              onChange={(event) => setDeadline(event.target.value)}
              type="datetime-local"
              value={deadline}
            />
          </Field>
          <Field hint="Optional. Used for the group announcement." label="Group chat ID" htmlFor="ot-chat">
            <Input
              id="ot-chat"
              onChange={(event) => setGroupChatId(event.target.value)}
              value={groupChatId}
            />
          </Field>
        </div>
        <div className="vh-section vh-stack">
          <Field label="Days" hint="Select one or more days">
            <OptionChips
              label="Event days"
              onChange={updateDays}
              options={ALL_DAYS}
              value={days}
            />
          </Field>
          <Field label="Time slots" hint="Weekdays: 2 or 4 hours. Weekends: 8, 10, 12, or add a custom value.">
            <div className="vh-stack">
              {days.map((day) => (
                <div className="vh-slot-row" key={day}>
                  <span className="vh-field__label">{day}</span>
                  <HoursPicker
                    day={day}
                    onChange={(next) => setDayHours((current) => ({ ...current, [day]: next }))}
                    value={dayHours[day] ?? []}
                  />
                </div>
              ))}
            </div>
          </Field>
          <Field label="Allowed classes" hint="Select the classes that may sign up">
            <OptionChips
              label="Allowed classes"
              onChange={setAllowedClasses}
              options={CLASS_OPTIONS}
              value={allowedClasses}
            />
          </Field>
        </div>
        <div className="vh-form-actions">
          <Button
            disabled={!title.trim()}
            loading={action.busy}
            onClick={() =>
              void eventAction(async () => {
                const created = await api<OvertimeEvent>('/api/overtime/events', {
                  method: 'POST',
                  body: JSON.stringify(eventPayload()),
                });
                setSelectedId(String(created.id));
                setTitle('');
              }, 'Event created.')
            }
            variant="primary"
          >
            Create Event
          </Button>
        </div>
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Edit Selected Event</h2>
          <span className="vh-muted">Changes are applied only to the selected event.</span>
        </div>
        <div className="vh-form-grid">
          <Field label="Title" htmlFor="ot-edit-title">
            <Input id="ot-edit-title" onChange={(event) => setEditTitle(event.target.value)} value={editTitle} />
          </Field>
          <Field label="Capacity" htmlFor="ot-edit-capacity">
            <Input
              id="ot-edit-capacity"
              inputMode="numeric"
              onChange={(event) => setEditMaxAgents(event.target.value)}
              value={editMaxAgents}
            />
          </Field>
          <Field label="Deadline" htmlFor="ot-edit-deadline">
            <Input
              id="ot-edit-deadline"
              onChange={(event) => setEditDeadline(event.target.value)}
              type="datetime-local"
              value={editDeadline}
            />
          </Field>
        </div>
        <div className="vh-section vh-stack">
          <Field label="Days" hint="Removing a day removes its signups after confirmation">
            <OptionChips
              label="Event days"
              onChange={editUpdateDays}
              options={ALL_DAYS}
              value={editDays}
            />
          </Field>
          <Field label="Time slots" hint="Weekdays: 2 or 4 hours. Weekends: 8, 10, 12, or add a custom value.">
            <div className="vh-stack">
              {editDays.map((day) => (
                <div className="vh-slot-row" key={day}>
                  <span className="vh-field__label">{day}</span>
                  <HoursPicker
                    day={day}
                    onChange={(next) => setEditDayHours((current) => ({ ...current, [day]: next }))}
                    value={editDayHours[day] ?? []}
                  />
                </div>
              ))}
            </div>
          </Field>
          <Field label="Allowed classes" hint="Select the classes that may sign up">
            <OptionChips
              label="Allowed classes"
              onChange={setEditAllowedClasses}
              options={CLASS_OPTIONS}
              value={editAllowedClasses}
            />
          </Field>
        </div>
        <div className="vh-form-actions">
          <Button disabled={!selectedId} loading={action.busy} onClick={requestEdit} variant="primary">
            Save Changes
          </Button>
        </div>
      </Card>

      <Card>
        <div className="vh-section__head">
          <h2 className="vh-section__title">Event Controls</h2>
          <Select
            aria-label="Selected event"
            onChange={(event) => setSelectedId(event.target.value)}
            value={selectedId}
          >
            <option value="">Select an event</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.title}
              </option>
            ))}
          </Select>
        </div>
        {status ? (
          <div className="vh-stack">
            <div className="vh-row">
              <Badge accent>{status.event.title}</Badge>
              <span className="vh-muted">
                {status.distinctAgents} distinct agents · {signups.length} signups
              </span>
            </div>
            <pre className="vh-report">{status.text}</pre>
          </div>
        ) : (
          <p className="vh-muted">Select an event to review its status.</p>
        )}

        <div className="vh-form-grid vh-section">
          <Field label="Bot username" htmlFor="ot-bot-username">
            <Input
              id="ot-bot-username"
              onChange={(event) => setBotUsername(event.target.value)}
              value={botUsername}
              placeholder="optional"
            />
          </Field>
          <Field label="Close reason" htmlFor="ot-close-reason">
            <Select
              id="ot-close-reason"
              onChange={(event) => setCloseReason(event.target.value)}
              value={closeReason}
            >
              <option value="manual">manual</option>
              <option value="deadline">deadline</option>
              <option value="capacity">capacity</option>
            </Select>
          </Field>
        </div>
        <Field label="Disabled days" hint="Select days to block for this event">
          <OptionChips
            label="Disabled days"
            onChange={setDisabledDays}
            options={ALL_DAYS}
            value={disabledDays}
          />
        </Field>
        <div className="vh-form-actions">
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() =>
              void eventAction(
                () =>
                  api(`/api/overtime/events/${selectedId}/publish`, {
                    method: 'POST',
                    body: JSON.stringify({ botUsername }),
                  }),
                'Announcement queued.',
              )
            }
          >
            Publish
          </Button>
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() =>
              void eventAction(
                () =>
                  api(`/api/overtime/events/${selectedId}/close`, {
                    method: 'POST',
                    body: JSON.stringify({ reason: closeReason }),
                  }),
                'Closure started.',
              )
            }
          >
            Begin Closure
          </Button>
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() =>
              void eventAction(
                () => api(`/api/overtime/events/${selectedId}/approve`, { method: 'POST' }),
                'Closure approved.',
              )
            }
            variant="primary"
          >
            Approve Closure
          </Button>
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() =>
              void eventAction(
                () =>
                  api(`/api/overtime/events/${selectedId}/disabled-days`, {
                    method: 'POST',
                    body: JSON.stringify({ days: disabledDays, botUsername }),
                  }),
                'Disabled days updated.',
              )
            }
          >
            Set Disabled Days
          </Button>
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() =>
              void action.run(async () => {
                const csv = await apiText(`/api/overtime/events/${selectedId}/export`);
                downloadText(`overtime-${selectedId}.csv`, csv, 'text/csv;charset=utf-8');
              }, 'CSV ready.')
            }
          >
            Export CSV
          </Button>
          <Button
            disabled={!selectedId}
            loading={action.busy}
            onClick={() => setConfirmCancel(true)}
            variant="danger"
          >
            Cancel Event
          </Button>
        </div>
      </Card>

      <div className="vh-admin-grid">
        <Card>
          <div className="vh-section__head">
            <h2 className="vh-section__title">Signups</h2>
            <Button
              disabled={!selectedId}
              loading={action.busy}
              onClick={() => void loadEventDetails()}
              variant="ghost"
            >
              Refresh
            </Button>
          </div>
          <DataTable
            columns={[
              {
                key: 'agent',
                header: 'Agent',
                render: (row) => row.agent?.agentName ?? row.agentName ?? String(row.id),
              },
              { key: 'day', header: 'Day', render: (row) => row.day },
              { key: 'hours', header: 'Hours', render: (row) => String(row.hours) },
              { key: 'class', header: 'Class', render: (row) => row.classType },
              {
                key: 'remove',
                header: 'Action',
                render: (row) => (
                  <Button
                    loading={action.busy}
                    onClick={() =>
                      void eventAction(
                        () => api(`/api/overtime/signups/${row.id}/remove`, { method: 'POST' }),
                        'Signup removed.',
                      )
                    }
                    variant="danger"
                  >
                    Remove
                  </Button>
                ),
              },
            ]}
            emptyTitle="No signups yet"
            getRowKey={(row) => row.id}
            rows={signups}
          />
        </Card>

        <Card>
          <h2 className="vh-section__title">Summary</h2>
          {summary ? (
            <div className="vh-grid vh-grid--3">
              <div className="vh-metric">
                <span className="vh-metric__value">{summary.uniqueAgents}</span>
                <span className="vh-metric__label">Unique agents</span>
              </div>
              <div className="vh-metric">
                <span className="vh-metric__value">{summary.totalHours}</span>
                <span className="vh-metric__label">Total hours</span>
              </div>
              <div className="vh-metric">
                <span className="vh-metric__value">{Object.keys(summary.byClass).length}</span>
                <span className="vh-metric__label">Classes</span>
              </div>
            </div>
          ) : (
            <p className="vh-muted">Select an event to see its summary.</p>
          )}
        </Card>
      </div>

      <div className="vh-admin-grid">
        <Card>
          <h2 className="vh-section__title">Overtime Admins</h2>
          <div className="vh-row">
            {admins.envAdmins.map((id) => (
              <Badge key={`env-${id}`}>{id}</Badge>
            ))}
            {admins.dynamic.map((admin) => (
              <Badge accent key={admin.telegramId}>
                {admin.name ?? admin.telegramId}
              </Badge>
            ))}
          </div>
          <div className="vh-inline-form vh-section">
            <Field label="Telegram ID" htmlFor="ot-admin-id">
              <Input
                id="ot-admin-id"
                inputMode="numeric"
                onChange={(event) => setAdminId(event.target.value)}
                value={adminId}
              />
            </Field>
            <Field label="Name" htmlFor="ot-admin-name">
              <Input
                id="ot-admin-name"
                onChange={(event) => setAdminName(event.target.value)}
                value={adminName}
              />
            </Field>
            <Button
              disabled={!adminId.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await api('/api/overtime/admins', {
                    method: 'POST',
                    body: JSON.stringify({ telegramId: adminId, name: adminName || undefined }),
                  });
                  setAdminId('');
                  setAdminName('');
                  await loadEvents();
                }, 'Admin added.')
              }
            >
              Add Admin
            </Button>
          </div>
          <div className="vh-row vh-section">
            {admins.dynamic.map((admin) => (
              <Button
                key={`remove-${admin.telegramId}`}
                loading={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await api(`/api/overtime/admins/${admin.telegramId}`, { method: 'DELETE' });
                    await loadEvents();
                  }, 'Admin removed.')
                }
                variant="ghost"
              >
                Remove {admin.telegramId}
              </Button>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="vh-section__title">Roster Names</h2>
          <p className="vh-muted">Saved roster names are locked for members. Admins can rename them here.</p>
          <div className="vh-inline-form vh-section">
            <Field label="Agent" htmlFor="ot-rename-agent">
              <Select
                id="ot-rename-agent"
                onChange={(event) => {
                  setRenameAgentId(event.target.value);
                  const agent = agents.find((item) => item.telegramId === event.target.value);
                  setRenameAgentName(agent?.agentName ?? '');
                }}
                value={renameAgentId}
              >
                <option value="">Select an agent</option>
                {agents.map((agent) => (
                  <option key={agent.telegramId} value={agent.telegramId}>
                    {agent.agentName} ({agent.telegramId})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="New name" htmlFor="ot-rename-name">
              <Input
                id="ot-rename-name"
                onChange={(event) => setRenameAgentName(event.target.value)}
                value={renameAgentName}
              />
            </Field>
            <Button
              disabled={!renameAgentId || !renameAgentName.trim()}
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  await api(`/api/overtime/agents/${renameAgentId}/rename`, {
                    method: 'POST',
                    body: JSON.stringify({ agentName: renameAgentName.trim() }),
                  });
                  await loadEvents();
                }, 'Roster name updated.')
              }
            >
              Rename Agent
            </Button>
          </div>
        </Card>
        <Card>
          <h2 className="vh-section__title">Cleanup</h2>
          <p className="vh-muted">Remove closed events older than the selected window.</p>
          <div className="vh-inline-form vh-section">
            <Field label="Days" htmlFor="ot-cleanup-days">
              <Input
                id="ot-cleanup-days"
                inputMode="numeric"
                onChange={(event) => setCleanupDays(event.target.value)}
                value={cleanupDays}
              />
            </Field>
            <Button
              loading={action.busy}
              onClick={() =>
                void action.run(async () => {
                  const result = await api<{ deleted: number; days: number }>('/api/overtime/cleanup', {
                    method: 'POST',
                    body: JSON.stringify({ days: Number(cleanupDays) }),
                  });
                  await loadEvents();
                  return result;
                }, 'Cleanup complete.')
              }
              variant="danger"
            >
              Run Cleanup
            </Button>
          </div>
        </Card>
      </div>

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirmDayRemoval(null)} variant="ghost">
              Keep Days
            </Button>
            <Button
              loading={action.busy}
              onClick={() => {
                setConfirmDayRemoval(null);
                applyEdit();
              }}
              variant="danger"
            >
              Remove Signups and Save
            </Button>
          </>
        }
        onClose={() => setConfirmDayRemoval(null)}
        open={confirmDayRemoval !== null}
        title="Remove event days"
      >
        <p className="vh-muted">
          Removing {confirmDayRemoval?.days.join(', ') ?? 'these days'} will permanently delete{' '}
          {confirmDayRemoval?.count ?? 0} signup(s). This cannot be undone.
        </p>
      </Modal>

      <Modal
        actions={
          <>
            <Button onClick={() => setConfirmCancel(false)} variant="ghost">
              Keep Event
            </Button>
            <Button
              loading={action.busy}
              onClick={() =>
                void eventAction(async () => {
                  await api(`/api/overtime/events/${selectedId}/cancel`, { method: 'POST' });
                  setConfirmCancel(false);
                  setSelectedId('');
                }, 'Event cancelled.')
              }
              variant="danger"
            >
              Cancel Event
            </Button>
          </>
        }
        onClose={() => setConfirmCancel(false)}
        open={confirmCancel}
        title="Cancel Event"
      >
        <p className="vh-muted">The event is deleted and its announcement is marked cancelled.</p>
      </Modal>
    </div>
  );
}
