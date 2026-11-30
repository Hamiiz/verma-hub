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
  Select,
  Skeleton,
  Tabs,
  Toast,
} from '../../components';
import { canRenameAgent, DEFAULT_CLASS_CODES } from '../../../domain/overtime/rules';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, type Session } from '../../lib/api';
import { COPY } from '../../lib/copy';
import { canManage, SCOPES } from '../../lib/session';
import { telegramWebApp } from '../../lib/telegram';

interface OvertimeEvent {
  id: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline: string | null;
  allowedClasses: string[];
  disabledDays: string[];
  isOpen?: boolean;
}

interface OvertimeAgent {
  telegramId: string;
  telegramUsername: string | null;
  agentName: string;
  createdAt: string;
}

interface SignupRow {
  id: number;
  day: string;
  hours: number;
  classType: string;
  confirmedAt: string;
  event: {
    id: number;
    title: string;
    isOpen: boolean;
    deadline: string | null;
  };
}

interface SignupResponse {
  result:
    | 'created'
    | 'exists'
    | 'gone'
    | 'closed'
    | 'day_disabled'
    | 'class_not_allowed'
    | 'duplicate_day'
    | 'full'
    | 'invalid_day'
    | 'invalid_hours'
    | 'deadline_passed';
}

type OvertimeTab = 'events' | 'mine' | 'agent';

interface OvertimeScreenProps {
  session: Session;
  onHome: () => void;
}

const DEFAULT_CLASSES = [...DEFAULT_CLASS_CODES];

const resultMessages: Record<SignupResponse['result'], string> = {
  created: 'Signup saved.',
  exists: 'That day is already saved.',
  gone: 'That event is no longer available.',
  closed: 'That event is closed.',
  day_disabled: 'That day is unavailable.',
  class_not_allowed: 'That class is not available.',
  duplicate_day: 'You already have another open event that day.',
  full: 'That event is full.',
  invalid_day: 'That day is no longer part of this event.',
  invalid_hours: 'That time is no longer available.',
  deadline_passed: 'The signup deadline has passed.',
};

export function OvertimeScreen({ session, onHome }: OvertimeScreenProps) {
  const action = useAdminAction();
  const [tab, setTab] = useState<OvertimeTab>('events');
  const [events, setEvents] = useState<OvertimeEvent[]>([]);
  const [signups, setSignups] = useState<{ active: SignupRow[]; closed: SignupRow[] }>({
    active: [],
    closed: [],
  });
  const [agent, setAgent] = useState<OvertimeAgent | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<OvertimeEvent | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [blockedDays, setBlockedDays] = useState<string[]>([]);
  const [agentName, setAgentName] = useState('');
  const [day, setDay] = useState('');
  const [hours, setHours] = useState('');
  const [classType, setClassType] = useState('');
  const [agentUsername, setAgentUsername] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const canChangeAgentName = canManage(session, SCOPES.OVERTIME_ADMIN);
  const agentNameLocked = Boolean(agent) && !canChangeAgentName;
  const agentNameChangeAllowed = canRenameAgent(
    agent?.agentName,
    agentName || '',
    canChangeAgentName,
  );

  const load = useCallback(async () => {
    try {
      const [eventResult, signupResult, agentResult] = await Promise.all([
        api<{ events: OvertimeEvent[] }>('/api/overtime/events'),
        api<{ active: SignupRow[]; closed: SignupRow[] }>('/api/overtime/my'),
        api<OvertimeAgent | null>('/api/overtime/agent'),
      ]);
      setEvents(eventResult.events);
      setSignups(signupResult);
      setAgent(agentResult);
      setSelectedId((current) =>
        eventResult.events.some((event) => String(event.id) === current)
          ? current
          : String(eventResult.events[0]?.id ?? ''),
      );
      const user = telegramWebApp()?.initDataUnsafe.user;
      setAgentName(agentResult?.agentName || user?.first_name || '');
      setAgentUsername(agentResult?.telegramUsername || user?.username || '');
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

  useEffect(() => {
    let active = true;
    if (!selectedId) {
      setSelectedEvent(null);
      setBlockedDays([]);
      setDetailLoading(false);
      return () => {
        active = false;
      };
    }
    setSelectedEvent(null);
    setDetailLoading(true);
    void Promise.all([
      api<OvertimeEvent>(`/api/overtime/events/${selectedId}`),
      api<{ days: string[] }>(`/api/overtime/days-blocked?eventId=${selectedId}`),
    ])
      .then(([eventResult, blockedResult]) => {
        if (!active) return;
        setSelectedEvent(eventResult);
        setBlockedDays(blockedResult.days);
        setDay((current) =>
          eventResult.days.includes(current) && !blockedResult.days.includes(current)
            ? current
            : eventResult.days.find((item) => !blockedResult.days.includes(item)) ?? '',
        );
        setClassType((current) =>
          (eventResult.allowedClasses.length ? eventResult.allowedClasses : DEFAULT_CLASSES).includes(current)
            ? current
            : (eventResult.allowedClasses.length ? eventResult.allowedClasses : DEFAULT_CLASSES)[0] ?? '',
        );
        const firstSlot = Object.values(eventResult.timeSlots).flat()[0];
        setHours((current) => current || (firstSlot === undefined ? '' : String(firstSlot)));
      })
      .catch(() => {
        if (!active) return;
        setSelectedEvent(null);
        setBlockedDays([]);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId]);

  const signup = () =>
    action.run(async () => {
      const response = await api<SignupResponse>('/api/overtime/signup', {
        method: 'POST',
        body: JSON.stringify({
          eventId: Number(selectedId),
          agentName: agentName.trim(),
          day,
          hours: Number(hours),
          classType,
        }),
      });
      if (response.result !== 'created' && response.result !== 'exists') {
        throw new Error(resultMessages[response.result]);
      }
      await load();
    }, 'Signup saved.');

  const saveAgent = () =>
    action.run(async () => {
      await api('/api/overtime/agents', {
        method: 'POST',
        body: JSON.stringify({
          agentName: agentName.trim(),
          username: agentUsername.trim() || null,
        }),
      });
      await load();
    }, 'Agent name saved.');

  const slotOptions = Object.entries(selectedEvent?.timeSlots ?? {}).flatMap(([label, values]) =>
    values.map((value) => ({ label: `${label} · ${value}h`, value: String(value) })),
  );
  const classOptions = selectedEvent?.allowedClasses.length
    ? selectedEvent.allowedClasses
    : DEFAULT_CLASSES;

  if (!loaded) {
    return (
      <AppShell
        eyebrow="Overtime"
        subtitle="Review open events, save your roster name and manage signups."
        title="Overtime"
      >
        <LoadingState />
      </AppShell>
    );
  }

  return (
    <AppShell
      eyebrow="Overtime"
      subtitle="Review open events, save your roster name and manage signups."
      title="Overtime"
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
        items={[
          { id: 'events', label: 'Events' },
          { id: 'mine', label: 'My Signups' },
          { id: 'agent', label: 'Agent' },
        ]}
        label="Overtime sections"
        onChange={(value) => setTab(value as OvertimeTab)}
        value={tab}
      />

      {tab === 'events' ? (
        <div className="vh-section vh-stack">
          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Open events</h2>
              <Badge>{events.length} open</Badge>
            </div>
            <div className="vh-row">
              {events.map((event) => (
                <Button
                  key={event.id}
                  onClick={() => setSelectedId(String(event.id))}
                  variant={selectedId === String(event.id) ? 'primary' : 'ghost'}
                >
                  {event.title}
                </Button>
              ))}
            </div>
          </Card>

          {detailLoading ? (
            <Card>
              <div className="vh-stack">
                <Skeleton />
                <Skeleton width="70%" />
              </div>
            </Card>
          ) : selectedEvent ? (
            <Card>
              <div className="vh-section__head">
                <h2 className="vh-section__title">{selectedEvent.title}</h2>
                <Badge accent>Event {selectedEvent.id}</Badge>
              </div>
              <div className="vh-row">
                <span className="vh-muted">Days</span>
                {selectedEvent.days.map((item) => (
                  <Badge key={item}>{item}</Badge>
                ))}
              </div>
              <div className="vh-row vh-section">
                <span className="vh-muted">Capacity</span>
                <span>{selectedEvent.maxAgents ?? 'Open'}</span>
                <span className="vh-muted">Deadline</span>
                <span>
                  {selectedEvent.deadline
                    ? new Date(selectedEvent.deadline).toLocaleString()
                    : 'No deadline'}
                </span>
              </div>
              {blockedDays.length ? (
                <div className="vh-row vh-section">
                  <span className="vh-muted">Booked elsewhere</span>
                  {blockedDays.map((item) => (
                    <Badge key={item}>{item}</Badge>
                  ))}
                </div>
              ) : null}

              <div className="vh-form-grid vh-form-grid--three vh-section">
                <Field
                  hint={
                    agentNameLocked
                      ? 'Saved on your profile. Ask an overtime admin to change it.'
                      : 'Use the exact name from the overtime roster.'
                  }
                  htmlFor="ot-agent-name"
                  label="Roster name"
                >
                  <Input
                    disabled={agentNameLocked}
                    id="ot-agent-name"
                    onChange={(event) => setAgentName(event.target.value)}
                    value={agentName}
                  />
                </Field>
                <Field htmlFor="ot-day" label="Day">
                  <Select id="ot-day" onChange={(event) => setDay(event.target.value)} value={day}>
                    <option value="">Select a day</option>
                    {selectedEvent.days.map((item) => (
                      <option disabled={blockedDays.includes(item)} key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field htmlFor="ot-hours" label="Hours">
                  <Select
                    id="ot-hours"
                    onChange={(event) => setHours(event.target.value)}
                    value={hours}
                  >
                    <option value="">Select hours</option>
                    {slotOptions.map((slot) => (
                      <option key={`${slot.label}-${slot.value}`} value={slot.value}>
                        {slot.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field htmlFor="ot-class" label="Class">
                  <Select
                    id="ot-class"
                    onChange={(event) => setClassType(event.target.value)}
                    value={classType}
                  >
                    {classOptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <div className="vh-form-actions">
                <Button
                  disabled={
                    !agentName.trim() || !agentNameChangeAllowed || !day || !hours || !classType
                  }
                  loading={action.busy}
                  onClick={() => void signup()}
                  variant="primary"
                >
                  Sign Up
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="vh-section">
              <p className="vh-muted">No open events yet.</p>
            </Card>
          )}
        </div>
      ) : null}

      {tab === 'mine' ? (
        <div className="vh-section vh-stack">
          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Active signups</h2>
              <Badge accent>{signups.active.length}</Badge>
            </div>
            <DataTable
              columns={[
                {
                  key: 'event',
                  header: 'Event',
                  render: (row) => row.event.title,
                },
                { key: 'day', header: 'Day', render: (row) => row.day },
                { key: 'hours', header: 'Hours', render: (row) => String(row.hours) },
                { key: 'class', header: 'Class', render: (row) => row.classType },
              ]}
              emptyTitle="No active signups"
              getRowKey={(row) => `active-${row.id}`}
              rows={signups.active}
            />
          </Card>
          <Card>
            <div className="vh-section__head">
              <h2 className="vh-section__title">Closed signups</h2>
              <Badge>{signups.closed.length}</Badge>
            </div>
            <DataTable
              columns={[
                {
                  key: 'event',
                  header: 'Event',
                  render: (row) => row.event.title,
                },
                { key: 'day', header: 'Day', render: (row) => row.day },
                { key: 'hours', header: 'Hours', render: (row) => String(row.hours) },
                {
                  key: 'confirmed',
                  header: 'Recorded',
                  render: (row) => new Date(row.confirmedAt).toLocaleDateString(),
                },
              ]}
              emptyTitle="No closed signups"
              getRowKey={(row) => `closed-${row.id}`}
              rows={signups.closed}
            />
          </Card>
        </div>
      ) : null}

      {tab === 'agent' ? (
        <Card className="vh-section">
          <div className="vh-section__head">
            <h2 className="vh-section__title">Roster identity</h2>
            {agent ? (
              <Badge accent>{agentNameLocked ? 'Saved · locked' : 'Saved'}</Badge>
            ) : (
              <Badge>Not saved</Badge>
            )}
          </div>
          <p className="vh-muted">
            {agentNameLocked
              ? 'Your roster name is saved and locked. Contact an overtime admin to change it.'
              : 'Use the exact name from the overtime roster.'}
          </p>
          <div className="vh-form-grid vh-section">
            <Field htmlFor="ot-agent-roster" label="Agent name">
              <Input
                disabled={agentNameLocked}
                id="ot-agent-roster"
                onChange={(event) => setAgentName(event.target.value)}
                value={agentName}
              />
            </Field>
            <Field htmlFor="ot-agent-username" label="Username">
              <Input
                id="ot-agent-username"
                onChange={(event) => setAgentUsername(event.target.value)}
                value={agentUsername}
              />
            </Field>
          </div>
          <div className="vh-form-actions">
            <Button
              disabled={!agentName.trim() || !agentNameChangeAllowed}
              loading={action.busy}
              onClick={() => void saveAgent()}
              variant="primary"
            >
              Save Agent
            </Button>
          </div>
          <div className="vh-stack vh-section">
            <span className="vh-field__label">Telegram ID</span>
            <code className="vh-mono">{session.telegramId}</code>
          </div>
        </Card>
      ) : null}
    </AppShell>
  );
}
