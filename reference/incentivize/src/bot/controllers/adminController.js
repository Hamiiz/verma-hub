const fs = require('fs');
const path = require('path');

module.exports = (bot, { authService, excelService, incentiveService, notificationService, userService, prisma }) => {

    // Helper check
    const isAdmin = async (telegramId) => {
        return await authService.isAdmin(telegramId);
    };

    /**
     * Sends a long message by chunking it if it exceeds Telegram's 4096 character limit.
     * It splits by newline to avoid cutting lines in half where possible.
     */
    const sendChunkedMessage = async (chatId, text, options = {}) => {
        const MAX_LENGTH = 4000;
        
        if (text.length <= MAX_LENGTH) {
            return await bot.sendMessage(chatId, text, options);
        }

        const chunks = [];
        let currentChunk = "";
        const lines = text.split('\n');

        for (const line of lines) {
            // If a single line is incredibly long (unlikely in reports), force split it
            if (line.length > MAX_LENGTH) {
                if (currentChunk) {
                    chunks.push(currentChunk);
                    currentChunk = "";
                }
                for (let i = 0; i < line.length; i += MAX_LENGTH) {
                    chunks.push(line.substring(i, i + MAX_LENGTH));
                }
                continue;
            }

            if (currentChunk.length + line.length + 1 > MAX_LENGTH) {
                chunks.push(currentChunk);
                currentChunk = line + '\n';
            } else {
                currentChunk += line + '\n';
            }
        }

        if (currentChunk) {
            chunks.push(currentChunk);
        }

        for (const chunk of chunks) {
            await bot.sendMessage(chatId, chunk, options);
        }
    };

    bot.onText(/\/upload/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            bot.sendMessage(chatId, "Access denied. Admin privileges required.");
            return;
        }

        bot.sendMessage(chatId,
            "Please upload the Excel file containing incentive data. " +
            "The file should have columns: FullName and Total");
    });

    bot.on('document', async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            return;
        }

        try {
            const processingMsg = await bot.sendMessage(chatId, "⏳ Parsing Excel file...");
            console.log('📄 Document received:', msg.document);

            const fileId = msg.document.file_id;
            const uploadDir = path.join(process.cwd(), 'uploads');

            if (!fs.existsSync(uploadDir)) {
                fs.mkdirSync(uploadDir);
                console.log('📁 Created uploads directory');
            }

            const file = await bot.getFile(fileId);
            console.log('📦 File info:', file);
            const filePath = await bot.downloadFile(fileId, uploadDir);
            console.log('✅ File downloaded at:', filePath);

            // Phase 1: Parse and preview
            const preview = await excelService.parseAndPreviewIncentiveFile(filePath);

            const autoMatched = preview.rows.filter(r => r.matchType === 'AUTO_MATCH');
            const fuzzyMatched = preview.rows.filter(r => r.matchType === 'FUZZY_MATCH');
            const newUsers = preview.rows.filter(r => r.matchType === 'NEW_USER');

            // Phase 2: Auto-import — auto-matched rows link to existing users,
            // fuzzy & new rows are created as new employees.
            // (For a full review, use the web dashboard instead.)
            const rowsToImport = [
                ...autoMatched.map(r => ({
                    fullName: r.fullName,
                    amount: r.amount,
                    resolution: 'link',
                    userId: r.user.id
                })),
                ...fuzzyMatched.map(r => ({
                    fullName: r.fullName,
                    amount: r.amount,
                    resolution: 'create'
                })),
                ...newUsers.map(r => ({
                    fullName: r.fullName,
                    amount: r.amount,
                    resolution: 'create'
                }))
            ];

            await bot.editMessageText("⏳ Importing incentives and sending notifications...", {
                chat_id: chatId,
                message_id: processingMsg.message_id
            });

            const results = await excelService.importIncentives(preview.month, rowsToImport, telegramId);

            let message = `✅ File processed successfully!\n\n`;
            message += `📅 Month: ${results.month || 'N/A'}\n`;
            message += `📊 Records processed: ${results.processed}\n`;
            message += `👤 New users created: ${results.newUsersCreated || 0}\n`;
            message += `❌ Errors: ${results.errors.length}\n`;

            if (fuzzyMatched.length > 0) {
                message += `\n⚠️ ${fuzzyMatched.length} name(s) had fuzzy matches and were created as new employees. Review via the web dashboard to merge them if needed:\n`;
                fuzzyMatched.slice(0, 5).forEach(r => {
                    const top = r.suggestions[0];
                    message += `  • "${r.fullName}" (closest: "${top.fullName}" ${top.similarity}%)\n`;
                });
                if (fuzzyMatched.length > 5) {
                    message += `  ... and ${fuzzyMatched.length - 5} more.\n`;
                }
            }

            if (results.notificationResults) {
                message += `\n📣 Notifications: ${results.notificationResults.notified || results.notificationResults.success || 0} sent`;
                if (results.notificationResults.failed > 0) {
                    message += `, ${results.notificationResults.failed} failed`;
                }
            }

            if (results.errors.length > 0) {
                message += `\n\nErrors:\n${results.errors.slice(0, 5).join('\n')}`;
                if (results.errors.length > 5) {
                    message += `\n... and ${results.errors.length - 5} more errors`;
                }
            }

            if (!message || message.trim() === '') {
                message = "Processing completed but no results to display.";
            }

            await bot.editMessageText(message, {
                chat_id: chatId,
                message_id: processingMsg.message_id
            });

        } catch (error) {
            console.error('Document upload error:', error);

            let errorMessage = "❌ Error processing file: " + error.message;
            if (!errorMessage || errorMessage.trim() === '') {
                errorMessage = "❌ An unknown error occurred while processing the file.";
            }

            bot.sendMessage(chatId, errorMessage);
        }
    });

    bot.onText(/\/report/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            bot.sendMessage(chatId, "Access denied. Admin privileges required.");
            return;
        }

        const options = {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '📅 Monthly Report',   callback_data: 'report_monthly' }],
                    [{ text: '💰 Total Incentives',  callback_data: 'report_total' }],
                    [{ text: '🔗 User Linking Status', callback_data: 'report_linking' }],
                    [{ text: '🏆 Top Earners',       callback_data: 'report_top_earners' }],
                    [{ text: '😴 Inactive Users',    callback_data: 'report_inactive' }],
                    [{ text: '⏱️ Recent Updates',   callback_data: 'report_recent' }]
                ]
            }
        };

        bot.sendMessage(chatId, "📊 Select Report Type:", options);
    });

    // /recent — quick shortcut to show latest incentive updates
    bot.onText(/\/recent/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            bot.sendMessage(chatId, "Access denied. Admin privileges required.");
            return;
        }

        try {
            const report = await incentiveService.getRecentUpdatesReport(10);
            await sendChunkedMessage(chatId, report);
        } catch (error) {
            bot.sendMessage(chatId, '❌ Error fetching recent updates: ' + error.message);
        }
    });
    bot.onText(/\/unlink (.+)/, async (msg, match) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            bot.sendMessage(chatId, "❌ Access denied. Admin privileges required.");
            return;
        }

        const nameId = match[1].trim().toUpperCase();

        try {
            const result = await authService.unlinkAccount(nameId);


            const message = typeof result === 'string' ? result : (result.message || `✅ Account "${nameId}" unlinked successfully`);

            if (message && message.trim() !== '') {
                bot.sendMessage(chatId, message);
            } else {
                bot.sendMessage(chatId, `✅ Account "${nameId}" unlinked successfully`);
            }
        } catch (error) {
            console.error('Unlink error:', error);

            let errorMessage = `❌ ${error.message}`;
            if (!errorMessage || errorMessage.trim() === '') {
                errorMessage = "❌ An error occurred while unlinking the account.";
            }

            bot.sendMessage(chatId, errorMessage);
        }
    });

    bot.onText(/\/admin list/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            await bot.sendMessage(chatId, "❌ Access denied. Admin privileges required.");
            return;
        }

        try {
            const admins = await prisma.admin.findMany({
                where: { isActive: true },
                orderBy: { createdAt: 'asc' }
            });

            if (admins.length === 0) {
                await bot.sendMessage(chatId, "No active administrators found.");
                return;
            }

            let message = "👑 Active Administrators:\n\n";

            for (const admin of admins) {
                try {
                    const userInfo = await bot.getChat(admin.telegramId);
                    const username = userInfo.username ? `@${userInfo.username}` : 'No username';
                    const displayName = userInfo.first_name || admin.name;
                    const isYou = admin.telegramId === telegramId ? ' 👈 (You)' : '';

                    message += `• ${displayName}${isYou}\n`;
                    message += `  👤 ${username}\n`;
                    message += `  🆔 ${admin.telegramId}\n`;
                    message += `  📅 ${admin.createdAt.toLocaleDateString()}\n\n`;
                } catch (error) {
                    const isYou = admin.telegramId === telegramId ? ' 👈 (You)' : '';
                    message += `• ${admin.name}${isYou}\n`;
                    message += `  🆔 ${admin.telegramId}\n`;
                    message += `  📅 ${admin.createdAt.toLocaleDateString()}\n\n`;
                }
            }

            message += `Total: ${admins.length} admin(s)`;

            await bot.sendMessage(chatId, message);
        } catch (error) {
            await bot.sendMessage(chatId, `❌ Error fetching admin list: ${error.message}`);
        }
    });

    // Accept: /admin add 123456789  OR  /admin add @username
    bot.onText(/\/admin add (@?\S+)/, async (msg, match) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            await bot.sendMessage(chatId, "❌ Access denied. Admin privileges required.");
            return;
        }

        const rawInput = match[1].trim();
        let newAdminTelegramId;
        let displayName;

        try {
            if (rawInput.startsWith('@') || isNaN(rawInput)) {
                // Resolve @username → numeric ID via Telegram API
                const username = rawInput.startsWith('@') ? rawInput.slice(1) : rawInput;
                await bot.sendMessage(chatId, `🔍 Resolving @${username}...`);
                const chatInfo = await bot.getChat(`@${username}`);
                newAdminTelegramId = String(chatInfo.id);
                displayName = chatInfo.first_name || username;
            } else {
                newAdminTelegramId = rawInput;
                displayName = `Admin-${rawInput}`;
            }
        } catch (resolveError) {
            await bot.sendMessage(chatId,
                `❌ Could not find a Telegram user for "${rawInput}".\n\n` +
                `Make sure the username is correct and the user has started the bot at least once.`);
            return;
        }

        try {
            const existingAdmin = await prisma.admin.findFirst({
                where: { telegramId: newAdminTelegramId, isActive: true }
            });

            if (existingAdmin) {
                await bot.sendMessage(chatId, `❌ ${rawInput} (${newAdminTelegramId}) is already an admin.`);
                return;
            }

            await prisma.admin.upsert({
                where: { telegramId: newAdminTelegramId },
                update: { isActive: true, name: displayName },
                create: { telegramId: newAdminTelegramId, name: displayName, isActive: true }
            });

            try {
                await bot.sendMessage(newAdminTelegramId,
                    `🎉 You have been added as an administrator!\n\n` +
                    `You now have access to admin commands:\n` +
                    `/upload - Upload incentive files\n` +
                    `/report - Generate reports\n` +
                    `/unlink - Unlink user accounts\n` +
                    `/duplicates - Find and merge duplicate users\n` +
                    `/notifications - View notification history\n` +
                    `/admin list - List all admins`);
            } catch (notifyError) {
                console.log('Note: Could not notify new admin - they may not have started the bot yet');
            }

            await bot.sendMessage(chatId,
                `✅ ${displayName} (${newAdminTelegramId}) has been added as admin!\n\n` +
                `They will gain admin access immediately.`);

        } catch (error) {
            console.error('Add admin error:', error);
            await bot.sendMessage(chatId, `❌ Error adding admin: ${error.message}`);
        }
    });

    bot.onText(/\/admin remove (\d+)/, async (msg, match) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            await bot.sendMessage(chatId, "❌ Access denied. Admin privileges required.");
            return;
        }

        const targetAdminTelegramId = match[1];
        if (targetAdminTelegramId === telegramId) {
            await bot.sendMessage(chatId, "❌ You cannot remove yourself as admin.");
            return;
        }

        const adminToRemove = await prisma.admin.findFirst({
            where: {
                telegramId: targetAdminTelegramId,
                isActive: true
            }
        });

        if (!adminToRemove) {
            await bot.sendMessage(chatId, `❌ User is not an admin.`);
            return;
        }

        // Remove admin (set inactive)
        await prisma.admin.update({
            where: { telegramId: targetAdminTelegramId },
            data: { isActive: false }
        });

        try {
            await bot.sendMessage(targetAdminTelegramId,
                "🔒 Your administrator privileges have been removed.");
        } catch (notifyError) {
            console.log('Could not notify removed admin');
        }

        await bot.sendMessage(chatId, `✅ @${targetAdminTelegramId} has been removed as admin.`);

    });

    bot.onText(/\/admin help/, async (msg) => {
        const chatId = msg.chat.id;

        const helpMessage =
            `👑 Admin Management (Username Support)\n\n` +
            `Add Admins:\n` +
            `/admin add 123456789 - Add by numeric ID\n\n` +
            `Remove Admins:\n` +
            `/admin remove 123456789 - Remove by ID\n\n` +
            `Other Commands:\n` +
            `/admin list - List all admins\n`;

        await bot.sendMessage(chatId, helpMessage);
    });

    bot.on('callback_query', async (callbackQuery) => {
        const message = callbackQuery.message;
        const chatId = message.chat.id;
        const telegramId = callbackQuery.from.id.toString();
        const data = callbackQuery.data;

        if (!await isAdmin(telegramId)) {
            bot.answerCallbackQuery(callbackQuery.id, { text: "Access denied.", show_alert: true });
            return;
        }

        try {
            if (data.startsWith('merge_dup:')) {
                const parts = data.split(':');
                const targetId = parseInt(parts[1]);
                const sourceId = parseInt(parts[2]);
                const index = parseInt(parts[3]);

                await bot.answerCallbackQuery(callbackQuery.id, { text: "Merging..." });
                await bot.editMessageText("⏳ Merging records...", { chat_id: chatId, message_id: message.message_id });
                
                const result = await userService.mergeUsers(targetId, sourceId);
                
                await bot.sendMessage(chatId, `✅ ${result.message}`);
                // Since we merged, the list shrunk by 1. The "next" pair is now at the *current* index.
                await sendDuplicatePrompt(chatId, index, message.message_id);
                return;
            }

            if (data.startsWith('skip_dup:')) {
                const nextIndex = parseInt(data.split(':')[1]);
                await bot.answerCallbackQuery(callbackQuery.id);
                await sendDuplicatePrompt(chatId, nextIndex, message.message_id);
                return;
            }

            if (data.startsWith('report_')) {
                await handleReportRequest(bot, message, data, callbackQuery.from.id, incentiveService, authService);
            }
        } catch (error) {
            console.error(error);
            bot.answerCallbackQuery(callbackQuery.id, { text: "Error processing request.", show_alert: true });
        }

        bot.answerCallbackQuery(callbackQuery.id);
    });

    async function handleReportRequest(bot, message, reportType, adminTelegramId, incentiveService, authService) {
        try {
            let reportData;
            let isPlainText = false;

            switch (reportType) {
                case 'report_monthly':
                    reportData = await incentiveService.getMonthlyReport();
                    break;
                case 'report_total':
                    reportData = await incentiveService.getTotalIncentivesReport();
                    break;
                case 'report_linking':
                    reportData = await authService.getLinkingStatusReport();
                    break;
                case 'report_top_earners': {
                    const data = await incentiveService.getTopEarnersReport(15);
                    if (!data.rows || data.rows.length === 0) {
                        reportData = '🏆 Top Earners\n\nNo incentive data available.';
                    } else {
                        reportData = `🏆 Top Earners (All-Time)\n\n`;
                        data.rows.forEach(r => {
                            reportData += `${r.rank}. ${r.fullName}\n`;
                            reportData += `   Total: ETB ${r.total.toLocaleString(undefined, { minimumFractionDigits: 2 })} over ${r.months} month(s)\n\n`;
                        });
                    }
                    isPlainText = true;
                    break;
                }
                case 'report_inactive': {
                    const data = await incentiveService.getInactiveUsersReport();
                    if (!data.latestMonth) {
                        reportData = '😴 Inactive Users\n\nNo data available.';
                    } else if (data.rows.length === 0) {
                        reportData = `😴 Inactive Users (${data.latestMonth})\n\n✅ All users received incentives this month!`;
                    } else {
                        reportData = `😴 Inactive Users — ${data.latestMonth}\n(${data.rows.length} users with no incentive this month)\n\n`;
                        data.rows.forEach(r => {
                            const linked = r.isLinked ? '🔗' : '🔓';
                            reportData += `${linked} ${r.fullName} (${r.nameId})\n`;
                        });
                    }
                    isPlainText = true;
                    break;
                }
                case 'report_recent':
                    reportData = await incentiveService.getRecentUpdatesReport(10);
                    isPlainText = true;
                    break;
            }

            if (!reportData) return;
            const opts = isPlainText ? {} : { parse_mode: 'Markdown' };
            await sendChunkedMessage(message.chat.id, reportData, opts);
        } catch (error) {
            bot.sendMessage(message.chat.id, "Error generating report: " + error.message);
        }
    }

    bot.onText(/\/notifications/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            bot.sendMessage(chatId, " Access denied. Admin privileges required.");
            return;
        }

        try {
            const history = await notificationService.getNotificationHistory(5);

            if (history.length === 0) {
                bot.sendMessage(chatId, "No notification history found.");
                return;
            }

            let message = "Recent Notifications:\n\n";
            history.forEach(notif => {
                const date = new Date(notif.sentAt).toLocaleDateString();
                message += `${notif.month} - Sent on ${date} by Admin ${notif.processedBy}\n`;
            });

            bot.sendMessage(chatId, message);
        } catch (error) {
            bot.sendMessage(chatId, " Error fetching notification history: " + error.message);
        }
    });

    bot.onText(/\/webhook_info/, async (msg) => {
        const chatId = msg.chat.id;

        if (!await isAdmin(msg.from.id)) {
            await bot.sendMessage(chatId, "❌ Access denied.");
            return;
        }

        try {
            const info = await bot.getWebHookInfo();
            let message = `🌐 Webhook Information:\n\n`;
            console.log(info)
            message += ` URL: ${info.url || 'Not set'}\n`;
            message += ` Pending updates: ${info.pending_update_count}\n`;
            message += ` Custom certificate: ${info.has_custom_certificate ? 'Yes' : 'No'}\n`;
            message += ` Last error: ${info.last_error_date ? new Date(info.last_error_date * 1000).toLocaleString() : 'None'}\n`;
            message += ` Error message: ${info.last_error_message || 'None'}\n`;

            await bot.sendMessage(chatId, message);
        } catch (error) {
            await bot.sendMessage(chatId, `❌ Error: ${error.message}`);
        }
    });

    // /cleanup preview  — show who would be removed without deleting
    // /cleanup run      — actually prune and notify
    bot.onText(/\/cleanup(?:\s+(preview|run))?/, async (msg, match) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();

        if (!await isAdmin(telegramId)) {
            await bot.sendMessage(chatId, '❌ Access denied. Admin privileges required.');
            return;
        }

        const subcommand = match[1]?.toLowerCase();

        if (!subcommand) {
            await bot.sendMessage(chatId,
                `🗑️ Storage Cleanup\n\n` +
                `Deletes incentive history and archives users who received no incentives in the last 2 months.\n\n` +
                `/cleanup preview — See who would be archived\n` +
                `/cleanup run     — Archive inactive users (sends a notification first)`
            );
            return;
        }

        if (subcommand === 'preview') {
            await bot.sendMessage(chatId, '🔍 Running preview — no changes will be made...');
            try {
                const result = await userService.pruneInactiveUsers(bot, true); // dryRun = true

                if (result.skippedReason) {
                    await bot.sendMessage(chatId, `ℹ️ Cleanup skipped: ${result.skippedReason}`);
                    return;
                }

                if (result.wouldDelete.length === 0) {
                    await bot.sendMessage(chatId, '✅ No inactive users found. Everyone is active!');
                    return;
                }

                // Build lines then chunk into ≤4000-char messages (Telegram hard limit: 4096)
                const CHUNK_LIMIT = 4000;
                const header = `⚠️ ${result.wouldDelete.length} user(s) would be archived (and their past incentives deleted):\n\n`;
                const footer = `\nRun /cleanup run to proceed with archiving.`;
                const lines  = result.wouldDelete.map(u => {
                    const linked = u.isLinked ? '🔗 linked' : '🔓 unlinked';
                    return `• ${u.fullName}  (${u.nameId})  [${linked}]\n`;
                });

                let chunk = header;
                let isFirst = true;
                for (const line of lines) {
                    // Reserve space for footer on every chunk in case it becomes the last
                    if (!isFirst && chunk.length + line.length + footer.length > CHUNK_LIMIT) {
                        await bot.sendMessage(chatId, chunk);
                        chunk = '';
                    }
                    chunk += line;
                    isFirst = false;
                }
                // Last chunk always gets the footer
                await bot.sendMessage(chatId, chunk + footer);
            } catch (error) {
                await bot.sendMessage(chatId, `❌ Preview failed: ${error.message}`);
            }
            return;
        }

        if (subcommand === 'run') {
            await bot.sendMessage(chatId, '⏳ Running cleanup — notifying and archiving inactive users...');
            try {
                const result = await userService.pruneInactiveUsers(bot, false);

                if (result.skippedReason) {
                    await bot.sendMessage(chatId, `ℹ️ Cleanup skipped: ${result.skippedReason}`);
                    return;
                }

                if (result.deleted === 0) {
                    await bot.sendMessage(chatId, '✅ No inactive users found. Nothing to clean up!');
                    return;
                }

                let message = `✅ Cleanup complete!\n\n`;
                message += `🗄️ Archived: ${result.deleted} user(s) (incentives deleted to save storage)\n`;
                message += `💬 Notified (notification sent): ${result.notified}\n`;
                if (result.months) {
                    message += `📅 Based on absence in: ${result.months.join(', ')}`;
                }

                await bot.sendMessage(chatId, message);
            } catch (error) {
                await bot.sendMessage(chatId, `❌ Cleanup failed: ${error.message}`);
            }
        }
    });

    // ---------------- DUPLICATES ---------------- //

    const sendDuplicatePrompt = async (chatId, index = 0, messageId = null) => {
        try {
            const duplicates = await userService.findPotentialDuplicates();
            
            if (duplicates.length === 0) {
                const msg = "✅ No potential duplicates found!";
                if (messageId) {
                    await bot.editMessageText(msg, { chat_id: chatId, message_id: messageId });
                } else {
                    await bot.sendMessage(chatId, msg);
                }
                return;
            }

            if (index >= duplicates.length) {
                const msg = "✅ You've reached the end of the duplicates list.";
                if (messageId) {
                    await bot.editMessageText(msg, { chat_id: chatId, message_id: messageId });
                } else {
                    await bot.sendMessage(chatId, msg);
                }
                return;
            }

            const d = duplicates[index];
            
            let msg = `⚠️ *Potential Duplicate found!* (${d.similarity}% match)\n\n`;
            msg += `*Record 1:*\nName: ${d.user1.fullName}\nID: ${d.user1.nameId}\nLinked: ${d.user1.isLinked ? 'Yes' : 'No'}\n\n`;
            msg += `*Record 2:*\nName: ${d.user2.fullName}\nID: ${d.user2.nameId}\nLinked: ${d.user2.isLinked ? 'Yes' : 'No'}\n\n`;
            msg += `_Pair ${index + 1} of ${duplicates.length}_`;

            const options = {
                parse_mode: 'Markdown',
                reply_markup: {
                    inline_keyboard: [
                        [{ text: `Merge 2 into 1`, callback_data: `merge_dup:${d.user1.id}:${d.user2.id}:${index}` }],
                        [{ text: `Merge 1 into 2`, callback_data: `merge_dup:${d.user2.id}:${d.user1.id}:${index}` }],
                        [{ text: `Skip`, callback_data: `skip_dup:${index + 1}` }]
                    ]
                }
            };

            if (messageId) {
                await bot.editMessageText(msg, { chat_id: chatId, message_id: messageId, ...options });
            } else {
                await bot.sendMessage(chatId, msg, options);
            }
        } catch (error) {
            console.error(error);
            bot.sendMessage(chatId, "❌ Error fetching duplicates.");
        }
    };

    bot.onText(/\/duplicates/, async (msg) => {
        const chatId = msg.chat.id;
        const telegramId = msg.from.id.toString();
        if (!await isAdmin(telegramId)) return;
        
        await bot.sendMessage(chatId, "🔍 Searching for duplicates...");
        await sendDuplicatePrompt(chatId, 0);
    });

};
