import { Router } from 'express';
import { z } from 'zod';
import { ensureUser } from '../../domain/users';
import { issueBotToken, requireBotSecret } from '../auth';
import { asyncRoute } from '../http';

export const internalRouter = Router();

const tokenSchema = z.object({
  telegramId: z.string().regex(/^\d+$/),
  requestedScopes: z.array(z.string()).optional(),
  username: z.string().nullable().optional(),
  firstName: z.string().optional(),
  lastName: z.string().nullable().optional(),
  isAdminGroupMember: z.boolean().optional(),
  chatId: z.string().optional(),
});

internalRouter.use(requireBotSecret);

internalRouter.post(
  '/token',
  asyncRoute(async (req, res) => {
    const input = tokenSchema.parse(req.body);
    await ensureUser(input.telegramId, {
      username: input.username ?? undefined,
      firstName: input.firstName ?? undefined,
      lastName: input.lastName === undefined ? undefined : input.lastName,
    });

    const result = await issueBotToken(input.telegramId, input.requestedScopes, {
      isAdminGroupMember: input.isAdminGroupMember,
      chatId: input.chatId,
      username: input.username,
      firstName: input.firstName,
      lastName: input.lastName ?? undefined,
    });
    res.json(result);
  }),
);
