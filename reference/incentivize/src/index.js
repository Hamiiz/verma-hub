require('dotenv').config();
const express = require('express');
const TelegramBot = require('node-telegram-bot-api');
const { PrismaClient } = require('@prisma/client');
const app = express();
const prisma = new PrismaClient();
app.set('prisma', prisma); // Make prisma available to controllers via app.get('prisma')
const logger = require('./utils/logger');

// Services
const notificationService = require('./services/notificationService');
const excelService = require('./services/excelService');
const incentiveService = require('./services/incentiveService');
const authService = require('./services/authService');
const userService = require('./services/userService');

// Controllers
const authController = require('./bot/controllers/authController');
const userController = require('./bot/controllers/userController');
const adminController = require('./bot/controllers/adminController');
const dashboardController = require('./web/controllers/dashboardController');

const bot = new TelegramBot(process.env.BOT_TOKEN);
notificationService.setBot(bot);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.post(`/webhook/${process.env.BOT_TOKEN}`, (req, res) => {
    bot.processUpdate(req.body);
    res.sendStatus(200);
});

// Initialize Controllers
authController(bot);
userController(bot);
adminController(bot, {
    authService,
    excelService,
    incentiveService,
    notificationService,
    userService,
    prisma
});

dashboardController(app, {
    authService,
    excelService,
    incentiveService,
    userService,
    notificationService
});

bot.on('webhook_error', (error) => {
    logger.error(`🌐 Webhook error: ${error}`);
});

process.on('unhandledRejection', (error) => {
    logger.error(`🔴 Unhandled rejection: ${error}`);
});

process.on('uncaughtException', (error) => {
    logger.error(`🔴 Uncaught exception: ${error}`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
    logger.info(`🚀 Incentive Bot server running on port ${PORT}`);
    try {
        const WEBHOOK_URL = process.env.WEBHOOK_URL;
        if (!WEBHOOK_URL) {
            logger.warn(' No WEBHOOK_URL found. Please set WEBHOOK_URL in environment variables.');
            return;
        }
        await bot.setWebHook(`${WEBHOOK_URL}/webhook/${process.env.BOT_TOKEN}`);
        logger.info(`✅ Webhook set: ${WEBHOOK_URL}/webhook/${process.env.BOT_TOKEN}`);

        const webhookInfo = await bot.getWebHookInfo();
        logger.info(`📝 Webhook info: ${JSON.stringify(webhookInfo)}`);
    } catch (error) {
        logger.error(`❌ Webhook setup failed: ${error.message}`);
    }
});
