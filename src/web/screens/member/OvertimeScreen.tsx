import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell, Badge, Button, Card, ErrorState, Field, Input, LoadingState, Tabs, Toast } from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, type Session } from '../../lib/api';
import { canManage, SCOPES } from '../../lib/session';
import { OvertimeAdmin } from '../admin/OvertimeAdmin';

interface Signup { id: number; eventId: number; eventTitle?: string; day: string; hours: number; classType: string; agentName?: string }
interface EventRow {
  id: number; title: string; days: string[]; timeSlots: Record<string, number[]>; maxAgents: number | null;
  deadline: string | null; allowedClasses: string[]; disabledDays: string[]; isOpen: boolean;
  isFull?: boolean; agentCount?: number; signedDays?: string[]; otherDays?: string[]; signups?: Signup[];
}
interface EventsResponse { agent: { agentName: string } | null; events: EventRow[] }
interface OvertimeScreenProps { onHome: () => void; session: Session }

export function OvertimeScreen({ onHome, session }: OvertimeScreenProps) {
  const [tab, setTab] = useState('open');
  const [events, setEvents] = useState<EventRow[]>([]);
  const [active, setActive] = useState<Signup[]>([]);
  const [history, setHistory] = useState<Signup[]>([]);
  const [agentName, setAgentName] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<number | null>(null);
  const [reviewSignup, setReviewSignup] = useState(false);
  const [reviewEvent, setReviewEvent] = useState(false);
  const [days, setDays] = useState<string[]>([]);
  const [hours, setHours] = useState<Record<string, number>>({});
  const [classType, setClassType] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dynamicAdmin, setDynamicAdmin] = useState(false);
  const action = useAdminAction();
  const isAdmin = dynamicAdmin || canManage(session, SCOPES.OVERTIME_ADMIN);

  const load = useCallback(async () => {
    try {
      const [open, mine] = await Promise.all([
        api<EventsResponse>('/api/overtime/events'), api<{ agent: { agentName: string } | null; active: Signup[]; history: Signup[]; isAdmin?: boolean }>('/api/overtime/me'),
      ]);
      setAgentName(mine.agent?.agentName ?? open.agent?.agentName ?? null);
      setDynamicAdmin(mine.isAdmin ?? false);
      setEvents(open.events);
      setActive(mine.active);
      setHistory(mine.history);
      setLoadError('');
    } catch (error) { setLoadError(error instanceof Error ? error.message : 'Could not load overtime.'); }
    finally { setLoaded(true); }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const event = events.find((row) => row.id === selectedEvent) ?? null;
  const selectableDays = useMemo(() => event?.days.filter((day) => !event.disabledDays.includes(day) && !event.signedDays?.includes(day) && !event.otherDays?.includes(day)) ?? [], [event]);

  const registerName = async () => {
    if (nameInput.trim().length < 2) return;
    setBusy(true);
    try {
      const saved = await api<{ agentName: string }>('/api/overtime/profile', { method: 'POST', body: JSON.stringify({ agentName: nameInput.trim() }) });
      setAgentName(saved.agentName);
    } catch (error) { await action.run(async () => { throw error; }, 'Name saved.'); }
    finally { setBusy(false); }
  };

  const signup = async () => {
    if (!event || !classType || days.length === 0) return;
    setBusy(true);
    try {
      const result = await api<{ results: Array<{ day: string; status: string }> }>('/api/overtime/signup', {
        method: 'POST', body: JSON.stringify({ eventId: event.id, agentName: agentName ? undefined : nameInput.trim(), selections: days.map((day) => ({ day, hours: hours[day] })), classType }),
      });
      const failures = result.results.filter((item) => !['created', 'exists'].includes(item.status));
      if (failures.length) throw new Error(`Some days could not be saved: ${failures.map((row) => `${row.day} (${row.status.replaceAll('_', ' ')})`).join(', ')}`);
      setSelectedEvent(null); setDays([]); setHours({}); setClassType(''); setReviewSignup(false);
      await load();
    } catch (error) { await action.run(async () => { throw error; }, 'Signup submitted.'); }
    finally { setBusy(false); }
  };

  const chooseEvent = (id: number) => {
    setSelectedEvent(id); setDays([]); setHours({}); setClassType(''); setReviewSignup(false);
  };

  if (loadError && events.length === 0) return <AppShell eyebrow="Extra shift signups" onHome={onHome} showBack title="Overtime"><ErrorState body={loadError} onRetry={() => void load()} title="Overtime unavailable" /></AppShell>;
  if (!loaded && !loadError) return <AppShell eyebrow="Extra shift signups" onHome={onHome} showBack title="Overtime"><LoadingState /></AppShell>;

  return <AppShell eyebrow="Extra shift signups" onHome={onHome} showBack subtitle="Sign up for open shifts and keep track of your commitments." title="Overtime">
    <Toast message={loadError || action.error} tone="error" /><Toast message={action.message} />
    <Tabs items={[{ id: 'open', label: 'Open shifts' }, { id: 'mine', label: 'My signups' }, ...(isAdmin ? [{ id: 'admin', label: 'Manage' }] : [])]} label="Overtime sections" value={tab} onChange={setTab} />
    {tab === 'open' && !agentName ? <Card className="vh-stack">
      <h2 className="vh-section__title">Set your agent name</h2>
      <p className="vh-muted">Enter your name exactly as it appears on the roster. It is saved to your Telegram account once and cannot be changed in the Miniapp.</p>
      <Field htmlFor="ot-agent-name" label="Agent name"><Input autoComplete="name" id="ot-agent-name" maxLength={100} onChange={(e) => setNameInput(e.target.value)} value={nameInput} /></Field>
      <Button loading={busy} onClick={() => void registerName()} variant="primary">Save name</Button>
    </Card> : null}
    {tab === 'open' && agentName ? <div className="vh-stack">
      <Card compact><div className="vh-row vh-row--between"><span><span className="vh-field__label">Roster name</span><br />{agentName}</span><Badge>Saved</Badge></div></Card>
      {events.length ? events.map((row) => <Card className="vh-stack" key={row.id}>
        <div className="vh-section__head"><h2 className="vh-section__title">{row.title}</h2><Badge>{row.isFull ? 'Full' : row.maxAgents ? `${row.agentCount}/${row.maxAgents} agents` : 'Open'}</Badge></div>
        <p className="vh-muted">{row.days.join(' · ')}{row.deadline ? ` · Closes ${new Date(row.deadline).toLocaleString()}` : ''}</p>
        <p className="vh-muted">Allowed classes: {row.allowedClasses.join(', ')}</p>
        {row.signedDays?.length ? <p className="vh-muted">Already signed: {row.signedDays.join(', ')}</p> : null}
        {row.otherDays?.length ? <p className="vh-muted">Unavailable in another open OT: {row.otherDays.join(', ')}</p> : null}
        {selectedEvent === row.id ? <div className="vh-stack">
          <Field label="Choose days"><div className="vh-choice">{selectableDays.map((day) => <Button aria-pressed={days.includes(day)} key={day} onClick={() => setDays((old) => old.includes(day) ? old.filter((x) => x !== day) : [...old, day])} variant="ghost">{day}</Button>)}</div></Field>
          {days.map((day) => <Field key={day} label={`${day} hours`}><select className="vh-field__control" onChange={(e) => setHours((old) => ({ ...old, [day]: Number(e.target.value) }))} value={hours[day] ?? ''}><option value="">Select hours</option>{(row.timeSlots[day] ?? []).map((slot) => <option key={slot} value={slot}>{slot} hours</option>)}</select></Field>)}
          <Field label="Class"><select className="vh-field__control" onChange={(e) => setClassType(e.target.value)} value={classType}><option value="">Select class</option>{row.allowedClasses.map((code) => <option key={code}>{code}</option>)}</select></Field>
          {!reviewSignup ? <><p className="vh-muted">Confirmed signups are commitments and cannot be cancelled in the Miniapp.</p><div className="vh-form-actions"><Button disabled={!days.length || days.some((day) => !hours[day]) || !classType} onClick={() => setReviewSignup(true)} variant="primary">Review signup</Button><Button onClick={() => setSelectedEvent(null)}>Back</Button></div></> : <Card className="vh-stack"><h3>Confirm your OT commitment</h3><p>{agentName} · {classType}</p>{days.map((day) => <p key={day}>{day} · {hours[day]} hrs</p>)}<p className="vh-muted">After confirmation, you cannot cancel these signups in the Miniapp. Contact an admin if you need a change.</p><div className="vh-form-actions"><Button loading={busy} onClick={() => void signup()} variant="primary">Confirm and submit</Button><Button onClick={() => setReviewSignup(false)}>Edit selections</Button></div></Card>}
        </div> : <Button disabled={row.isFull || selectableDays.length === 0} onClick={() => chooseEvent(row.id)} variant="primary">{row.isFull ? 'Event full' : 'Sign up'}</Button>}
      </Card>) : <Card><p className="vh-muted">No open overtime signups right now.</p></Card>}
    </div> : null}
    {tab === 'mine' ? <div className="vh-stack">
      <h2 className="vh-section__title">Active signups</h2>{active.length ? active.map((row) => <Card compact key={row.id}><strong>{row.eventTitle ?? 'Overtime'}</strong><p className="vh-muted">{row.day} · {row.hours} hrs · {row.classType}</p></Card>) : <Card><p className="vh-muted">No active signups.</p></Card>}
      <h2 className="vh-section__title">Closed OT history</h2>{history.length ? history.map((row) => <Card compact key={row.id}><strong>{row.eventTitle ?? 'Overtime'}</strong><p className="vh-muted">{row.day} · {row.hours} hrs · {row.classType}</p></Card>) : <Card><p className="vh-muted">No closed OT history.</p></Card>}
      <p className="vh-muted">To change a confirmed signup, contact an overtime admin.</p>
    </div> : null}
    {tab === 'admin' && isAdmin ? (
      <OvertimeAdmin onChanged={() => void load()} />
    ) : null}
  </AppShell>;
}
