import { Prisma, type OTLockAgent as PrismaAgent, type OTLockEvent as PrismaEvent, type OTLockSignup as PrismaSignup } from '@prisma/client';
import { prisma } from '../infra/prisma';
import { ensureUser } from '../domain/users';
import { allowedClassCodes } from './format';
import {
  stringArray,
  timeSlots as parseTimeSlots,
  type OtAgent,
  type OtEvent,
  type OtSignup,
  type SignupStatus,
} from './types';

type Db = Prisma.TransactionClient | typeof prisma;

type SignupWithAgent = PrismaSignup & { agent: PrismaAgent; event?: { title: string } };

export function toOtEvent(row: PrismaEvent): OtEvent {
  return {
    id: row.id,
    title: row.title,
    createdByTelegramId: row.createdByTelegramId,
    days: stringArray(row.days) as OtEvent['days'],
    timeSlots: parseTimeSlots(row.timeSlots),
    maxAgents: row.maxAgents,
    isOpen: row.isOpen,
    disabledDays: stringArray(row.disabledDays),
    allowedClasses: stringArray(row.allowedClasses),
    deadline: row.deadline,
    closedAt: row.closedAt,
    groupChatId: row.groupChatId,
    announcementMessageId: row.announcementMessageId,
    finalListPostedAt: row.finalListPostedAt,
    createdAt: row.createdAt,
  };
}

export function toOtAgent(row: PrismaAgent): OtAgent {
  return {
    telegramId: row.telegramId,
    telegramUsername: row.telegramUsername,
    agentName: row.agentName,
    createdAt: row.createdAt,
  };
}

export function toOtSignup(row: SignupWithAgent): OtSignup {
  return {
    id: row.id,
    agentTelegramId: row.agentTelegramId,
    agentName: row.agent.agentName,
    eventId: row.eventId,
    eventTitle: row.event?.title,
    day: row.day,
    hours: Number(row.hours),
    classType: row.classType,
    confirmedAt: row.confirmedAt,
  };
}

export async function getOpenEvents(): Promise<OtEvent[]> {
  const rows = await prisma.oTLockEvent.findMany({
    where: { isOpen: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(toOtEvent);
}

export async function getEvent(eventId: number, openOnly = true): Promise<OtEvent | undefined> {
  const row = await prisma.oTLockEvent.findFirst({
    where: openOnly ? { id: eventId, isOpen: true } : { id: eventId },
  });
  return row ? toOtEvent(row) : undefined;
}

export async function getEventRow(eventId: number | undefined): Promise<OtEvent | undefined> {
  if (!eventId) return undefined;
  const row = await prisma.oTLockEvent.findUnique({ where: { id: eventId } });
  return row ? toOtEvent(row) : undefined;
}

export async function getAgent(telegramId: bigint | string): Promise<OtAgent | undefined> {
  const id = typeof telegramId === 'bigint' ? telegramId : BigInt(telegramId);
  const row = await prisma.oTLockAgent.findUnique({ where: { telegramId: id } });
  return row ? toOtAgent(row) : undefined;
}

export async function upsertAgent(input: {
  telegramId: bigint;
  telegramUsername: string | null;
  agentName: string;
  firstName?: string;
  lastName?: string | null;
}): Promise<OtAgent> {
  await ensureUser(input.telegramId, {
    username: input.telegramUsername,
    firstName: input.firstName,
    lastName: input.lastName === undefined ? undefined : input.lastName,
  });
  const row = await prisma.oTLockAgent.upsert({
    where: { telegramId: input.telegramId },
    // The roster name is a one-time identity. Later bot/app signups may refresh
    // the Telegram username, but must never overwrite the saved agent name.
    update: { telegramUsername: input.telegramUsername },
    create: {
      telegramId: input.telegramId,
      telegramUsername: input.telegramUsername,
      agentName: input.agentName,
    },
  });
  return toOtAgent(row);
}

export async function getSignedDays(agentTelegramId: bigint, eventId: number): Promise<string[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { agentTelegramId, eventId },
    select: { day: true },
  });
  return rows.map((row) => row.day);
}

export async function getDaysTakenInOtherOpenEvents(
  agentTelegramId: bigint,
  eventId: number,
): Promise<string[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: {
      agentTelegramId,
      event: { isOpen: true, id: { not: eventId } },
    },
    select: { day: true },
  });
  return [...new Set(rows.map((row) => row.day))];
}

export async function alreadySignedUpDay(
  agentTelegramId: bigint,
  eventId: number,
  day: string,
): Promise<boolean> {
  const row = await prisma.oTLockSignup.findUnique({
    where: { agentTelegramId_eventId_day: { agentTelegramId, eventId, day } },
    select: { id: true },
  });
  return !!row;
}

export async function countDistinctAgents(eventId: number): Promise<number> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { eventId },
    distinct: ['agentTelegramId'],
    select: { agentTelegramId: true },
  });
  return rows.length;
}

export async function isEventFull(event: Pick<OtEvent, 'id' | 'maxAgents'>): Promise<boolean> {
  if (!event.maxAgents) return false;
  return (await countDistinctAgents(event.id)) >= event.maxAgents;
}

export async function getSignups(eventId: number): Promise<OtSignup[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { eventId },
    include: { agent: true },
    orderBy: [{ day: 'asc' }, { confirmedAt: 'asc' }],
  });
  return rows.map(toOtSignup);
}

export async function getSignupsForAgentEvent(
  agentTelegramId: bigint,
  eventId: number,
): Promise<OtSignup[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { agentTelegramId, eventId },
    include: { agent: true },
    orderBy: [{ day: 'asc' }, { confirmedAt: 'asc' }],
  });
  return rows.map(toOtSignup);
}

export async function getActiveSignupsForAgent(agentTelegramId: bigint): Promise<OtSignup[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { agentTelegramId, event: { isOpen: true } },
    include: { agent: true, event: { select: { title: true } } },
    orderBy: [{ event: { createdAt: 'desc' } }, { day: 'asc' }, { confirmedAt: 'asc' }],
  });
  return rows.map(toOtSignup);
}

export async function getClosedSignupsForAgent(
  agentTelegramId: bigint,
  limit = 30,
): Promise<OtSignup[]> {
  const rows = await prisma.oTLockSignup.findMany({
    where: { agentTelegramId, event: { isOpen: false } },
    include: { agent: true, event: { select: { title: true } } },
    orderBy: { confirmedAt: 'desc' },
    take: limit,
  });
  return rows.map(toOtSignup);
}

/**
 * Create one signup under a transaction with an event row lock. Returns the
 * legacy status vocabulary so callers can preserve partial-save behavior.
 */
export async function createSignupAtomic(input: {
  agentTelegramId: bigint;
  eventId: number;
  day: string;
  hours: number;
  classType: string;
}): Promise<SignupStatus> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{
        id: number;
        isOpen: boolean;
        disabledDays: unknown;
        allowedClasses: unknown;
        maxAgents: number | null;
      }>
    >`SELECT "id", "isOpen", "disabledDays", "allowedClasses", "maxAgents"
        FROM "otlock_events" WHERE "id" = ${input.eventId} FOR UPDATE`;
    const event = locked[0];
    if (!event) return 'gone';
    if (!event.isOpen) return 'closed';
    if (stringArray(event.disabledDays).includes(input.day)) return 'day_disabled';
    if (!allowedClassCodes(event.allowedClasses).includes(input.classType)) {
      return 'class_not_allowed';
    }

    const conflict = await tx.oTLockSignup.findFirst({
      where: {
        agentTelegramId: input.agentTelegramId,
        day: input.day,
        event: { isOpen: true, id: { not: input.eventId } },
      },
      select: { id: true },
    });
    if (conflict) return 'duplicate_day';

    if (event.maxAgents) {
      const distinct = await tx.oTLockSignup.findMany({
        where: { eventId: input.eventId },
        distinct: ['agentTelegramId'],
        select: { agentTelegramId: true },
      });
      if (distinct.length >= event.maxAgents) return 'full';
    }

    const existing = await tx.oTLockSignup.findUnique({
      where: {
        agentTelegramId_eventId_day: {
          agentTelegramId: input.agentTelegramId,
          eventId: input.eventId,
          day: input.day,
        },
      },
      select: { id: true },
    });
    if (existing) return 'exists';

    await tx.oTLockSignup.create({
      data: {
        agentTelegramId: input.agentTelegramId,
        eventId: input.eventId,
        day: input.day,
        hours: new Prisma.Decimal(input.hours),
        classType: input.classType,
      },
    });
    return 'created';
  });
}

export async function createEvent(input: {
  title: string;
  createdByTelegramId: bigint;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline: Date | null;
  allowedClasses: string[];
  groupChatId: bigint;
}): Promise<OtEvent> {
  const row = await prisma.oTLockEvent.create({
    data: {
      title: input.title,
      createdByTelegramId: input.createdByTelegramId,
      days: input.days,
      timeSlots: input.timeSlots,
      maxAgents: input.maxAgents,
      deadline: input.deadline,
      allowedClasses: input.allowedClasses,
      disabledDays: [],
      groupChatId: input.groupChatId,
      isOpen: true,
    },
  });
  return toOtEvent(row);
}

export async function updateEvent(input: {
  eventId: number;
  title: string;
  days: string[];
  timeSlots: Record<string, number[]>;
  maxAgents: number | null;
  deadline: Date | null;
  allowedClasses: string[];
}): Promise<OtEvent> {
  const row = await prisma.oTLockEvent.update({
    where: { id: input.eventId },
    data: {
      title: input.title,
      days: input.days,
      timeSlots: input.timeSlots,
      maxAgents: input.maxAgents,
      deadline: input.deadline,
      allowedClasses: input.allowedClasses,
    },
  });
  await prisma.oTLockSignup.deleteMany({
    where: { eventId: input.eventId, day: { notIn: input.days } },
  });
  return toOtEvent(row);
}

export async function deleteEvent(eventId: number): Promise<number> {
  const result = await prisma.oTLockEvent.deleteMany({ where: { id: eventId } });
  return result.count;
}

export async function closeEventIfOpen(eventId: number): Promise<boolean> {
  const result = await prisma.oTLockEvent.updateMany({
    where: { id: eventId, isOpen: true },
    data: { isOpen: false, closedAt: new Date() },
  });
  return result.count > 0;
}

export async function setDisabledDays(eventId: number, days: string[]): Promise<void> {
  await prisma.oTLockEvent.update({ where: { id: eventId }, data: { disabledDays: days } });
}

export async function countSignupsOnDays(eventId: number, days: string[]): Promise<number> {
  if (!days.length) return 0;
  return prisma.oTLockSignup.count({ where: { eventId, day: { in: days } } });
}

export async function countSignups(eventId: number): Promise<number> {
  return prisma.oTLockSignup.count({ where: { eventId } });
}

export async function deleteScopedSignup(eventId: number, signupId: number): Promise<boolean> {
  const result = await prisma.oTLockSignup.deleteMany({ where: { id: signupId, eventId } });
  return result.count > 0;
}

export async function getSignupDetails(
  eventId: number,
  signupId: number,
): Promise<{ day: string; agentName: string; telegramId: bigint; eventTitle: string } | undefined> {
  const row = await prisma.oTLockSignup.findFirst({
    where: { id: signupId, eventId },
    include: { agent: true, event: true },
  });
  if (!row) return undefined;
  return {
    day: row.day,
    agentName: row.agent.agentName,
    telegramId: row.agentTelegramId,
    eventTitle: row.event.title,
  };
}

export async function getDynamicAdmins() {
  return prisma.oTLockAdmin.findMany({ orderBy: { addedAt: 'asc' } });
}

export async function isDynamicAdmin(telegramId: bigint): Promise<boolean> {
  const row = await prisma.oTLockAdmin.findUnique({
    where: { telegramId },
    select: { telegramId: true },
  });
  return !!row;
}

export async function addDynamicAdmin(input: {
  telegramId: bigint;
  telegramUsername: string | null;
  telegramName: string | null;
  addedBy: bigint;
}): Promise<void> {
  await prisma.oTLockAdmin.upsert({
    where: { telegramId: input.telegramId },
    update: {
      telegramUsername: input.telegramUsername,
      telegramName: input.telegramName,
    },
    create: input,
  });
}

export async function removeDynamicAdmin(telegramId: bigint): Promise<void> {
  await prisma.oTLockAdmin.deleteMany({ where: { telegramId } });
}

export interface OldClosedEvent {
  id: number;
  title: string;
  signupCount: number;
  basis: Date;
  basisLabel: 'closed' | 'deadline' | 'created';
}

async function oldClosedRows(db: Db, days: number): Promise<OldClosedEvent[]> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const now = new Date();
  const rows = await db.oTLockEvent.findMany({
    where: { isOpen: false },
    include: { _count: { select: { signups: true } } },
    orderBy: { createdAt: 'desc' },
  });
  const result: OldClosedEvent[] = [];
  for (const row of rows) {
    let basis: Date;
    let basisLabel: OldClosedEvent['basisLabel'];
    if (row.closedAt) {
      basis = row.closedAt;
      basisLabel = 'closed';
    } else if (row.deadline && row.deadline <= now) {
      basis = row.deadline;
      basisLabel = 'deadline';
    } else {
      basis = row.createdAt;
      basisLabel = 'created';
    }
    if (basis < cutoff) {
      result.push({
        id: row.id,
        title: row.title,
        signupCount: row._count.signups,
        basis,
        basisLabel,
      });
    }
  }
  return result;
}

export async function findOldClosedEvents(days: number): Promise<OldClosedEvent[]> {
  return oldClosedRows(prisma, days);
}

export async function deleteOldClosedEvents(
  eventIds: number[],
  days: number,
): Promise<{ events: number; signups: number }> {
  if (!eventIds.length) return { events: 0, signups: 0 };
  const requested = new Set(eventIds);
  return prisma.$transaction(async (tx) => {
    const eligible = (await oldClosedRows(tx, days)).filter((row) => requested.has(row.id));
    const ids = eligible.map((row) => row.id);
    if (!ids.length) return { events: 0, signups: 0 };
    const signups = await tx.oTLockSignup.count({ where: { eventId: { in: ids } } });
    const deleted = await tx.oTLockEvent.deleteMany({ where: { id: { in: ids }, isOpen: false } });
    return { events: deleted.count, signups };
  });
}

export async function markAnnouncementMessage(eventId: number, messageId: bigint): Promise<void> {
  await prisma.oTLockEvent.updateMany({
    where: { id: eventId, announcementMessageId: null },
    data: { announcementMessageId: messageId },
  });
}
