const prisma = require('../database/prisma');
const userService = require('./userService');

class AuthService {
  async linkAccount(telegramId, nameId, firstName, lastName, username) {
    return await userService.linkUserByNameId(nameId, telegramId, firstName, lastName, username);
  }

  async unlinkAccount(nameId) {
    const user = await prisma.user.findUnique({
      where: { nameId: nameId.toUpperCase() }
    });

    if (!user) {
      throw new Error('User not found');
    }

    return await prisma.user.update({
      where: { nameId: nameId.toUpperCase() },
      data: {
        isLinked: false,
        linkedAt: null,
        telegramId: null,
        username: null
      }
    });
  }

  async getLinkingStatusReport() {
    // Delegate to userService which has the correct Markdown-safe implementation
    return await userService.getLinkingStatusReport();
  }
  async isAdmin(telegramId) {
    const admin = await prisma.admin.findUnique({
      where: { telegramId: telegramId.toString() }
    });
    return !!(admin && admin.isActive);
  }
}

module.exports = new AuthService();