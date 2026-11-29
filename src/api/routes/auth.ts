import { Router } from 'express';
import { z } from 'zod';
import { ensureUser } from '../../domain/users';
import { HttpError, asyncRoute } from '../http';
import { issueBotToken } from '../auth';
import { validateInitData } from '../initData';

export const authRouter = Router();

const miniAppSchema = z.object({ initData: z.string().min(1) });

authRouter.post(
  '/miniapp',
  asyncRoute(async (req, res) => {
    const { initData } = miniAppSchema.parse(req.body);
    let validated;
    try {
      validated = validateInitData(initData);
    } catch (error) {
      throw new HttpError(401, (error as Error).message, 'INVALID_INIT_DATA');
    }

    const user = await ensureUser(validated.telegramId, {
      username: validated.username ?? null,
      firstName: validated.firstName ?? 'Unknown',
      lastName: validated.lastName ?? null,
    });

    const token = await issueBotToken(validated.telegramId, undefined, {
      isAdminGroupMember: false,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName ?? undefined,
    });
    res.json({ ...token, telegramId: validated.telegramId });
  }),
);
