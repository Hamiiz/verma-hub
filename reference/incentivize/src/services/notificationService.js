const prisma = require('../database/prisma');
const logger = require('../utils/logger');

// Small delay between messages to stay under Telegram's ~30 msg/sec rate limit
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class NotificationService {
  constructor() {
    this.bot = null;
  }

  setBot(bot) {
    this.bot = bot;
  }

  async sendBroadcast(message, senderId) {
    if (!this.bot) throw new Error('Bot instance not initialized');

    try {
      const linkedUsers = await prisma.user.findMany({
        where: { isLinked: true, telegramId: { not: null } },
        select: { telegramId: true, nameId: true }
      });

      let successCount = 0;
      let failCount = 0;

      for (const user of linkedUsers) {
        try {
          await this.bot.sendMessage(user.telegramId, `📢 *Announcement*\n\n${message}`, { parse_mode: 'Markdown' });
          successCount++;
        } catch (error) {
          logger.error(`Failed to broadcast to ${user.nameId}: ${error.message}`);
          failCount++;
        }
        await sleep(50); // avoid Telegram 429 errors
      }

      // Create record in database
      await prisma.notification.create({
        data: {
          type: 'BROADCAST',
          message: message,
          processedBy: senderId.toString(),
          successCount: successCount,
          failCount: failCount
        }
      });

      logger.info(`Broadcast sent by ${senderId}. Success: ${successCount}, Fail: ${failCount}`);

      return { success: successCount, failed: failCount };
    } catch (error) {
      logger.error(`Broadcast error: ${error.message}`);
      throw error;
    }
  }

  async sendIncentiveUpdateNotification(month, affectedNameIds, processedByTelegramId) {
    if (!this.bot) {
      throw new Error('Bot instance not initialized in NotificationService');
    }
    try {

      const linkedUsers = await prisma.user.findMany({
        where: {
          nameId: { in: affectedNameIds },
          isLinked: true,
          telegramId: { not: null }
        },
        select: {
          telegramId: true,
          nameId: true,
          firstName: true,
          fullName: true
        }
      });

      let notifiedCount = 0;
      let failedNotifications = [];

      const message = `🎉 Good news! Your incentive for ${month} has been updated and is now available for viewing. Use /current to check your latest incentive!`;

      for (const user of linkedUsers) {
        try {
          await this.bot.sendMessage(user.telegramId, message);
          notifiedCount++;
        } catch (error) {
          logger.error(`Failed to notify user ${user.telegramId}: ${error.message}`);
          failedNotifications.push(user.nameId);
        }
      }


      if (notifiedCount > 0 || failedNotifications.length > 0) {
        await prisma.notification.create({
          data: {
            type: 'INCENTIVE',
            month: month,
            processedBy: processedByTelegramId.toString(),
            successCount: notifiedCount,
            failCount: failedNotifications.length
          }
        });
      }

      return {
        totalUsers: linkedUsers.length,
        notified: notifiedCount,
        failed: failedNotifications.length,
        failedNameIds: failedNotifications
      };
    } catch (error) {
      logger.error(`Error in notification service: ${error.message}`);
      throw error;
    }
  }

  async getNotificationHistory(limit = 10) {
    return await prisma.notification.findMany({
      orderBy: {
        sentAt: 'desc'
      },
      take: limit
    });
  }

  /**
   * Sends a Telegram notification to the surviving (target) user after a merge.
   * Safe to call even if the user is not linked — it silently skips in that case.
   */
  async sendMergeNotification(targetUser, sourceUser) {
    if (!this.bot) {
      logger.warn('sendMergeNotification: bot not initialized, skipping.');
      return;
    }
    if (!targetUser.isLinked || !targetUser.telegramId) {
      // Target user has no Telegram link — nothing to notify
      return;
    }
    const message =
      `🔀 *Account Merge Notice*\n\n` +
      `Your account has been updated by an administrator.\n\n` +
      `The record for *${sourceUser.fullName}* has been merged into your account. ` +
      `Any incentive records from that account have been transferred to yours.\n\n` +
      `Use /history to view your updated incentive history.`;
    try {
      await this.bot.sendMessage(targetUser.telegramId, message, { parse_mode: 'Markdown' });
      logger.info(`Merge notification sent to ${targetUser.nameId} (${targetUser.telegramId})`);
    } catch (err) {
      logger.warn(`Could not send merge notification to ${targetUser.nameId}: ${err.message}`);
    }
  }
}

module.exports = new NotificationService();