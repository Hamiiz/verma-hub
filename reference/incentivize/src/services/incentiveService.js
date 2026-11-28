const prisma = require('../database/prisma');

class IncentiveService {
  async getCurrentIncentive(telegramId) {

    const user = await prisma.user.findUnique({
      where: { telegramId }
    });

    if (!user) {
      throw new Error('NOT_LINKED');
    }

    if (!user.isLinked) {
      throw new Error('NOT_LINKED');
    }


    const latestIncentive = await prisma.incentive.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        month: true,
        amount: true,
        currency: true
      }
    });

    return latestIncentive;
  }

  async getIncentiveHistory(telegramId, months = 6) {

    const user = await prisma.user.findUnique({
      where: { telegramId }
    });

    if (!user) {
      throw new Error('NOT_LINKED');
    }

    if (!user.isLinked) {
      throw new Error('NOT_LINKED');
    }


    const history = await prisma.incentive.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: months
    });

    return history;
  }

  async createOrUpdateIncentive(nameId, month, amount) {
    const user = await prisma.user.findUnique({
      where: { nameId: nameId.toUpperCase() }
    });

    if (!user) {
      throw new Error(`User with Name ID ${nameId} not found`);
    }

    return await prisma.incentive.upsert({
      where: {
        userId_month: {
          userId: user.id,
          month: month
        }
      },
      update: {
        amount: amount
      },
      create: {
        userId: user.id,
        month: month,
        amount: amount
      }
    });
  }

  async getMonthlyReport() {
    const incentives = await prisma.incentive.groupBy({
      by: ['month'],
      _sum: {
        amount: true
      },
      _count: {
        id: true
      },
      orderBy: {
        month: 'desc'
      }
    });

    if (incentives.length === 0) {
      return "📊 *Monthly Incentive Report*\n\n_No incentive data available yet._";
    }

    let report = "📊 *Monthly Incentive Report*\n\n";
    let grandTotal = 0;
    let totalEmployees = 0;

    incentives.forEach(item => {
      const sum = item._sum.amount || 0;
      const count = item._count.id;
      const average = count > 0 ? (sum / count).toFixed(2) : 0;
      
      grandTotal += sum;
      totalEmployees += count;

      report += `📅 *${item.month}*\n`;
      report += `  • *Total:* ETB ${sum.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
      report += `  • *Employees:* ${count}\n`;
      report += `  • *Average:* ETB ${Number(average).toLocaleString(undefined, { minimumFractionDigits: 2 })}\n\n`;
    });

    report += `📈 *Overall Summary*\n`;
    report += `  • *Total Payouts:* ETB ${grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    report += `  • *Total Records:* ${totalEmployees}\n`;

    return report;
  }

  async getTotalIncentivesReport() {
    const result = await prisma.incentive.aggregate({
      _sum: {
        amount: true
      },
      _count: {
        id: true
      }
    });

    const totalAmount = result._sum.amount || 0;
    const totalCount = result._count.id || 0;
    const average = totalCount > 0 ? (totalAmount / totalCount).toFixed(2) : 0;

    let report = `💰 *Total Incentives Report*\n\n`;
    report += `💵 *Total Amount:* ETB ${totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    report += `👥 *Total Records:* ${totalCount}\n`;
    if (totalCount > 0) {
      report += `📊 *Avg Per Record:* ETB ${Number(average).toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
    }

    return report;
  }


  async getLatestAvailableMonth() {
    const latestIncentive = await prisma.incentive.findFirst({
      orderBy: { month: 'desc' },
      select: { month: true }
    });

    return latestIncentive?.month || 'No data available';
  }

  /**
   * Returns users sorted by total incentives received (all-time), with count and sum.
   * @param {number} limit
   */
  async getTopEarnersReport(limit = 15) {
    const grouped = await prisma.incentive.groupBy({
      by: ['userId'],
      _sum:   { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: limit
    });

    if (grouped.length === 0) {
      return { rows: [], message: 'No incentive data available.' };
    }

    // Fetch user details for the grouped results
    const userIds = grouped.map(g => g.userId);
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, fullName: true, nameId: true, isLinked: true }
    });
    const userMap = Object.fromEntries(users.map(u => [u.id, u]));

    const rows = grouped.map((g, idx) => ({
      rank:      idx + 1,
      userId:    g.userId,
      fullName:  userMap[g.userId]?.fullName || `User #${g.userId}`,
      nameId:    userMap[g.userId]?.nameId   || '—',
      isLinked:  userMap[g.userId]?.isLinked || false,
      total:     g._sum.amount || 0,
      months:    g._count.id
    }));

    return { rows };
  }

  /**
   * Returns users who have no incentive record in the latest month.
   */
  async getInactiveUsersReport() {
    const latestMonth = await this.getLatestAvailableMonth();
    if (latestMonth === 'No data available') {
      return { latestMonth: null, rows: [] };
    }

    // Get all non-archived users and check who has no incentive for the latest month
    const allUsers = await prisma.user.findMany({
      where: { isArchived: false },
      select: { id: true, fullName: true, nameId: true, isLinked: true,
                incentives: { where: { month: latestMonth }, select: { id: true } } }
    });

    const inactive = allUsers
      .filter(u => u.incentives.length === 0)
      .map(u => ({
        userId:   u.id,
        fullName: u.fullName,
        nameId:   u.nameId,
        isLinked: u.isLinked
      }));

    return { latestMonth, rows: inactive };
  }

  /**
   * Returns the most recently added incentive records with user info.
   * @param {number} limit
   */
  async getRecentUpdatesReport(limit = 10) {
    const recent = await prisma.incentive.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { user: { select: { fullName: true, nameId: true } } }
    });

    const esc = (str) => String(str || '').replace(/[_*`\[\]()]/g, '\\$&');

    let report = `⏱️ *Recent Incentive Updates* (last ${recent.length})\n\n`;
    if (recent.length === 0) {
      return report + '_No records found._';
    }

    recent.forEach((inc, i) => {
      const name = esc(inc.user?.fullName || `User #${inc.userId}`);
      const date = new Date(inc.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      report += `${i + 1}. ${name}\n`;
      report += `   📅 ${inc.month} — ETB ${inc.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}\n`;
      report += `   Added: ${date}\n\n`;
    });

    return report;
  }
}

module.exports = new IncentiveService();