import { env } from '../../config/env';
import { once, release } from '../../infra/idempotency';
import { enqueue, type OutboxPayload } from '../../infra/outbox';
import { prisma } from '../../infra/prisma';
import {
  ALL_DAYS,
  allowedClassCodes,
  csvFileName,
  effectiveAgentName,
  formatAnnouncement,
  formatSignupList,
  generateCsv,
  isFull,
  sortDays,
  splitText,
  type EventLike,
  type SignupLike,
} from './rules';

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

export type SignupResult =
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

export interface OvertimeEventData {
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline?: Date | null;
  allowedClasses: string[];
  groupChatId?: string;
  createdByTelegramId?: string;
}

function asEventLike(event: {
  title: string;
  days: unknown;
  timeSlots: unknown;
  maxAgents: number | null;
  isOpen: boolean;
  disabledDays: unknown;
  allowedClasses: unknown;
  deadline: Date | null;
  groupChatId: bigint;
  announcementMessageId: bigint | null;
  createdAt: Date;
}): EventLike {
  return {
    title: event.title,
    days: event.days as string[],
    timeSlots: event.timeSlots as Record<string, number[]>,
    maxAgents: event.maxAgents,
    isOpen: event.isOpen,
    disabledDays: event.disabledDays as string[],
    allowedClasses: event.allowedClasses as string[],
    deadline: event.deadline,
    groupChatId: event.groupChatId,
    announcementMessageId: event.announcementMessageId,
    createdAt: event.createdAt,
  };
}

async function adminTelegramIds(): Promise<string[]> {
  const ids = new Set(
    (env.ADMIN_IDS || env.INITIAL_ADMIN_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const roles = await prisma.userRole.findMany({
    where: { scope: 'overtime.admin', isActive: true },
    select: { telegramId: true },
  });
  roles.forEach((role) => ids.add(role.telegramId.toString()));
  return [...ids];
}

export async function isAdmin(telegramId: string): Promise<boolean> {
  return (await adminTelegramIds()).includes(telegramId);
}

export async function addAdmin(telegramId: string, addedBy: string, name?: string) {
  const id = BigInt(telegramId);
  await prisma.user.upsert({
    where: { telegramId: id },
    update: { firstName: name || 'Unknown' },
    create: { telegramId: id, firstName: name || 'Unknown' },
  });
  await prisma.userRole.upsert({
    where: { telegramId_scope: { telegramId: id, scope: 'overtime.admin' } },
    create: { telegramId: id, scope: 'overtime.admin', addedBy: BigInt(addedBy) },
    update: { isActive: true, addedBy: BigInt(addedBy) },
  });
}

export async function removeAdmin(telegramId: string): Promise<boolean> {
  const result = await prisma.userRole.updateMany({
    where: { telegramId: BigInt(telegramId), scope: 'overtime.admin' },
    data: { isActive: false },
  });
  return result.count > 0;
}

export async function listAdmins() {
  const envAdmins = (env.ADMIN_IDS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const dynamic = await prisma.userRole.findMany({
    where: { scope: 'overtime.admin', isActive: true },
    select: { telegramId: true, addedBy: true, createdAt: true },
  });
  return { envAdmins, dynamic: dynamic.map((d) => ({ ...d, telegramId: d.telegramId.toString(), addedBy: d.addedBy?.toString() })) };
}

export async function upsertAgent(telegramId: string, agentName: string, username?: string | null) {
  const rawName = agentName.trim().slice(0, 50);
  if (!rawName) throw new Error('Please enter your exact roster name.');
  const id = BigInt(telegramId);
  const conflict = await prisma.overtimeAgent.findFirst({
    where: { agentName: rawName, NOT: { telegramId: id } },
    select: { telegramId: true },
  });
  if (conflict) {
    throw new Error('That roster name is already assigned to another agent. Use your exact unique roster name.');
  }
  await prisma.user.upsert({
    where: { telegramId: id },
    update: {
      ...(username !== undefined ? { username: username || null } : {}),
      firstName: rawName,
    },
    create: {
      telegramId: id,
      firstName: rawName,
      username: username ?? null,
    },
  });
  return prisma.overtimeAgent.upsert({
    where: { telegramId: id },
    create: { telegramId: id, agentName: rawName, telegramUsername: username ?? null },
    update: { agentName: rawName, telegramUsername: username ?? null },
  });
}

export async function getAgent(telegramId: string) {
  return prisma.overtimeAgent.findUnique({ where: { telegramId: BigInt(telegramId) } });
}

export async function listAgents() {
  return prisma.overtimeAgent.findMany({ orderBy: { agentName: 'asc' } });
}

export async function renameAgentByAdmin(telegramId: string, agentName: string) {
  const rawName = agentName.trim().slice(0, 50);
  if (!rawName) throw new Error('Roster name is required.');
  const id = BigInt(telegramId);
  const existing = await prisma.overtimeAgent.findUnique({ where: { telegramId: id } });
  if (!existing) throw new Error('Agent not found.');
  const conflict = await prisma.overtimeAgent.findFirst({
    where: { agentName: rawName, NOT: { telegramId: id } },
    select: { telegramId: true },
  });
  if (conflict) throw new Error('That roster name is already assigned to another agent.');
  await prisma.user.upsert({
    where: { telegramId: id },
    update: { firstName: rawName },
    create: { telegramId: id, firstName: rawName },
  });
  return prisma.overtimeAgent.update({
    where: { telegramId: id },
    data: { agentName: rawName },
  });
}

export async function listOpenEvents() {
  const events = await prisma.overtimeEvent.findMany({
    where: { isOpen: true },
    orderBy: { createdAt: 'desc' },
    include: { signups: { select: { agentTelegramId: true } } },
  });
  return events.map((event) => ({ ...event, isFull: isFull(
    new Set(event.signups.map((signup) => signup.agentTelegramId.toString())).size,
    event.maxAgents,
  ), view: asEventLike(event) }));
}

export async function getEvent(id: number) {
  return prisma.overtimeEvent.findUnique({ where: { id } });
}

export async function getEventSignups(id: number) {
  const rows = await prisma.overtimeSignup.findMany({
    where: { eventId: id },
    include: { agent: true },
  });
  const order = sortDays(ALL_DAYS as unknown as string[]);
  return rows.sort((a, b) => {
    const dayDiff = order.indexOf(a.day) - order.indexOf(b.day);
    return dayDiff || a.confirmedAt.getTime() - b.confirmedAt.getTime();
  });
}

async function signupViews(eventId: number) {
  const rows = await getEventSignups(eventId);
  return rows.map(
    (row): SignupLike => ({
      day: row.day,
      hours: Number(row.hours),
      classType: row.classType,
      agentName: row.agent.agentName,
    }),
  );
}

export async function createEvent(data: OvertimeEventData) {
  if (!data.title.trim()) throw new Error('A title is required.');
  const days = sortDays([...new Set(data.days)]);
  if (days.length === 0) throw new Error('Select at least one day.');
  return prisma.overtimeEvent.create({
    data: {
      title: data.title.trim().slice(0, 255),
      createdByTelegramId: BigInt(data.createdByTelegramId ?? env.ADMIN_IDS?.split(',')[0]?.trim() ?? '0'),
      days,
      timeSlots: data.timeSlots,
      maxAgents: data.maxAgents && data.maxAgents > 0 ? data.maxAgents : null,
      disabledDays: [],
      allowedClasses: allowedClassCodes(data.allowedClasses),
      deadline: data.deadline ?? null,
      groupChatId: BigInt(data.groupChatId || env.GROUP_CHAT_ID || '0'),
    },
  });
}

export async function updateEvent(id: number, data: Partial<OvertimeEventData>) {
  const existing = await getEvent(id);
  if (!existing) throw new Error('OT event not found.');
  const days = data.days ? sortDays([...new Set(data.days)]) : (existing.days as string[]);
  const removedDays = (existing.days as string[]).filter((day) => !days.includes(day));

  return prisma.$transaction(async (tx) => {
    if (removedDays.length) {
      await tx.overtimeSignup.deleteMany({ where: { eventId: id, day: { in: removedDays } } });
    }
    return tx.overtimeEvent.update({
      where: { id },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim().slice(0, 255) } : {}),
        ...(data.days !== undefined ? { days } : {}),
        ...(data.timeSlots !== undefined ? { timeSlots: data.timeSlots } : {}),
        ...(data.maxAgents !== undefined
          ? { maxAgents: data.maxAgents && data.maxAgents > 0 ? data.maxAgents : null }
          : {}),
        ...(data.allowedClasses !== undefined
          ? { allowedClasses: allowedClassCodes(data.allowedClasses) }
          : {}),
        // Skipping the deadline while editing keeps the existing deadline.
        ...(data.deadline !== undefined ? { deadline: data.deadline } : {}),
      },
    });
  });
}

/**
 * Commit-time validation under a Postgres advisory lock, mirroring the legacy
 * select_for_update block. Never trust cached wizard state.
 */
export async function commitSignup(input: {
  eventId: number;
  telegramId: string;
  agentName: string;
  username?: string | null;
  day: string;
  hours: number;
  classType: string;
}): Promise<SignupResult> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${BigInt(input.eventId)})`;
    const event = await tx.overtimeEvent.findUnique({ where: { id: input.eventId } });
    if (!event) return 'gone';
    if (!event.isOpen) return 'closed';
    if (event.deadline && event.deadline.getTime() <= Date.now()) return 'deadline_passed';
    if (!(event.days as string[]).includes(input.day)) return 'invalid_day';
    if (!(event.timeSlots as Record<string, number[]>)[input.day]?.includes(input.hours)) {
      return 'invalid_hours';
    }
    if ((event.disabledDays as string[]).includes(input.day)) return 'day_disabled';
    if (!allowedClassCodes(event.allowedClasses as string[]).includes(input.classType)) {
      return 'class_not_allowed';
    }

    const conflict = await tx.overtimeSignup.findFirst({
      where: {
        agentTelegramId: BigInt(input.telegramId),
        day: input.day,
        event: { isOpen: true, id: { not: input.eventId } },
      },
      select: { id: true },
    });
    if (conflict) return 'duplicate_day';

    const distinct = await tx.overtimeSignup.groupBy({
      by: ['agentTelegramId'],
      where: { eventId: input.eventId },
    });
    if (isFull(distinct.length, event.maxAgents)) return 'full';

    // Agent creation must share the transaction so a rejected signup never
    // leaves an orphan agent row behind. A saved roster name is never replaced
    // by a signup request, even if the caller sends a different name.
    const agentId = BigInt(input.telegramId);
    const existingAgent = await tx.overtimeAgent.findUnique({ where: { telegramId: agentId } });
    const agentName = effectiveAgentName(existingAgent?.agentName, input.agentName);
    await tx.user.upsert({
      where: { telegramId: agentId },
      update: {
        ...(input.username !== undefined ? { username: input.username || null } : {}),
        firstName: agentName,
      },
      create: {
        telegramId: agentId,
        firstName: agentName,
        username: input.username ?? null,
      },
    });
    await tx.overtimeAgent.upsert({
      where: { telegramId: agentId },
      create: {
        telegramId: agentId,
        agentName,
        telegramUsername: input.username ?? null,
      },
      update: {
        agentName,
        telegramUsername: input.username ?? null,
      },
    });
    const existing = await tx.overtimeSignup.findUnique({
      where: {
        agentTelegramId_eventId_day: {
          agentTelegramId: BigInt(input.telegramId),
          eventId: input.eventId,
          day: input.day,
        },
      },
    });
    if (existing) return 'exists';
    await tx.overtimeSignup.create({
      data: {
        agentTelegramId: BigInt(input.telegramId),
        eventId: input.eventId,
        day: input.day,
        hours: input.hours,
        classType: input.classType,
      },
    });
    return 'created';
  });
}

export async function daysTakenInOtherOpenEvents(telegramId: string, excludeEventId: number) {
  const signups = await prisma.overtimeSignup.findMany({
    where: {
      agentTelegramId: BigInt(telegramId),
      event: { isOpen: true, id: { not: excludeEventId } },
    },
    select: { day: true },
  });
  return [...new Set(signups.map((s) => s.day))];
}

export async function getMySignups(telegramId: string) {
  const id = BigInt(telegramId);
  const [active, closed] = await Promise.all([
    prisma.overtimeSignup.findMany({
      where: { agentTelegramId: id, event: { isOpen: true } },
      include: { event: true },
      orderBy: { confirmedAt: 'asc' },
    }),
    prisma.overtimeSignup.findMany({
      where: { agentTelegramId: id, event: { isOpen: false } },
      include: { event: true },
      orderBy: { confirmedAt: 'desc' },
      take: 30,
    }),
  ]);
  return { active, closed };
}

export async function closeEventIfOpen(id: number): Promise<boolean> {
  const result = await prisma.overtimeEvent.updateMany({
    where: { id, isOpen: true },
    data: { isOpen: false, closedAt: new Date() },
  });
  return result.count > 0;
}

async function enqueueToAdmins(messages: OutboxPayload[], admins: string[]) {
  for (const admin of admins) {
    for (const message of messages) {
      await enqueue('overtime', 'OT_APPROVAL_REQUEST', { ...message, chatId: admin });
    }
  }
}

export async function markAnnouncementClosed(id: number) {
  const event = await getEvent(id);
  if (!event?.announcementMessageId || !event.groupChatId) return;
  await enqueue('overtime', 'OT_ANNOUNCEMENT', {
    method: 'editMessageText',
    chatId: event.groupChatId.toString(),
    messageId: Number(event.announcementMessageId),
    message:
      `${formatSignupList(asEventLike(event), await signupViews(id))}\n\n` +
      '_Signups are now CLOSED. Final list is with the admins for review._',
    parseMode: 'Markdown',
    replyMarkup: { inline_keyboard: [] },
  });
}

export async function refreshGroupAnnouncement(id: number, botUsername: string) {
  const event = await getEvent(id);
  if (!event?.announcementMessageId || !event.groupChatId) return;
  await enqueue('overtime', 'OT_ANNOUNCEMENT', {
    method: 'editMessageText',
    chatId: event.groupChatId.toString(),
    messageId: Number(event.announcementMessageId),
    message: formatAnnouncement(asEventLike(event), botUsername, id),
    parseMode: 'Markdown',
    replyMarkup: {
      inline_keyboard: botUsername
        ? [[{ text: 'Sign Up Now', url: `https://t.me/${botUsername}?start=signup_${id}` }]]
        : [],
    },
  });
}

export async function publishEvent(id: number, botUsername: string, groupChatId?: string) {
  let event = await getEvent(id);
  if (!event) throw new Error('OT event not found.');
  const destination = event.groupChatId || BigInt(groupChatId || env.GROUP_CHAT_ID || '0');
  if (!event.groupChatId && destination) {
    event = await prisma.overtimeEvent.update({
      where: { id },
      data: { groupChatId: destination },
    });
  }
  if (!event.groupChatId) throw new Error('GROUP_CHAT_ID is not configured for this OT event.');
  const message = formatAnnouncement(asEventLike(event), botUsername, id);
  const replyMarkup = botUsername
    ? { inline_keyboard: [[{ text: 'Sign Up Now', url: `https://t.me/${botUsername}?start=signup_${id}` }]] }
    : undefined;
  if (event.announcementMessageId) {
    await refreshGroupAnnouncement(id, botUsername);
  } else {
    await enqueue('overtime', 'OT_ANNOUNCEMENT', {
      chatId: event.groupChatId.toString(),
      message,
      parseMode: 'Markdown',
      replyMarkup,
      overtimeEventId: id,
    });
  }
  return event;
}

export async function setAnnouncementMessageId(id: number, messageId: number | null) {
  await prisma.overtimeEvent.update({
    where: { id },
    data: { announcementMessageId: messageId === null ? null : BigInt(messageId) },
  });
}

export async function beginClosure(reason: 'deadline' | 'capacity' | 'manual', id: number) {
  const key = `ot_admin_closure_prompt:${reason}:${id}`;
  if (!(await once(key, THIRTY_DAYS, reason))) return false;
  const closed = await closeEventIfOpen(id);
  if (!closed) {
    await release(key);
    return false;
  }
  await markAnnouncementClosed(id);
  const event = await getEvent(id);
  if (!event) return false;
  const signups = await signupViews(id);
  const heading = reason === 'deadline' ? '*Signup deadline reached*' : '*Signup limit reached*';
  const parts = splitText(`${heading}\n\n${formatSignupList(asEventLike(event), signups)}`);
  const keyboard = {
    inline_keyboard: [
      [
        { text: 'Approve final list', callback_data: `otap:${id}` },
        { text: 'Edit list', callback_data: `oted:${id}` },
        { text: 'Skip', callback_data: `otskip:${id}` },
      ],
    ],
  };
  await enqueueToAdmins(
    parts.map((message, index) => ({
      message,
      parseMode: 'Markdown' as const,
      ...(index === parts.length - 1 ? { replyMarkup: keyboard } : {}),
    })),
    await adminTelegramIds(),
  );
  return true;
}

export async function approveClosure(id: number) {
  const key = `ot_group_closure_posted:${id}`;
  if (!(await once(key, THIRTY_DAYS))) return { posted: false, reason: 'already posted' as const };
  const event = await getEvent(id);
  if (!event) {
    await release(key);
    throw new Error('OT event not found.');
  }
  const signups = await signupViews(id);
  const csv = generateCsv(asEventLike(event), signups);
  const fileName = csvFileName(id, event.title);
  await enqueue('overtime', 'OT_CLOSURE_NOTICE', {
    chatId: event.groupChatId.toString(),
    message: `*OT CLOSED — Final Signup List*\n\n${formatSignupList(asEventLike(event), signups)}`,
    parseMode: 'Markdown',
  });
  await enqueueToAdmins(
    [
      { message: `Final list approved for *${event.title}*.`, parseMode: 'Markdown' as const },
      {
        method: 'sendDocument',
        message: fileName,
        fileName,
        fileContent: csv,
      },
    ],
    await adminTelegramIds(),
  );
  await release(`ot_admin_closure_prompt:deadline:${id}`);
  await release(`ot_admin_closure_prompt:capacity:${id}`);
  await release(`ot_admin_closure_prompt:manual:${id}`);
  return { posted: true, fileName, csv };
}

export async function cancelEvent(id: number, botUsername: string) {
  const event = await getEvent(id);
  if (!event) return false;
  await prisma.overtimeEvent.delete({ where: { id } });
  if (event.announcementMessageId && event.groupChatId) {
    await enqueue('overtime', 'OT_ANNOUNCEMENT', {
      method: 'editMessageText',
      chatId: event.groupChatId.toString(),
      messageId: Number(event.announcementMessageId),
      message: 'CANCELLED\n\n(This OT event has been cancelled by an admin.)',
    });
  }
  void botUsername;
  return true;
}

export async function setDisabledDays(id: number, days: string[], botUsername: string) {
  const event = await getEvent(id);
  if (!event) throw new Error('OT event not found.');
  const before = new Set(event.disabledDays as string[]);
  const after = sortDays([...new Set(days)]);
  const newlyDisabled = after.filter((day) => !before.has(day));
  const affected = await prisma.overtimeSignup.count({
    where: { eventId: id, day: { in: newlyDisabled } },
  });
  await prisma.overtimeEvent.update({ where: { id }, data: { disabledDays: after } });
  await refreshGroupAnnouncement(id, botUsername);
  return { newlyDisabled, affectedSignups: affected };
}

export async function removeSignup(id: number, adminTelegramId: string) {
  const signup = await prisma.overtimeSignup.findUnique({ where: { id }, include: { agent: true } });
  if (!signup) return null;
  await prisma.overtimeSignup.delete({ where: { id } });
  await enqueue('overtime', 'OT_CLOSURE_NOTICE', {
    chatId: signup.agentTelegramId.toString(),
    message: `An admin removed your ${signup.day} signup from event #${signup.eventId}.`,
  });
  void adminTelegramId;
  return signup;
}

export async function getEventStatus(id: number) {
  const event = await getEvent(id);
  if (!event) return null;
  const signups = await signupViews(id);
  const distinct = new Set(signups.map((s) => s.agentName)).size;
  return {
    event: asEventLike(event),
    signups,
    text: `*CURRENT STATUS (Not Closed)*\n\n${formatSignupList(asEventLike(event), signups)}`,
    distinctAgents: distinct,
  };
}

export async function getEventSummary(id: number) {
  const event = await getEvent(id);
  if (!event) return null;
  const signups = await signupViews(id);
  const byClass = new Map<string, number>();
  const byDay = new Map<string, number>();
  signups.forEach((s) => {
    byClass.set(s.classType, (byClass.get(s.classType) ?? 0) + 1);
    byDay.set(s.day, (byDay.get(s.day) ?? 0) + 1);
  });
  return {
    uniqueAgents: new Set(signups.map((s) => s.agentName)).size,
    slots: signups.length,
    totalHours: signups.reduce((sum, s) => sum + s.hours, 0),
    byClass: Object.fromEntries(byClass),
    byDay: Object.fromEntries(byDay),
  };
}

export async function cleanupOldEvents(days = 30) {
  const count = Math.min(3650, Math.max(1, Math.trunc(days)));
  const cutoff = new Date(Date.now() - count * 24 * 60 * 60 * 1000);
  const candidates = await prisma.overtimeEvent.findMany({
    where: { isOpen: false },
    select: { id: true, closedAt: true, deadline: true, createdAt: true },
  });
  const stale = candidates.filter((event) => {
    const basis = event.closedAt ?? (event.deadline && event.deadline < new Date() ? event.deadline : event.createdAt);
    return basis < cutoff;
  });
  const ids = stale.map((event) => event.id);
  if (ids.length) {
    await prisma.overtimeEvent.deleteMany({ where: { id: { in: ids }, isOpen: false } });
  }
  return { deleted: ids.length, days: count };
}

export async function scanOverdueDeadlines(): Promise<number> {
  const overdue = await prisma.overtimeEvent.findMany({
    where: { isOpen: true, deadline: { lt: new Date(), not: null } },
    select: { id: true },
  });
  let triggered = 0;
  for (const event of overdue) {
    if (await beginClosure('deadline', event.id)) triggered++;
  }
  return triggered;
}

export { adminTelegramIds, signupViews, asEventLike };
