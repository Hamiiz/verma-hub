import { Router } from 'express';
import { z } from 'zod';
import { SCOPES } from '../../domain/scopes';
import { ALL_DAYS, CLASS_TYPES } from '../../otlock/constants';
import { enqueue } from '../../infra/outbox';
import { logger } from '../../infra/logger';
import { prisma } from '../../infra/prisma';
import {
  addDynamicAdmin, countDistinctAgents, createEvent, createSignupAtomic,
  deleteOldClosedEvents, deleteScopedSignup, findOldClosedEvents, getActiveSignupsForAgent, getAgent, getClosedSignupsForAgent,
  getDaysTakenInOtherOpenEvents, getDynamicAdmins, getEvent, getEventRow, isEventFull,
  getSignups, getSignedDays, removeDynamicAdmin, setDisabledDays, updateEvent,
  upsertAgent,
} from '../../otlock/data';
import { allowedClassCodes, formatAnnouncement, formatSignupList, formatSummary, generateCsv } from '../../otlock/format';
import { adminRecipients, beginClosure, closeForReview, guardGroupPost, groupChatIdValue, postFinalListToGroup, refreshAnnouncement, releaseGroupPost } from '../../otlock/domain';
import { authenticate, claimsOf } from '../auth';
import { asyncRoute, HttpError } from '../http';

export const overtimeRouter = Router();
overtimeRouter.use(authenticate);
const safeJson = (value: unknown) => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item));
const admin = asyncRoute(async (req, _res, next) => {
  const claims = claimsOf(req);
  const { isOtAdmin } = await import('../../otlock/domain');
  if (!claims.scopes.includes(SCOPES.OVERTIME_ADMIN) && !(await isOtAdmin(claims))) {
    throw new HttpError(403, 'Overtime admin access required.', 'FORBIDDEN');
  }
  next();
});
const eventIdSchema = z.coerce.number().int().positive();
const eventInput = z.object({
  title: z.string().trim().min(1).max(120),
  days: z.array(z.enum(ALL_DAYS)).min(1),
  timeSlots: z.record(z.array(z.number().positive())),
  maxAgents: z.number().int().positive().nullable().default(null),
  deadline: z.string().datetime().nullable().optional(),
  allowedClasses: z.array(z.enum(CLASS_TYPES.map(([code]) => code) as [string, ...string[]])).default([]),
}).superRefine((event, ctx) => {
  for (const day of event.days) {
    if (!event.timeSlots[day]?.length) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['timeSlots', day], message: 'Every event day needs at least one hour option.' });
  }
});

overtimeRouter.get('/me', asyncRoute(async (req, res) => {
  const claims = claimsOf(req);
  const id = claims.telegramId;
  const [agent, active, history] = await Promise.all([
    getAgent(id), getActiveSignupsForAgent(BigInt(id)), getClosedSignupsForAgent(BigInt(id)),
  ]);
  const { isOtAdmin } = await import('../../otlock/domain');
  res.json(safeJson({ agent: agent ? { agentName: agent.agentName } : null, active, history, isAdmin: await isOtAdmin(claims) }));
}));

overtimeRouter.get('/events', asyncRoute(async (_req, res) => {
  const rows = await prisma.oTLockEvent.findMany({ where: { isOpen: true }, orderBy: { createdAt: 'desc' } });
  const id = BigInt(claimsOf(_req).telegramId);
  const agent = await getAgent(id);
  const events = await Promise.all(rows.map(async (event) => {
    const signedDays = agent ? await getSignedDays(id, event.id) : [];
    const otherDays = agent ? await getDaysTakenInOtherOpenEvents(id, event.id) : [];
    const count = await countDistinctAgents(event.id);
    return {
      ...event,
      days: event.days,
      timeSlots: event.timeSlots,
      disabledDays: event.disabledDays,
      allowedClasses: allowedClassCodes(event.allowedClasses),
      deadline: event.deadline,
      maxAgents: event.maxAgents,
      isFull: !!event.maxAgents && count >= event.maxAgents,
      agentCount: count,
      signedDays,
      otherDays,
    };
  }));
  res.json(safeJson({ agent: agent ? { agentName: agent.agentName } : null, events }));
}));

overtimeRouter.post('/profile', asyncRoute(async (req, res) => {
  const { agentName } = z.object({ agentName: z.string().trim().min(2).max(100) }).parse(req.body);
  const claims = claimsOf(req);
  const current = await getAgent(claims.telegramId);
  if (current) {
    res.status(200).json({ agentName: current.agentName, created: false });
    return;
  }
  const agent = await upsertAgent({
    telegramId: BigInt(claims.telegramId), telegramUsername: claims.username ?? null,
    agentName, firstName: claims.firstName, lastName: claims.lastName,
  });
  res.status(201).json({ agentName: agent.agentName, created: agent.agentName === agentName });
}));

overtimeRouter.post('/signup', asyncRoute(async (req, res) => {
  const body = z.object({
    eventId: eventIdSchema,
    agentName: z.string().trim().min(2).max(100).optional(),
    selections: z.array(z.object({ day: z.string(), hours: z.number().positive() })).min(1),
    classType: z.string().min(1),
  }).parse(req.body);
  const claims = claimsOf(req);
  let agent = await getAgent(claims.telegramId);
  if (!agent) {
    if (!body.agentName) throw new HttpError(409, 'Enter your roster name to continue.', 'AGENT_NAME_REQUIRED');
    agent = await upsertAgent({
      telegramId: BigInt(claims.telegramId), telegramUsername: claims.username ?? null,
      agentName: body.agentName, firstName: claims.firstName, lastName: claims.lastName,
    });
  }
  const event = await getEvent(body.eventId);
  if (!event) throw new HttpError(404, 'This overtime event is no longer open.', 'EVENT_CLOSED');
  const allowed = allowedClassCodes(event.allowedClasses);
  if (!allowed.includes(body.classType)) throw new HttpError(409, 'That class is not allowed for this event.', 'CLASS_NOT_ALLOWED');
  const results = [];
  for (const row of body.selections) {
    const slots = event.timeSlots[row.day] ?? [];
    if (!event.days.includes(row.day as never) || !slots.includes(row.hours)) {
      results.push({ day: row.day, status: 'invalid_selection' });
      continue;
    }
    results.push({ day: row.day, status: await createSignupAtomic({
      agentTelegramId: BigInt(claims.telegramId), eventId: event.id,
      day: row.day, hours: row.hours, classType: body.classType,
    }) });
  }
  const updatedEvent = await getEvent(body.eventId, false);
  if (updatedEvent?.maxAgents && await isEventFull(updatedEvent)) {
    try { await beginClosure(updatedEvent.id, 'capacity'); }
    catch (error) { logger.error({ err: error, eventId: updatedEvent.id }, 'Mini App capacity closure failed'); }
  }
  res.json(safeJson({ agentName: agent.agentName, results, signups: await getActiveSignupsForAgent(BigInt(claims.telegramId)) }));
}));

// Admin event and signup management.
overtimeRouter.get('/admin/events', admin, asyncRoute(async (_req, res) => {
  // Posted final lists are finished; only open or awaiting-post events are actionable here.
  const rows = await prisma.oTLockEvent.findMany({
    where: { finalListPostedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  res.json(safeJson(await Promise.all(rows.map(async (event) => ({ ...event, signups: await getSignups(event.id) })))));
}));

overtimeRouter.get('/admin/cleanup', admin, asyncRoute(async (req, res) => {
  const days = z.coerce.number().int().min(1).max(3650).default(30).parse(req.query.days);
  const events = await findOldClosedEvents(days);
  const totalSignups = events.reduce((sum, event) => sum + event.signupCount, 0);
  res.json(safeJson({ days, events, totalSignups }));
}));

overtimeRouter.post('/admin/cleanup', admin, asyncRoute(async (req, res) => {
  const body = z.object({
    days: z.coerce.number().int().min(1).max(3650).default(30),
    eventIds: z.array(eventIdSchema).min(1),
  }).parse(req.body);
  res.json(await deleteOldClosedEvents(body.eventIds, body.days));
}));

overtimeRouter.post('/admin/events', admin, asyncRoute(async (req, res) => {
  const body = eventInput.parse(req.body);
  const claims = claimsOf(req);
  const groupChatId = groupChatIdValue();
  const event = await createEvent({
    title: body.title, days: body.days, timeSlots: body.timeSlots,
    maxAgents: body.maxAgents, deadline: body.deadline ? new Date(body.deadline) : null,
    allowedClasses: body.allowedClasses, createdByTelegramId: BigInt(claims.telegramId), groupChatId,
  });
  if (groupChatId) {
    const username = process.env.BOT_USERNAME?.replace(/^@/, '').trim();
    await enqueue('otlock', 'OT_ANNOUNCEMENT', {
      chatId: groupChatId.toString(), message: formatAnnouncement(event), parseMode: 'Markdown',
      otlockEventId: event.id,
      ...(username ? { replyMarkup: { inline_keyboard: [[{ text: '📝 Sign Up Now', url: `https://t.me/${username}?start=signup_${event.id}` }]] } } : {}),
    });
  }
  res.status(201).json(safeJson(event));
}));

overtimeRouter.patch('/admin/events/:eventId', admin, asyncRoute(async (req, res) => {
  const body = eventInput.parse(req.body);
  const eventId = eventIdSchema.parse(req.params.eventId);
  const event = await updateEvent({
    eventId, title: body.title, days: body.days, timeSlots: body.timeSlots,
    maxAgents: body.maxAgents, deadline: body.deadline ? new Date(body.deadline) : null,
    allowedClasses: body.allowedClasses,
  });
  const username = process.env.BOT_USERNAME?.replace(/^@/, '').trim() ?? '';
  await refreshAnnouncement(event, username);
  res.json(safeJson(event));
}));

overtimeRouter.post('/admin/events/:eventId/close', admin, asyncRoute(async (req, res) => {
  const id = eventIdSchema.parse(req.params.eventId);
  const event = await getEventRow(id);
  if (!event) throw new HttpError(404, 'Event not found.', 'NOT_FOUND');
  if (!event.isOpen) throw new HttpError(409, 'This event is already closed.', 'EVENT_CLOSED');
  res.json({ closed: await closeForReview(id) });
}));

overtimeRouter.patch('/admin/events/:eventId/disabled-days', admin, asyncRoute(async (req, res) => {
  const id = eventIdSchema.parse(req.params.eventId);
  const { days } = z.object({ days: z.array(z.string()) }).parse(req.body);
  const event = await getEvent(id, false);
  if (!event) throw new HttpError(404, 'Event not found.', 'NOT_FOUND');
  await setDisabledDays(id, [...new Set(days.filter((day) => event.days.includes(day as never)))]);
  res.json({ disabledDays: days });
}));

overtimeRouter.delete('/admin/events/:eventId/signups/:signupId', admin, asyncRoute(async (req, res) => {
  const eventId = eventIdSchema.parse(req.params.eventId);
  const signupId = eventIdSchema.parse(req.params.signupId);
  const signup = await prisma.oTLockSignup.findFirst({ where: { id: signupId, eventId }, include: { event: true, agent: true } });
  const removed = await deleteScopedSignup(eventId, signupId);
  if (removed && signup) await enqueue('otlock', 'OT_CLOSURE_NOTICE', {
    chatId: signup.agentTelegramId.toString(),
    message: `An admin removed your ${signup.day} signup for ${signup.event.title}.`,
  });
  res.json({ removed });
}));

overtimeRouter.get('/admin/events/:eventId/report', admin, asyncRoute(async (req, res) => {
  const event = await getEventRow(eventIdSchema.parse(req.params.eventId));
  if (!event) throw new HttpError(404, 'Event not found.', 'NOT_FOUND');
  const signups = await getSignups(event.id);
  res.json(safeJson({ event, signups, list: formatSignupList(event, signups), summary: formatSummary(event, signups), csv: generateCsv(event, signups) }));
}));

overtimeRouter.post('/admin/events/:eventId/approve-closure', admin, asyncRoute(async (req, res) => {
  const id = eventIdSchema.parse(req.params.eventId);
  const event = await getEventRow(id);
  if (!event) throw new HttpError(404, 'Event not found.', 'NOT_FOUND');
  if (event.isOpen) throw new HttpError(409, 'Close signup and review the list before publishing it.', 'EVENT_STILL_OPEN');
  if (!(await guardGroupPost(id))) throw new HttpError(409, 'The final list was already posted.', 'ALREADY_POSTED');
  try {
    const posted = await postFinalListToGroup(event);
    if (!posted) throw new HttpError(503, 'The announcement group is not configured.', 'GROUP_NOT_CONFIGURED');
    const report = generateCsv(event, await getSignups(id));
    for (const chatId of await adminRecipients()) {
      await enqueue('otlock', 'OT_CLOSURE_NOTICE', { chatId, method: 'sendDocument', message: `Final list CSV — ${event.title}`, fileName: `ot-${event.id}.csv`, fileContent: report });
    }
    res.json({ posted: true });
  } catch (error) {
    await releaseGroupPost(id);
    throw error;
  }
}));

overtimeRouter.get('/admin/admins', admin, asyncRoute(async (_req, res) => res.json((await getDynamicAdmins()).map((row) => ({ ...row, telegramId: row.telegramId.toString(), addedBy: row.addedBy.toString() })))));
overtimeRouter.post('/admin/admins', admin, asyncRoute(async (req, res) => {
  const body = z.object({ telegramId: z.string().regex(/^\d+$/), telegramUsername: z.string().nullable().optional(), telegramName: z.string().nullable().optional() }).parse(req.body);
  await addDynamicAdmin({ telegramId: BigInt(body.telegramId), telegramUsername: body.telegramUsername ?? null, telegramName: body.telegramName ?? null, addedBy: BigInt(claimsOf(req).telegramId) });
  res.status(201).json({ added: true });
}));
overtimeRouter.delete('/admin/admins/:telegramId', admin, asyncRoute(async (req, res) => {
  const id = z.string().regex(/^\d+$/).parse(req.params.telegramId);
  await removeDynamicAdmin(BigInt(id));
  res.json({ removed: true });
}));
