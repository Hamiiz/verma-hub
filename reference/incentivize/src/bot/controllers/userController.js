const userService = require('../../services/userService');
const { checkRateLimit } = require('../../utils/rateLimiter');

module.exports = (bot) => {

    bot.onText(/\/profile/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        const rl = checkRateLimit(telegramId);
        if (!rl.allowed) {
            return bot.sendMessage(chatId,
                `⏳ You're sending commands too fast.\n\nPlease wait ${rl.retryAfterSeconds}s before trying again.`);
        }

        try {
            const user = await userService.getUserByTelegramId(telegramId);

            if (!user || !user.isLinked) {
                return bot.sendMessage(chatId,
                    '🔗 Your account is not linked yet!\n\n' +
                    'Use /link to connect your Telegram account with your employee record.');
            }

            const linkedDate = user.linkedAt
                ? new Date(user.linkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
                : 'Unknown';

            const tgHandle = user.username ? `@${user.username}` : 'Not set';

            bot.sendMessage(chatId,
                `👤 Your Profile\n\n` +
                `📛 Full Name: ${user.fullName}\n` +
                `🆔 Name ID: ${user.nameId}\n` +
                `💬 Telegram: ${tgHandle}\n` +
                `🔗 Linked: ✅ Yes\n` +
                `📅 Linked On: ${linkedDate}\n\n` +
                `Commands you can use:\n` +
                `💰 /current — Latest incentive\n` +
                `📊 /history — 6-month history`
            );
        } catch (error) {
            console.error('Error in /profile:', error.message);
            bot.sendMessage(chatId, 'Error fetching your profile. Please try again later.');
        }
    });
};
