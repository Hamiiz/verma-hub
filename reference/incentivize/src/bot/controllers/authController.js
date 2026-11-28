const authService = require('../../services/authService');
const userService = require('../../services/userService');
const { checkRateLimit } = require('../../utils/rateLimiter');

// ─── Shared handlers (called from both onText and callback_query) ─────────────

async function handleCurrent(bot, chatId, from) {
    const telegramId = from.id.toString();
    const result = checkRateLimit(telegramId);
    if (!result.allowed) {
        return bot.sendMessage(chatId,
            `⏳ You're sending commands too fast.\n\nPlease wait ${result.retryAfterSeconds}s before trying again.`);
    }

    const incentiveService = require('../../services/incentiveService');
    const userService = require('../../services/userService');

    try {
        const incentive = await incentiveService.getCurrentIncentive(telegramId);
        if (incentive) {
            // Only persist username if it changed
            const user = await userService.getUserByTelegramId(telegramId);
            const newUsername = from.username?.toString() || null;
            if (newUsername && user && user.username !== newUsername) {
                await userService.linkUsername(newUsername, telegramId);
            }
            bot.sendMessage(chatId,
                `💰 Hi ${from.first_name ?? ''}, Your Latest Incentive (${incentive.month}):\nAmount: ETB ${incentive.amount.toFixed(2)}`);
        } else {
            bot.sendMessage(chatId,
                'No incentive data found in your records. Please contact administrator if you believe this is an error.');
        }
    } catch (error) {
        if (error.message === 'NOT_LINKED') {
            bot.sendMessage(chatId,
                '🔗 Your account is not linked yet!\n\n' +
                'To view your incentives, you need to link your Telegram account with your employee record.\n\n' +
                'Please use /link to connect your account.');
        } else {
            bot.sendMessage(chatId, 'Error fetching incentive data. Please try again later.');
        }
    }
}

async function handleHistory(bot, chatId, from) {
    const telegramId = from.id.toString();
    const result = checkRateLimit(telegramId);
    if (!result.allowed) {
        return bot.sendMessage(chatId,
            `⏳ You're sending commands too fast.\n\nPlease wait ${result.retryAfterSeconds}s before trying again.`);
    }

    const incentiveService = require('../../services/incentiveService');

    try {
        const history = await incentiveService.getIncentiveHistory(telegramId, 6);

        if (history.length === 0) {
            bot.sendMessage(chatId, 'No incentive history found for your account.');
            return;
        }

        const max = Math.max(...history.map(r => r.amount));
        const bars = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
        const bar = (amount) => amount === 0 ? '▁' : bars[Math.min(7, Math.floor((amount / max) * 7))];

        // Trend arrow comparing latest vs previous
        let trend = '';
        if (history.length >= 2) {
            const diff = history[0].amount - history[1].amount;
            trend = diff > 0 ? ' 📈' : diff < 0 ? ' 📉' : ' ➡️';
        }

        let message = `📊 Your Incentive History (Last 6 Months):${trend}\n\n`;
        history.forEach(record => {
            message += `${bar(record.amount)} ${record.month}: ETB ${record.amount.toFixed(2)}\n`;
        });

        const total = history.reduce((sum, r) => sum + r.amount, 0);
        message += `\n💰 Total: ETB ${total.toFixed(2)}`;

        bot.sendMessage(chatId, message);
    } catch (error) {
        if (error.message === 'NOT_LINKED') {
            bot.sendMessage(chatId,
                '🔗 Your account is not linked yet!\n\n' +
                'To view your incentive history, you need to link your Telegram account with your employee record.\n\n' +
                'Please use /link to connect your account.');
        } else {
            bot.sendMessage(chatId, 'Error fetching history. Please try again later.');
        }
    }
}

async function handleLink(bot, chatId, from) {
    const telegramId = from.id.toString();
    const username = from.username?.toString() || null;

    try {
        const existingUser = await userService.getUserByTelegramId(telegramId);
        if (existingUser && existingUser.isLinked) {
            return bot.sendMessage(chatId,
                '✅ Your account is already linked!\n\n' +
                `Name: ${existingUser.fullName}\n` +
                `Name ID: ${existingUser.nameId}\n\n` +
                'You can use:\n' +
                '/current - Check current incentive\n' +
                '/history - View 6-month history');
        }
    } catch (error) {
        // non-fatal — continue to link flow
    }

    bot.sendMessage(chatId,
        '🔗 Account Linking\n\n' +
        'Please enter your Name ID below.\n\n' +
        '💡 Tip: tap the button below to see format examples first.',
        {
            reply_markup: {
                inline_keyboard: [[
                    { text: '📖 Show Format Guide', callback_data: 'link_guide' }
                ]]
            }
        }
    );

    // ── Listener with timeout to prevent ghost listeners ──────────────────────
    let resolved = false;

    const responseHandler = async (responseMsg) => {
        if (responseMsg.chat.id !== chatId) return;
        if (!responseMsg.text || responseMsg.text.startsWith('/')) return;

        resolved = true;
        bot.removeListener('message', responseHandler);

        const rl = checkRateLimit(telegramId);
        if (!rl.allowed) {
            return bot.sendMessage(chatId,
                `⏳ Too many attempts. Please wait ${rl.retryAfterSeconds}s and try /link again.`);
        }

        const nameId = responseMsg.text.trim().toUpperCase();

        try {
            await authService.linkAccount(telegramId, nameId, from.first_name, from.last_name || '', username);
            const user = await userService.getUserByTelegramId(telegramId);
            bot.sendMessage(chatId,
                `✅ Successfully Linked!\n\n` +
                `👤 ${user.fullName}\n` +
                `🆔 ${user.nameId}\n\n` +
                `You can now check your incentives:\n` +
                `💰 /current - This month's incentive\n` +
                `📊 /history - 6-month history`);
        } catch (error) {
            let message = '❌ Linking Failed\n\n';
            if (error.suggestions && error.suggestions.length > 0) {
                message += '❓ Name ID not found. Did you mean:\n\n';
                error.suggestions.forEach((s, i) => {
                    message += `  ${i + 1}. \`${s.nameId}\`  (${s.fullName})\n`;
                });
                message += '\n💡 Copy one of the above and try /link again.';
            } else {
                message +=
                    `Error: ${error.message}\n\n` +
                    'Please:\n' +
                    '• Double-check your Name ID spelling\n' +
                    '• Contact admin if you need help @hamiiz_mh \n' +
                    '• Try /link again';
            }
            bot.sendMessage(chatId, message);
        }
    };

    bot.on('message', responseHandler);

    // Auto-clean after 2 minutes if user never responds
    setTimeout(() => {
        if (!resolved) {
            bot.removeListener('message', responseHandler);
        }
    }, 2 * 60 * 1000);
}

// ─── Controller export ────────────────────────────────────────────────────────

module.exports = (bot) => {

    // /start — regular users
    bot.onText(/\/start/, async (msg) => {
        const chatId = msg.chat.id;
        const isUserAdmin = await authService.isAdmin(msg.from.id);

        if (isUserAdmin) {
            bot.sendMessage(chatId,
                `👑 Welcome Admin ${msg.from.first_name}!\n\n` +
                `📊 User Commands:\n` +
                `/profile - View your profile\n` +
                `/current - Check your latest incentive\n` +
                `/history - View 6-month history\n` +
                `/link - Link your account\n\n` +
                `👑 Admin Commands:\n` +
                `/upload - Upload incentive Excel file\n` +
                `/report - Generate reports\n` +
                `/unlink NAMEID - Unlink user account\n` +
                `/notifications - View notification history\n` +
                `/admin list - List all admins\n` +
                `/admin add ID - Add new admin\n` +
                `/admin remove ID - Remove admin\n` +
                `/cleanup - Manage inactive users`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                { text: '📤 Upload File', callback_data: 'cmd_upload' },
                                { text: '📊 Report', callback_data: 'cmd_report' }
                            ],
                            [
                                { text: '🔔 Notifications', callback_data: 'cmd_notifications' },
                                { text: '🗑️ Cleanup', callback_data: 'cmd_cleanup' }
                            ]
                        ]
                    }
                }
            );
        } else {
            bot.sendMessage(chatId,
                `👋 Welcome ${msg.from.first_name}!\n\n` +
                `I can help you check your incentives.\n` +
                `Use the buttons below or type commands directly.\n\n` +
                `💡 Tip: Use /profile to see your account details.`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                { text: '💰 Check Latest Incentive', callback_data: 'cmd_current' }
                            ],
                            [
                                { text: '📊 View History', callback_data: 'cmd_history' },
                                { text: '🔗 Link Account', callback_data: 'cmd_link' }
                            ]
                        ]
                    }
                }
            );
        }
    });

    // /help — context-aware for user and admin
    bot.onText(/\/help/, async (msg) => {
        const chatId = msg.chat.id;
        const isUserAdmin = await authService.isAdmin(msg.from.id);

        if (isUserAdmin) {
            bot.sendMessage(chatId,
                `📚 Command Reference\n\n` +
                `👤 User Commands:\n` +
                `/start - Show welcome message\n` +
                `/profile - View your profile\n` +
                `/current - Your latest incentive\n` +
                `/history - 6-month history\n` +
                `/link - Link your account\n\n` +
                `👑 Admin Commands:\n` +
                `/upload - Upload incentive Excel file\n` +
                `/report - Generate reports\n` +
                `/unlink NAMEID - Unlink a user account\n` +
                `/notifications - View notification history\n` +
                `/cleanup preview - See who would be removed\n` +
                `/cleanup run - Remove inactive users\n` +
                `/admin list - List all admins\n` +
                `/admin add ID - Add admin by Telegram ID or @username\n` +
                `/admin remove ID - Remove admin by Telegram ID\n` +
                `/webhook_info - View webhook status`
            );
        } else {
            bot.sendMessage(chatId,
                `📚 Available Commands\n\n` +
                `/current - Check your latest incentive\n` +
                `/history - View 6-month incentive history\n` +
                `/profile - View your account details\n` +
                `/link - Link your Telegram to your employee record\n\n` +
                `Need help? Contact your administrator.`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                { text: '💰 Latest Incentive', callback_data: 'cmd_current' },
                                { text: '📊 History', callback_data: 'cmd_history' }
                            ]
                        ]
                    }
                }
            );
        }
    });

    // /link
    bot.onText(/\/link/, (msg) => handleLink(bot, msg.chat.id, msg.from));

    // /current
    bot.onText(/\/current/, (msg) => handleCurrent(bot, msg.chat.id, msg.from));

    // /history
    bot.onText(/\/history/, (msg) => handleHistory(bot, msg.chat.id, msg.from));

    // Inline button handler
    bot.on('callback_query', async (query) => {
        const chatId = query.message.chat.id;
        const data = query.data;

        // User quick-action buttons
        if (data === 'cmd_current') {
            bot.answerCallbackQuery(query.id);
            return handleCurrent(bot, chatId, query.from);
        }
        if (data === 'cmd_history') {
            bot.answerCallbackQuery(query.id);
            return handleHistory(bot, chatId, query.from);
        }
        if (data === 'cmd_link') {
            bot.answerCallbackQuery(query.id);
            return handleLink(bot, chatId, query.from);
        }

        // Admin quick-action buttons (simulate text so adminController handles it)
        if (data === 'cmd_upload') {
            bot.answerCallbackQuery(query.id);
            return bot.sendMessage(chatId,
                '📤 Please upload the Excel file containing incentive data.\nThe file should have columns: FullName and Total');
        }
        if (data === 'cmd_report') {
            bot.answerCallbackQuery(query.id);
            return bot.sendMessage(chatId, '📊 Select Report Type:', {
                reply_markup: {
                    inline_keyboard: [
                        [{ text: 'Monthly Report', callback_data: 'report_monthly' }],
                        [{ text: 'Total Incentives', callback_data: 'report_total' }],
                        [{ text: 'User Linking Status', callback_data: 'report_linking' }]
                    ]
                }
            });
        }
        if (data === 'cmd_notifications') {
            bot.answerCallbackQuery(query.id);
            // Notif history is handled inside adminController via /notifications command
            // Instead we re-emit a synthetic message to trigger it cleanly
            bot.emit('message', {
                chat: query.message.chat,
                from: query.from,
                text: '/notifications',
                message_id: query.message.message_id
            });
            return;
        }
        if (data === 'cmd_cleanup') {
            bot.answerCallbackQuery(query.id);
            return bot.sendMessage(chatId,
                '🗑️ Storage Cleanup\n\n' +
                'Removes users who have received no incentives in the last 2 months.\n\n' +
                '/cleanup preview — See who would be removed\n' +
                '/cleanup run     — Delete inactive users');
        }

        // Link format guide
        if (data === 'link_guide') {
            bot.answerCallbackQuery(query.id);
            return bot.sendMessage(chatId,
                '📖 Name ID Format Guide\n\n' +
                'Standard (most people):\n' +
                'Format: FirstName + FatherInitial + FatherName\n' +
                '• Abebe Debebe  → AbebeDDebebe\n' +
                '• Helen Teshome → HelenTTeshome\n\n' +
                'If you share a FULLNAME with someone else use this one instead:\n' +
                'Format: FirstName + FatherInitial + GrandFatherName\n' +
                '• Ahmed Shemsu Ali → AhmedSAli\n' +
                '• Helen Teshome Demeke → HelenTDemeke\n\n' +
                'OR, use FirstName + GrandFatherInitial + GrandFatherName\n' +
                '• Ahmed Shemsu Ali → AhmedAAli\n' +
                '• Helen Teshome Demeke → HelenDDemeke\n\n' +

                'Now type your Name ID:');
        }
    });
};
