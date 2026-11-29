import { Router } from 'express';
import { z } from 'zod';
import { SCOPES } from '../../domain/scopes';
import {
  FeedbackError,
  addCategory,
  banUser,
  getActiveCategories,
  getProfile,
  getStats,
  listReplyRoutes,
  removeCategory,
  replyToFeedback,
  submitFeedback,
  toggleAnonymousDefault,
  unbanUser,
  upsertIdentity,
  type MediaType,
} from '../../domain/feedback/service';
import { authenticate, claimsOf, requireScope } from '../auth';
import { HttpError, asyncRoute } from '../http';

export const feedbackRouter = Router();
feedbackRouter.use(authenticate);

const identity = (req: Parameters<typeof claimsOf>[0]) => {
  const claims = claimsOf(req);
  return {
    telegramId: claims.telegramId,
    username: claims.username,
    firstName: claims.firstName,
    lastName: claims.lastName,
  };
};

feedbackRouter.get(
  '/profile',
  asyncRoute(async (req, res) => {
    res.json(await getProfile(claimsOf(req).telegramId));
  }),
);

feedbackRouter.post(
  '/identity',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        username: z.string().nullable().optional(),
        firstName: z.string().optional(),
        lastName: z.string().optional(),
      })
      .parse(req.body ?? {});
    await upsertIdentity({ telegramId: claimsOf(req).telegramId, ...body });
    res.json({ ok: true });
  }),
);

feedbackRouter.post(
  '/anonymous-default',
  asyncRoute(async (req, res) => {
    res.json({ isAnonymous: await toggleAnonymousDefault(claimsOf(req).telegramId) });
  }),
);

feedbackRouter.get(
  '/categories',
  asyncRoute(async (_req, res) => {
    res.json({ categories: await getActiveCategories() });
  }),
);

const mediaTypes: MediaType[] = [
  'PHOTO',
  'VIDEO',
  'VOICE',
  'AUDIO',
  'DOCUMENT',
  'STICKER',
  'VIDEO_NOTE',
];

feedbackRouter.post(
  '/submit',
  asyncRoute(async (req, res) => {
    const body = z
      .object({
        content: z.string().max(10_000).optional(),
        mediaType: z.enum(mediaTypes as [MediaType, ...MediaType[]]).optional(),
        mediaFileId: z.string().optional(),
        categoryId: z.number().int().positive().optional(),
        anonymous: z.boolean(),
      })
      .parse(req.body);
    try {
      res.json(await submitFeedback({ ...identity(req), ...body }));
    } catch (error) {
      if (error instanceof FeedbackError) {
        throw new HttpError(400, error.message, error.code);
      }
      throw error;
    }
  }),
);

feedbackRouter.use(requireScope(SCOPES.FEEDBACK_ADMIN));

feedbackRouter.get(
  '/reply-routes',
  asyncRoute(async (_req, res) => {
    res.json({ routes: await listReplyRoutes() });
  }),
);

feedbackRouter.post(
  '/reply',
  asyncRoute(async (req, res) => {
    const { messageId, text, followUpMessageId } = z
      .object({
        messageId: z.number().int().positive(),
        text: z.string().min(1),
        followUpMessageId: z.number().int().positive().optional(),
      })
      .parse(req.body);
    res.json({ ok: await replyToFeedback(messageId, text, followUpMessageId) });
  }),
);

feedbackRouter.post(
  '/categories/create',
  asyncRoute(async (req, res) => {
    const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
    const category = await addCategory(name);
    res.json({ category, categories: await getActiveCategories() });
  }),
);

feedbackRouter.post(
  '/categories/remove',
  asyncRoute(async (req, res) => {
    const { name } = z.object({ name: z.string().min(1) }).parse(req.body);
    const removed = await removeCategory(name);
    res.json({ removed, categories: await getActiveCategories() });
  }),
);

feedbackRouter.post(
  '/ban',
  asyncRoute(async (req, res) => {
    const body = z.object({ telegramId: z.string(), reason: z.string().optional() }).parse(req.body);
    const user = await banUser(body.telegramId, body.reason);
    if (!user) throw new HttpError(404, 'No user found with that Telegram ID.', 'NOT_FOUND');
    res.json({ banned: true });
  }),
);

feedbackRouter.post(
  '/unban',
  asyncRoute(async (req, res) => {
    const { telegramId } = z.object({ telegramId: z.string() }).parse(req.body);
    const user = await unbanUser(telegramId);
    if (!user) throw new HttpError(404, 'No user found with that Telegram ID.', 'NOT_FOUND');
    res.json({ banned: false });
  }),
);

feedbackRouter.get(
  '/stats',
  asyncRoute(async (_req, res) => {
    res.json(await getStats());
  }),
);
