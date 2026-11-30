import { Router } from 'express';
import { z } from 'zod';
import { SCOPES } from '../../domain/scopes';
import {
  addAdmin,
  approveClosure,
  beginClosure,
  cancelEvent,
  cleanupOldEvents,
  commitSignup,
  createEvent,
  getEvent,
  getEventSignups,
  getEventStatus,
  getEventSummary,
  getAgent,
  getMySignups,
  daysTakenInOtherOpenEvents,
  isAdmin,
  listAdmins,
  listAgents,
  listOpenEvents,
  publishEvent,
  removeAdmin,
  removeSignup,
  setDisabledDays,
  signupViews,
  asEventLike,
  updateEvent,
  renameAgentByAdmin,
  upsertAgent,
} from '../../domain/overtime/service';
import { canRenameAgent, generateCsv } from '../../domain/overtime/rules';
import { authenticate, claimsOf, requireScope } from '../auth';
import { HttpError, asyncRoute } from '../http';
import { hasScope } from '../../infra/tokens';
import {
  overtimeAgentView,
  overtimeEventView,
  overtimeSignupListView,
  overtimeSignupView,
} from '../views';

export const overtimeRouter = Router();
overtimeRouter.use(authenticate);

overtimeRouter.get(
  '/events',
  asyncRoute(async (_req, res) => {
    const events = await listOpenEvents();
    res.json({
      events: events.map((event) => ({
        id: event.id,
        title: event.title,
        days: event.days,
        timeSlots: event.timeSlots,
        maxAgents: event.maxAgents,
        isFull: event.isFull,
        deadline: event.deadline,
        allowedClasses: event.allowedClasses,
        disabledDays: event.disabledDays,
      })),
    });
  }),
);

overtimeRouter.post(
  '/agents',
  asyncRoute(async (req, res) => {
    const body = z
      .object({ agentName: z.string().min(1), username: z.string().nullable().optional() })
      .parse(req.body);
    const claims = claimsOf(req);
    const existing = await getAgent(claims.telegramId);
    if (!canRenameAgent(existing?.agentName, body.agentName, hasScope(claims, SCOPES.OVERTIME_ADMIN))) {
      throw new HttpError(400, 'Please enter a roster name.', 'INVALID_AGENT_NAME');
    }
    let agent: Awaited<ReturnType<typeof upsertAgent>>;
    try {
      agent = await upsertAgent(claims.telegramId, body.agentName, body.username ?? claims.username);
    } catch (error) {
      if ((error as Error).message.includes('already assigned')) {
        throw new HttpError(409, (error as Error).message, 'ROSTER_NAME_TAKEN');
      }
      throw error;
    }
    res.json(overtimeAgentView(agent));
  }),
);

overtimeRouter.get(
  '/my',
  asyncRoute(async (req, res) => {
    const signups = await getMySignups(claimsOf(req).telegramId);
    res.json({
      active: signups.active.map(overtimeSignupView),
      closed: signups.closed.map(overtimeSignupView),
    });
  }),
);

overtimeRouter.get(
  '/agent',
  asyncRoute(async (req, res) => {
    const agent = await getAgent(claimsOf(req).telegramId);
    res.json(agent ? overtimeAgentView(agent) : null);
  }),
);

overtimeRouter.get(
  '/days-blocked',
  asyncRoute(async (req, res) => {
    const eventId = Number(req.query.eventId);
    if (!Number.isFinite(eventId) || eventId <= 0) {
      throw new HttpError(400, 'eventId is required.', 'BAD_REQUEST');
    }
    res.json({ days: await daysTakenInOtherOpenEvents(claimsOf(req).telegramId, eventId) });
  }),
);

overtimeRouter.post(
  '/signup',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        eventId: z.number().int().positive(),
        agentName: z.string().min(1),
        day: z.string().min(1),
        hours: z.number().positive(),
        classType: z.string().min(1),
      })
      .parse(req.body);
    const claims = claimsOf(req);
    const result = await commitSignup({
      ...body,
      telegramId: claims.telegramId,
      username: claims.username,
    });
    res.json({ result });
  }),
);

overtimeRouter.get(
  '/events/:id',
  asyncRoute(async (req, res) => {
    const event = await getEvent(Number(req.params.id));
    if (!event || !event.isOpen) throw new HttpError(404, 'OT event not found.', 'NOT_FOUND');
    res.json(overtimeEventView(event));
  }),
);

overtimeRouter.use(requireScope(SCOPES.OVERTIME_ADMIN));

const eventSchema = z.object({
  title: z.string().min(1),
  days: z.array(z.string()),
  timeSlots: z.record(z.array(z.number().positive().max(999.9).refine(
    (hours) => Math.abs(hours * 10 - Math.round(hours * 10)) < 1e-8,
    'Hours must use at most one decimal place.',
  ))),
  maxAgents: z.number().int().nullable(),
  deadline: z.string().datetime().nullable().optional(),
  allowedClasses: z.array(z.string()),
  groupChatId: z
    .string()
    .regex(/^-?\d+$/)
    .refine((value) => /^-?[1-9]\d*$/.test(value), 'groupChatId must be a valid non-zero chat id')
    .optional(),
});

overtimeRouter.post(
  '/events',
  asyncRoute(async (req, res) => {
    const body = eventSchema.parse(req.body);
    const claims = claimsOf(req);
    const event = await createEvent({
      ...body,
      deadline: body.deadline ? new Date(body.deadline) : null,
      createdByTelegramId: claims.telegramId,
    });
    res.status(201).json(overtimeEventView(event));
  }),
);

overtimeRouter.patch(
  '/events/:id',
  asyncRoute(async (req, res) => {
    const id = Number(req.params.id);
    const body = eventSchema.partial().parse(req.body);
    const { deadline, ...rest } = body;
    res.json(
      overtimeEventView(await updateEvent(id, {
        ...rest,
        ...(deadline !== undefined ? { deadline: deadline ? new Date(deadline) : null } : {}),
      })),
    );
  }),
);

overtimeRouter.post(
  '/events/:id/publish',
  asyncRoute(async (req, res) => {
    const id = Number(req.params.id);
    const { botUsername, groupChatId } = z.object({
      botUsername: z.string().default(''),
      groupChatId: z.string().regex(/^-?[1-9]\d*$/).optional(),
    }).parse(req.body ?? {});
    res.json(overtimeEventView(await publishEvent(id, botUsername, groupChatId)));
  }),
);

overtimeRouter.post(
  '/events/:id/close',
  asyncRoute(async (req, res) => {
    const id = Number(req.params.id);
    const { reason } = z
      .object({ reason: z.enum(['deadline', 'capacity', 'manual']).default('manual') })
      .parse(req.body ?? {});
    res.json({ triggered: await beginClosure(reason, id) });
  }),
);

overtimeRouter.post(
  '/events/:id/approve',
  asyncRoute(async (req, res) => {
    res.json(await approveClosure(Number(req.params.id)));
  }),
);

overtimeRouter.post(
  '/events/:id/cancel',
  asyncRoute(async (req, res) => {
    res.json({ deleted: await cancelEvent(Number(req.params.id), '') });
  }),
);

overtimeRouter.post(
  '/events/:id/disabled-days',
  asyncRoute(async (req, res) => {
    const { days, botUsername } = z
      .object({ days: z.array(z.string()), botUsername: z.string().default('') })
      .parse(req.body);
    res.json(await setDisabledDays(Number(req.params.id), days, botUsername));
  }),
);

overtimeRouter.get(
  '/events/:id/signups',
  asyncRoute(async (req, res) => {
    const signups = await getEventSignups(Number(req.params.id));
    res.json({ signups: signups.map(overtimeSignupListView) });
  }),
);

overtimeRouter.post(
  '/signups/:id/remove',
  asyncRoute(async (req, res) => {
    res.json({ removed: await removeSignup(Number(req.params.id), claimsOf(req).telegramId) });
  }),
);

overtimeRouter.get(
  '/events/:id/status',
  asyncRoute(async (req, res) => {
    const status = await getEventStatus(Number(req.params.id));
    if (!status) throw new HttpError(404, 'OT event not found.', 'NOT_FOUND');
    res.json({ ...status, event: overtimeEventView(status.event) });
  }),
);

overtimeRouter.get(
  '/events/:id/summary',
  asyncRoute(async (req, res) => {
    const summary = await getEventSummary(Number(req.params.id));
    if (!summary) throw new HttpError(404, 'OT event not found.', 'NOT_FOUND');
    res.json(summary);
  }),
);

overtimeRouter.get(
  '/events/:id/export',
  asyncRoute(async (req, res) => {
    const event = await getEvent(Number(req.params.id));
    if (!event) throw new HttpError(404, 'OT event not found.', 'NOT_FOUND');
    const csv = generateCsv(asEventLike(event), await signupViews(event.id));
    res.type('text/csv').send(csv);
  }),
);

overtimeRouter.get(
  '/agents',
  asyncRoute(async (_req, res) => {
    const agents = await listAgents();
    res.json({ agents: agents.map(overtimeAgentView) });
  }),
);

overtimeRouter.post(
  '/agents/:telegramId/rename',
  asyncRoute(async (req, res) => {
    const body = z.object({ agentName: z.string().min(1) }).parse(req.body);
    const agent = await renameAgentByAdmin(req.params.telegramId, body.agentName);
    res.json(overtimeAgentView(agent));
  }),
);

overtimeRouter.post(
  '/cleanup',
  asyncRoute(async (req, res) => {
    const { days } = z.object({ days: z.number().int().default(30) }).parse(req.body ?? {});
    res.json(await cleanupOldEvents(days));
  }),
);

overtimeRouter.get(
  '/admins',
  asyncRoute(async (_req, res) => {
    res.json(await listAdmins());
  }),
);

overtimeRouter.post(
  '/admins',
  asyncRoute(async (req, res) => {
    const body = z.object({ telegramId: z.string(), name: z.string().optional() }).parse(req.body);
    await addAdmin(body.telegramId, claimsOf(req).telegramId, body.name);
    res.json({ added: true });
  }),
);

overtimeRouter.delete(
  '/admins/:telegramId',
  asyncRoute(async (req, res) => {
    res.json({ removed: await removeAdmin(req.params.telegramId) });
  }),
);

overtimeRouter.get(
  '/is-admin',
  asyncRoute(async (req, res) => {
    res.json({ isAdmin: await isAdmin(claimsOf(req).telegramId) });
  }),
);
