import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell, Badge, Button, Card, ErrorState, Field, Input, LoadingState, Tabs, Toast } from '../../components';
import { useAdminAction } from '../../hooks/useAdminAction';
import { api, type Session } from '../../lib/api';
import { canManage, SCOPES } from '../../lib/session';
import { downloadText } from '../../lib/download';

interface Signup { id: number; eventId: number; eventTitle?: string; day: string; hours: number; classType: string; agentName?: string }
interface EventRow {
  id: number; title: string; days: string[]; timeSlots: Record<string, number[]>; maxAgents: number | null;
  deadline: string | null; allowedClasses: string[]; disabledDays: string[]; isOpen: boolean;
  isFull?: boolean; agentCount?: number; signedDays?: string[]; otherDays?: string[]; signups?: Signup[];
}
interface EventsResponse { agent: { agentName: string } | null; events: EventRow[] }
interface OvertimeScreenProps { onHome: () => void; session: Session }
const DAY_LIST = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const CLASSES = ['TOPLIST', 'IB', 'DIALER', 'SUPERVISOR'];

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
  const [adminEvents, setAdminEvents] = useState<(EventRow & { signups?: Signup[] })[]>([]);
  const [dynamicAdmin, setDynamicAdmin] = useState(false);
  const [title, setTitle] = useState('');
  const [eventDays, setEventDays] = useState<string[]>([]);
  const [slotInputs, setSlotInputs] = useState<Record<string, string>>({});
  const [maxAgents, setMaxAgents] = useState('');
  const [deadline, setDeadline] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [pendingAction, setPendingAction] = useState<{ path: string; label: string } | null>(null);
  const [adminIds, setAdminIds] = useState<Array<{ telegramId: string; telegramUsername: string | null; telegramName: string | null }>>([]);
  const [newAdminId, setNewAdminId] = useState('');
  const [adminClasses, setAdminClasses] = useState<string[]>(CLASSES);
  const action = useAdminAction();
  const isAdmin = dynamicAdmin || canManage(session, SCOPES.OVERTIME_ADMIN) || canManage(session, SCOPES.PLATFORM_ADMIN);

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

  const loadAdmin = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const [nextEvents, admins] = await Promise.all([
        api<Array<EventRow & { signups?: Signup[] }>>('/api/overtime/admin/events'),
        api<Array<{ telegramId: string; telegramUsername: string | null; telegramName: string | null }>>('/api/overtime/admin/admins'),
      ]);
      setAdminEvents(nextEvents); setAdminIds(admins);
    }
    catch (error) { setLoadError(error instanceof Error ? error.message : 'Could not load admin events.'); }
  }, [isAdmin]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadAdmin(); }, [loadAdmin]);
  const event = events.find((row) => row.id === selectedEvent) ?? null;
  const selectableDays = useMemo(() => event?.days.filter((day) => !event.disabledDays.includes(day) && !event.signedDays?.includes(day) && !event.otherDays?.includes(day)) ?? [], [event]);
  const slotInputValid = eventDays.every((day) => {
    const value = slotInputs[day]?.trim();
    return !value || value.split(',').every((part) => part.trim() && Number.isFinite(Number(part)) && Number(part) > 0);
  });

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

  const publishEvent = async () => {
    if (!title.trim() || eventDays.length === 0 || adminClasses.length === 0) return;
    await action.run(async () => {
      const timeSlots = Object.fromEntries(eventDays.map((day) => {
        const defaults = ['Saturday', 'Sunday'].includes(day) ? [8, 10, 12] : [2, 4];
        const values = slotInputs[day]?.split(',').map((value) => Number(value.trim())).filter((value) => Number.isFinite(value) && value > 0);
        return [day, values?.length ? values : defaults];
      }));
      await api(editingId ? `/api/overtime/admin/events/${editingId}` : '/api/overtime/admin/events', { method: editingId ? 'PATCH' : 'POST', body: JSON.stringify({ title: title.trim(), days: eventDays, timeSlots, maxAgents: maxAgents ? Number(maxAgents) : null, deadline: deadline ? new Date(deadline).toISOString() : null, allowedClasses: adminClasses }) });
      setTitle(''); setEventDays([]); setSlotInputs({}); setMaxAgents(''); setDeadline(''); setEditingId(null); setReviewEvent(false); await Promise.all([load(), loadAdmin()]);
    }, editingId ? 'Event updated.' : 'Event published.');
  };

  const editEvent = (row: EventRow) => {
    setEditingId(row.id); setTitle(row.title); setEventDays(row.days);
    setSlotInputs(Object.fromEntries(row.days.map((day) => [day, (row.timeSlots[day] ?? []).join(', ')])));
    setMaxAgents(row.maxAgents?.toString() ?? ''); setAdminClasses(row.allowedClasses.length ? row.allowedClasses : CLASSES);
    if (row.deadline) {
      const date = new Date(row.deadline); date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
      setDeadline(date.toISOString().slice(0, 16));
    } else setDeadline('');
    setReviewEvent(false); window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const adminAction = (path: string, method: string, body?: unknown) => action.run(async () => {
    await api(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    await Promise.all([load(), loadAdmin()]);
  }, 'Overtime updated.');
  const confirmPendingAction = () => {
    if (!pendingAction) return;
    const current = pendingAction;
    void adminAction(current.path, current.path.includes('/signups/') ? 'DELETE' : 'POST').then(() => setPendingAction(null));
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
    {tab === 'admin' && isAdmin ? <div className="vh-stack">
      <Card className="vh-stack"><h2 className="vh-section__title">{editingId ? 'Edit overtime event' : 'Create overtime event'}</h2><Field htmlFor="ot-title" label="Title"><Input id="ot-title" onChange={(e) => setTitle(e.target.value)} value={title} /></Field>
        <Field label="Available days"><div className="vh-choice">{DAY_LIST.map((day) => <Button aria-pressed={eventDays.includes(day)} key={day} onClick={() => setEventDays((old) => old.includes(day) ? old.filter((x) => x !== day) : [...old, day])} variant="ghost">{day}</Button>)}</div></Field>
        {eventDays.map((day) => <Field htmlFor={`ot-slots-${day}`} key={day} label={`${day} hour options`} hint="Enter hours separated by commas"><Input id={`ot-slots-${day}`} inputMode="decimal" onChange={(e) => setSlotInputs((old) => ({ ...old, [day]: e.target.value }))} placeholder={['Saturday', 'Sunday'].includes(day) ? '8, 10, 12' : '2, 4'} value={slotInputs[day] ?? ''} /></Field>)}
        <Field htmlFor="ot-capacity" label="Capacity" hint="Leave empty for unlimited"><Input id="ot-capacity" min="1" onChange={(e) => setMaxAgents(e.target.value)} type="number" value={maxAgents} /></Field>
        <Field htmlFor="ot-deadline" label="Signup deadline" hint="Optional"><Input id="ot-deadline" onChange={(e) => setDeadline(e.target.value)} type="datetime-local" value={deadline} /></Field>
        <Field label="Allowed classes"><div className="vh-choice">{CLASSES.map((code) => <Button aria-pressed={adminClasses.includes(code)} key={code} onClick={() => setAdminClasses((old) => old.includes(code) ? old.filter((x) => x !== code) : [...old, code])} variant="ghost">{code}</Button>)}</div></Field>
        {!reviewEvent ? <div className="vh-form-actions"><Button disabled={!title.trim() || !eventDays.length || !adminClasses.length || !slotInputValid} onClick={() => setReviewEvent(true)} variant="primary">Review event</Button>{editingId ? <Button onClick={() => { setEditingId(null); setTitle(''); setEventDays([]); setSlotInputs({}); setMaxAgents(''); setDeadline(''); }}>Cancel edit</Button> : null}</div> : <Card className="vh-stack"><h3>Review event before publishing</h3><p><strong>{title}</strong></p>{eventDays.map((day) => <p key={day}>{day}: {slotInputs[day] || (['Saturday', 'Sunday'].includes(day) ? '8, 10, 12' : '2, 4')} hours</p>)}<p>Capacity: {maxAgents || 'Unlimited'}</p><p>Deadline: {deadline ? new Date(deadline).toLocaleString() : 'None'}</p><p>Allowed classes: {adminClasses.join(', ')}</p><div className="vh-form-actions"><Button loading={action.busy} onClick={() => void publishEvent()} variant="primary">{editingId ? 'Save event changes' : 'Publish event'}</Button><Button onClick={() => setReviewEvent(false)}>Edit event</Button></div></Card>}
      </Card>
      <h2 className="vh-section__title">Events</h2>
      {adminEvents.map((row) => <Card className="vh-stack" key={row.id}><div className="vh-section__head"><strong>{row.title}</strong><Badge>{row.isOpen ? 'Open' : 'Closed'}</Badge></div>
        <p className="vh-muted">{row.days.join(' · ')}</p>
        <div className="vh-form-actions"><Button onClick={() => void action.run(async () => { const report = await api<{ csv: string }>(`/api/overtime/admin/events/${row.id}/report`); downloadText(`ot-${row.id}.csv`, report.csv, 'text/csv'); }, 'CSV exported.')}>Export CSV</Button>{row.isOpen ? <Button onClick={() => editEvent(row)}>Edit event</Button> : null}
          {row.isOpen ? <><Button onClick={() => void adminAction(`/api/overtime/admin/events/${row.id}/disabled-days`, 'PATCH', { days: row.disabledDays?.length ? [] : row.days })}>{row.disabledDays?.length ? 'Reopen days' : 'Disable all days'}</Button><Button onClick={() => setPendingAction({ path: `/api/overtime/admin/events/${row.id}/close`, label: `Close signups for ${row.title}? This sends the list to admins for review.` })} variant="danger">Close for review</Button></> : <Button onClick={() => setPendingAction({ path: `/api/overtime/admin/events/${row.id}/approve-closure`, label: `Publish the final signup list for ${row.title} to the group?` })} variant="primary">Approve final list</Button>}</div>
        {row.signups?.map((signup) => <div className="vh-row vh-row--between" key={signup.id}><span>{signup.agentName} · {signup.day} · {signup.hours} hrs · {signup.classType}</span><Button onClick={() => setPendingAction({ path: `/api/overtime/admin/events/${row.id}/signups/${signup.id}`, label: `Remove ${signup.agentName}'s ${signup.day} signup? They will be notified.` })} variant="danger">Remove</Button></div>)}
        {pendingAction?.path.includes(`/events/${row.id}/`) ? <Card className="vh-stack"><p>{pendingAction.label}</p><div className="vh-form-actions"><Button loading={action.busy} onClick={confirmPendingAction} variant="danger">Confirm</Button><Button onClick={() => setPendingAction(null)}>Cancel</Button></div></Card> : null}
      </Card>)}
      <Card className="vh-stack"><h2 className="vh-section__title">Overtime admins</h2>
        <Field htmlFor="ot-admin-id" label="Telegram user ID"><Input id="ot-admin-id" inputMode="numeric" onChange={(e) => setNewAdminId(e.target.value)} value={newAdminId} /></Field>
        <Button disabled={!/^\d+$/.test(newAdminId)} onClick={() => void action.run(async () => { await api('/api/overtime/admin/admins', { method: 'POST', body: JSON.stringify({ telegramId: newAdminId }) }); setNewAdminId(''); await loadAdmin(); }, 'Admin added.')}>Add admin</Button>
        {adminIds.map((row) => <div className="vh-row vh-row--between" key={row.telegramId}><span>{row.telegramName || row.telegramUsername || row.telegramId}</span><Button onClick={() => void action.run(async () => { await api(`/api/overtime/admin/admins/${row.telegramId}`, { method: 'DELETE' }); await loadAdmin(); }, 'Admin removed.')} variant="danger">Remove</Button></div>)}
      </Card>
    </div> : null}
  </AppShell>;
}
