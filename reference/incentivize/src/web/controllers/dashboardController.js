const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const session = require('express-session');
const jwt = require('jsonwebtoken');
const logger = require('../../utils/logger');

const upload = multer({ dest: 'uploads/' });

// JWT helpers
const JWT_SECRET = process.env.JWT_SECRET || 'incentivize_mobile_secret_change_me';
const JWT_EXPIRES = '30d'; // 30-day tokens for mobile

module.exports = (app, { authService, excelService, incentiveService, userService, notificationService }) => {

    // 1. Session Configuration
    app.use(session({
        secret: process.env.SESSION_SECRET || 'fallback_secret_should_be_changed',
        resave: false,
        saveUninitialized: false,
        cookie: { secure: false, maxAge: 24 * 60 * 60 * 1000 } // 24 hours (Secure: true if HTTPS)
    }));

    // 2. Authentication Middleware
    const requireAuth = (req, res, next) => {
        if (req.session && req.session.isAdmin) {
            next();
        } else {
            res.redirect('/login');
        }
    };

    // 3a. Token-based auth middleware (for mobile app)
    const requireToken = (req, res, next) => {
        // Accept session (web dashboard)
        if (req.session && req.session.isAdmin) return next();
        // Accept Bearer JWT (mobile app)
        const authHeader = req.headers['authorization'];
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.slice(7);
            try {
                const decoded = jwt.verify(token, JWT_SECRET);
                req.mobileUser = decoded;
                return next();
            } catch (err) {
                return res.status(401).json({ error: 'Invalid or expired token' });
            }
        }
        res.status(401).json({ error: 'Unauthorized' });
    };

    // Mobile Login — returns JWT
    app.post('/api/auth/mobile-login', (req, res) => {
        const { username, password } = req.body;
        const adminUser = process.env.ADMIN_USER || 'admin';
        const adminPass = process.env.ADMIN_PASSWORD;

        if (!adminPass) {
            return res.status(500).json({ success: false, error: 'Server misconfiguration' });
        }

        if (username === adminUser && password === adminPass) {
            const token = jwt.sign(
                { username, role: 'admin' },
                JWT_SECRET,
                { expiresIn: JWT_EXPIRES }
            );
            logger.info(`Mobile login: ${username}`);
            res.json({ success: true, token, username });
        } else {
            logger.warn(`Failed mobile login attempt for: ${username}`);
            res.status(401).json({ success: false, error: 'Invalid credentials' });
        }
    });

    // Token verify endpoint
    app.get('/api/auth/verify', (req, res) => {
        const authHeader = req.headers['authorization'];
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({ valid: false });
        }
        try {
            const decoded = jwt.verify(authHeader.slice(7), JWT_SECRET);
            res.json({ valid: true, user: decoded });
        } catch {
            res.status(401).json({ valid: false });
        }
    });

    // 3b. Public Routes (Login)
    app.get('/login', (req, res) => {
        if (req.session && req.session.isAdmin) {
            return res.redirect('/admin');
        }
        res.sendFile(path.join(__dirname, '../public/login.html'));
    });

    // Login API
    app.post('/api/auth/login', (req, res) => {
        const { username, password } = req.body;

        const adminUser = process.env.ADMIN_USER || 'admin';
        const adminPass = process.env.ADMIN_PASSWORD;

        if (!adminPass) {
            logger.error('ADMIN_PASSWORD not set');
            return res.status(500).json({ success: false, error: 'Server misconfiguration' });
        }

        if (username === adminUser && password === adminPass) {
            req.session.isAdmin = true;
            req.session.user = username;
            logger.info(`Admin logged in: ${username}`);
            res.json({ success: true });
        } else {
            logger.warn(`Failed login attempt for: ${username}`);
            res.status(401).json({ success: false, error: 'Invalid credentials' });
        }
    });

    // Logout API
    app.post('/api/auth/logout', (req, res) => {
        req.session.destroy(err => {
            if (err) return res.status(500).json({ success: false });
            res.json({ success: true });
        });
    });

    // 4. Protected Routes
    // Serve Static Files
    app.use('/admin', requireAuth, express.static(path.join(__dirname, '../public')));

    // Serve Dashboard HTML
    app.get('/admin', requireAuth, (req, res) => {
        res.sendFile(path.join(__dirname, '../public/index.html'));
    });

    // API Router
    const router = express.Router();

    // API Middleware — accept session OR Bearer JWT
    router.use(requireToken);

    // ---- DASHBOARD API ENDPOINTS ----

    // List Users
    router.get('/users', async (req, res) => {
        try {
            const users = await userService.getAllUsers();
            res.json(users);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Unlink User
    router.post('/unlink', async (req, res) => {
        try {
            const { nameId } = req.body;
            const result = await authService.unlinkAccount(nameId);
            res.json({ success: true, message: result.message || 'Unlinked successfully' });
        } catch (error) {
            res.status(400).json({ success: false, error: error.message });
        }
    });

    // Find Potential Duplicates
    router.get('/duplicates', async (req, res) => {
        try {
            const duplicates = await userService.findPotentialDuplicates();
            res.json(duplicates);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Merge Duplicates
    router.post('/duplicates/merge', async (req, res) => {
        try {
            const { targetUserId, sourceUserId } = req.body;
            if (!targetUserId || !sourceUserId) {
                return res.status(400).json({ success: false, error: 'Both targetUserId and sourceUserId are required' });
            }
            const tId = parseInt(targetUserId, 10);
            const sId = parseInt(sourceUserId, 10);

            // Snapshot source user before it gets deleted by the merge
            const sourceUser = await userService.getUserById(sId);
            if (!sourceUser) return res.status(404).json({ success: false, error: 'Source user not found' });

            const result = await userService.mergeUsers(tId, sId);

            // Fetch updated target (link may have been transferred during merge)
            const targetUser = await userService.getUserById(tId);
            if (targetUser) {
                // Fire-and-forget — don't let notification failure block the response
                notificationService.sendMergeNotification(targetUser, sourceUser).catch(() => {});
            }

            res.json(result);
        } catch (error) {
            res.status(400).json({ success: false, error: error.message });
        }
    });

    // Delete User (cascades incentives via DB constraint)
    router.delete('/users/:id', async (req, res) => {
        try {
            const userId = parseInt(req.params.id, 10);
            if (isNaN(userId)) return res.status(400).json({ success: false, error: 'Invalid user ID' });
            await userService.deleteUser(userId);
            res.json({ success: true, message: 'User and all associated incentive records deleted.' });
        } catch (error) {
            res.status(400).json({ success: false, error: error.message });
        }
    });

    // Recent Incentive Updates
    router.get('/recent-incentives', async (req, res) => {
        try {
            const prisma = app.get('prisma');
            const limit = parseInt(req.query.limit, 10) || 10;
            const recent = await prisma.incentive.findMany({
                orderBy: { createdAt: 'desc' },
                take: limit,
                include: {
                    user: { select: { fullName: true, nameId: true } }
                }
            });
            res.json(recent);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Reports — Top Earners
    router.get('/reports/top-earners', async (req, res) => {
        try {
            const data = await incentiveService.getTopEarnersReport();
            res.json(data);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Reports — Inactive Users
    router.get('/reports/inactive', async (req, res) => {
        try {
            const data = await incentiveService.getInactiveUsersReport();
            res.json(data);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Upload Incentives (Preview Only)
    router.post('/upload', upload.single('file'), async (req, res) => {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'No file uploaded' });
        }

        try {
            const results = await excelService.parseAndPreviewIncentiveFile(req.file.path);

            res.json({
                success: true,
                message: 'File uploaded and parsed successfully',
                data: results
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // Import Incentives (Finalize Import)
    router.post('/import', async (req, res) => {
        const { month, rows } = req.body;
        if (!month || !Array.isArray(rows)) {
            return res.status(400).json({ success: false, error: 'Month and rows are required' });
        }

        try {
            const adminUser = req.session.user || 'WEB_ADMIN';
            const results = await excelService.importIncentives(month, rows, adminUser);

            res.json({
                success: true,
                message: 'Incentives imported successfully',
                data: results
            });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    // Stats (for Overview dashboard)
    router.get('/stats', async (req, res) => {
        try {
            const prisma = app.get('prisma');
            const [totalUsers, linkedUsers, totalIncentives, totalAdmins, latestIncentive, monthlyGrouped] = await Promise.all([
                prisma.user.count({ where: { isArchived: false } }),
                prisma.user.count({ where: { isLinked: true, isArchived: false } }),
                prisma.incentive.count(),
                prisma.admin.count({ where: { isActive: true } }),
                prisma.incentive.findFirst({ orderBy: { month: 'desc' }, select: { month: true, amount: true } }),
                prisma.incentive.groupBy({
                    by: ['month'],
                    _sum: { amount: true },
                    orderBy: { month: 'desc' },
                    take: 6
                })
            ]);

            // Sum of all incentives for the latest month
            let latestMonthTotal = 0;
            if (latestIncentive) {
                const latestMonthGroup = monthlyGrouped.find(g => g.month === latestIncentive.month);
                if (latestMonthGroup) {
                    latestMonthTotal = latestMonthGroup._sum.amount || 0;
                }
            }

            // Format monthly data for charts: sort chronologically (oldest to newest)
            const monthlyData = monthlyGrouped.reverse().map(g => ({
                month: g.month,
                total: g._sum.amount || 0
            }));

            res.json({
                totalUsers,
                linkedUsers,
                unlinkedUsers: totalUsers - linkedUsers,
                totalIncentives,
                totalAdmins,
                latestMonth: latestIncentive ? latestIncentive.month : null,
                latestMonthTotal,
                monthlyData
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // History
    router.get('/history', async (req, res) => {
        try {
            const history = await notificationService.getNotificationHistory(20);
            res.json(history);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // List Admins
    router.get('/admins', async (req, res) => {
        try {
            const admins = await app.get('prisma').admin.findMany({
                where: { isActive: true },
                orderBy: { createdAt: 'asc' }
            });
            res.json(admins);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Add Admin
    router.post('/admins', async (req, res) => {
        try {
            const { telegramId, name } = req.body;
            if (!telegramId) throw new Error('Telegram ID is required');

            const newAdmin = await app.get('prisma').admin.upsert({
                where: { telegramId: telegramId.toString() },
                update: { isActive: true, name: name || `Admin-${telegramId}` },
                create: {
                    telegramId: telegramId.toString(),
                    name: name || `Admin-${telegramId}`,
                    isActive: true
                }
            });
            res.json({ success: true, admin: newAdmin });
        } catch (error) {
            res.status(400).json({ success: false, error: error.message });
        }
    });

    // Remove Admin
    router.post('/admins/remove', async (req, res) => {
        try {
            const { telegramId } = req.body;
            if (!telegramId) throw new Error('Telegram ID is required');

            await app.get('prisma').admin.update({
                where: { telegramId: telegramId.toString() },
                data: { isActive: false }
            });
            res.json({ success: true });
        } catch (error) {
            res.status(400).json({ success: false, error: error.message });
        }
    });

    // Broadcast Message
    router.post('/broadcast', async (req, res) => {
        try {
            const { message } = req.body;
            if (!message) throw new Error('Message content is required');

            const result = await notificationService.sendBroadcast(message, req.session.user || 'WEB_ADMIN');
            res.json({ success: true, result });
        } catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    });

    app.use('/api/admin', router);
};
