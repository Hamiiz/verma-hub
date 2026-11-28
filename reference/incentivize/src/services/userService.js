const prisma = require('../database/prisma');

class UserService {

  parseFullName(fullName) {
    // Remove extra spaces and split by space
    const nameParts = fullName.trim().split(/\s+/);

    if (nameParts.length < 2) {
      throw new Error(`Full name must have at least 2 parts: ${fullName}`);
    }

    // Determine if we have 2-part or 3-part name
    if (nameParts.length === 2) {
      // Format: FirstName LastName
      const firstName = nameParts[0];
      const lastName = nameParts[1];

      // For 2-part names: FirstName + L + LastName
      const nameId = firstName + lastName[0].toUpperCase() + lastName;

      return {
        firstName,
        lastName,
        fatherName: '', // Empty for 2-part names
        grandfatherName: '', // Empty for 2-part names
        nameId: nameId.toUpperCase(),
        // Generate all possible nameId formats
        possibleNameIds: [nameId.toUpperCase()],
        fullName: `${firstName} ${lastName}`
      };
    } else {
      // Format: FirstName FatherName GrandFatherName (3+ parts)
      const firstName = nameParts[0];
      const fatherName = nameParts[1];
      const grandfatherName = nameParts[2];

      // For 3-part names: FirstName + FatherInitial + GrandFatherName (existing format)
      const nameId1 = firstName + fatherName[0].toUpperCase() + grandfatherName;

      // NEW: FirstName + FatherInitial + FatherName (your new requirement)
      const nameId2 = firstName + fatherName[0].toUpperCase() + fatherName;

      // Generate array of possible nameId formats
      const possibleNameIds = [
        nameId1.toUpperCase(),  // e.g., HAMZAMSEYFEDIN
        nameId2.toUpperCase()   // e.g., HAMZAMMOHAMMED
      ];

      // Optional: Add more variants
      if (nameParts.length === 3) {
        // First + Last Initial + Last (HAMZASSEYFEDIN)
        const nameId3 = firstName + grandfatherName[0].toUpperCase() + grandfatherName;
        possibleNameIds.push(nameId3.toUpperCase());
      }

      return {
        firstName,
        fatherName,
        grandfatherName,
        nameId: nameId1.toUpperCase(), // Keep original as primary for backward compatibility
        possibleNameIds: possibleNameIds, // All possible formats
        fullName: `${firstName} ${fatherName} ${grandfatherName}`
      };
    }
  }

  async createOrGetUserFromFullName(fullName) {
    const nameData = this.parseFullName(fullName);

    try {
      // NEW: Try all possible nameId variants before creating
      let existingUser = null;

      for (const nameIdVariant of nameData.possibleNameIds) {
        const user = await prisma.user.findUnique({
          where: { nameId: nameIdVariant }
        });

        if (user) {
          existingUser = user;
          console.log(`Found existing user using variant: ${nameIdVariant} for ${fullName}`);
          break;
        }
      }

      if (existingUser) {
        return { ...existingUser, wasCreated: false };
      }

      // If no existing user found with any variant, create new one
      const newUser = await prisma.user.create({
        data: {
          nameId: nameData.nameId, // Primary nameId (original format)
          fullName: nameData.fullName,
          firstName: nameData.firstName,
          fatherName: nameData.fatherName || '',
          grandfatherName: nameData.grandfatherName || '',
          isLinked: false
        }
      });

      console.log(`Created new user: ${nameData.nameId} for ${fullName}`);
      return { ...newUser, wasCreated: true };
    } catch (error) {
      throw new Error(`Failed to create/get user ${nameData.nameId}: ${error.message}`);
    }
  }

  // Helper to generate possible nameId variants from a full name
  generateNameIdVariants(fullName) {
    try {
      const nameData = this.parseFullName(fullName);
      return nameData.possibleNameIds;
    } catch {
      return [];
    }
  }

  // Computes the Levenshtein edit distance between two strings
  levenshteinDistance(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) =>
      Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
    );
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
      }
    }
    return dp[a.length][b.length];
  }

  calculateSimilarity(nameA, nameB) {
    const clean = (str) => str.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/);
    const partsA = clean(nameA);
    const partsB = clean(nameB);
    
    const fullNameA = partsA.join(' ');
    const fullNameB = partsB.join(' ');
    
    if (fullNameA === fullNameB) {
      return 1.0;
    }
    
    // Heuristic 1: Exact match of first name + father name, but differing/missing grandfather name
    if (partsA[0] === partsB[0] && partsA[1] === partsB[1]) {
      return 0.90;
    }
    
    // Heuristic 2: General Levenshtein similarity on the full normalized name strings
    const maxLen = Math.max(fullNameA.length, fullNameB.length);
    if (maxLen === 0) return 0.0;
    
    const distance = this.levenshteinDistance(fullNameA, fullNameB);
    const levSim = 1 - distance / maxLen;
    
    // Heuristic 3: Check if same number of parts and only one part has a small typo (distance 1 or 2)
    if (partsA.length === partsB.length) {
      let typos = 0;
      let matchedParts = 0;
      for (let i = 0; i < partsA.length; i++) {
        if (partsA[i] === partsB[i]) {
          matchedParts++;
        } else {
          const dist = this.levenshteinDistance(partsA[i], partsB[i]);
          if (dist <= 2) {
            typos++;
          }
        }
      }
      if (matchedParts + typos === partsA.length && typos === 1) {
        return Math.max(0.85, levSim);
      }
    }
    
    return levSim;
  }

  async resolveUploadName(uploadedName) {
    let nameData;
    try {
      nameData = this.parseFullName(uploadedName);
    } catch (err) {
      // If name format is invalid, treat as new user or throw?
      return { matchType: 'NEW_USER', reason: err.message };
    }

    // 1. Try to find exact match by nameId variants or fullName
    let matchedUser = await prisma.user.findFirst({
      where: {
        OR: [
          { nameId: { in: nameData.possibleNameIds } },
          { fullName: { mode: 'insensitive', equals: nameData.fullName } }
        ]
      }
    });

    // 2. If not found, check UserAlias
    if (!matchedUser) {
      const aliasRecord = await prisma.userAlias.findFirst({
        where: { alias: { in: nameData.possibleNameIds } },
        include: { user: true }
      });
      if (aliasRecord) {
        matchedUser = aliasRecord.user;
      }
    }

    if (matchedUser) {
      return { matchType: 'AUTO_MATCH', user: matchedUser };
    }

    // 3. Perform fuzzy matching against all active users in database
    const allUsers = await prisma.user.findMany({
      select: { id: true, nameId: true, fullName: true, isArchived: true }
    });

    const suggestions = [];
    for (const user of allUsers) {
      const score = this.calculateSimilarity(nameData.fullName, user.fullName);
      if (score >= 0.80) {
        suggestions.push({
          id: user.id,
          nameId: user.nameId,
          fullName: user.fullName,
          isArchived: user.isArchived,
          similarity: Math.round(score * 100)
        });
      }
    }

    if (suggestions.length > 0) {
      suggestions.sort((a, b) => b.similarity - a.similarity);
      return {
        matchType: 'FUZZY_MATCH',
        suggestions: suggestions.slice(0, 3)
      };
    }

    return { matchType: 'NEW_USER' };
  }

  async findPotentialDuplicates() {
    const allUsers = await prisma.user.findMany({
      where: { isArchived: false },
      select: { id: true, nameId: true, fullName: true, telegramId: true, isLinked: true }
    });

    const duplicates = [];
    const processed = new Set();

    for (let i = 0; i < allUsers.length; i++) {
      for (let j = i + 1; j < allUsers.length; j++) {
        const u1 = allUsers[i];
        const u2 = allUsers[j];

        // Ensure we don't compare the same pair again (though inner loop structure prevents this inherently, 
        // we use a Set to avoid grouping duplicates redundantly in larger clusters if needed)
        const pairKey = `${u1.id}-${u2.id}`;
        if (processed.has(pairKey)) continue;

        const score = this.calculateSimilarity(u1.fullName, u2.fullName);
        if (score >= 0.80) {
          duplicates.push({
            user1: u1,
            user2: u2,
            similarity: Math.round(score * 100)
          });
          processed.add(pairKey);
        }
      }
    }

    // Sort by similarity descending
    return duplicates.sort((a, b) => b.similarity - a.similarity);
  }

  async mergeUsers(targetUserId, sourceUserId) {
    if (targetUserId === sourceUserId) {
      throw new Error("Cannot merge a user into themselves.");
    }

    const targetUser = await prisma.user.findUnique({ where: { id: targetUserId } });
    const sourceUser = await prisma.user.findUnique({
      where: { id: sourceUserId },
      include: { incentives: true }
    });

    if (!targetUser || !sourceUser) {
      throw new Error("One or both users not found.");
    }

    // Process Incentives
    for (const incentive of sourceUser.incentives) {
      // Check if target user already has an incentive for this month
      const existingIncentive = await prisma.incentive.findUnique({
        where: {
          userId_month: {
            userId: targetUser.id,
            month: incentive.month
          }
        }
      });

      if (existingIncentive) {
        // Conflict! Both users have an incentive for the same month.
        // We will keep the target's incentive and discard the source's (or you could sum them).
        // For now, we just delete the source's duplicate incentive.
        await prisma.incentive.delete({ where: { id: incentive.id } });
      } else {
        // Reassign to target user
        await prisma.incentive.update({
          where: { id: incentive.id },
          data: { userId: targetUser.id }
        });
      }
    }

    // Add source user's nameId as an alias for the target user (so future uploads auto-link)
    await this.addUserAlias(targetUser.id, sourceUser.nameId);
    
    // Check if source user had other aliases, move them to target user
    const sourceAliases = await prisma.userAlias.findMany({ where: { userId: sourceUser.id } });
    for (const alias of sourceAliases) {
      try {
        await prisma.userAlias.update({
          where: { id: alias.id },
          data: { userId: targetUser.id }
        });
      } catch (err) {
         // Alias might already exist on target, if so just delete the duplicate alias
         await prisma.userAlias.delete({ where: { id: alias.id } });
      }
    }

    // If source was linked to Telegram but target wasn't, we could move it, but usually the target is the active one.
    // For safety, if target is NOT linked but source IS, we transfer the link.
    if (!targetUser.isLinked && sourceUser.isLinked) {
      await prisma.user.update({
        where: { id: targetUser.id },
        data: {
          telegramId: sourceUser.telegramId,
          username: sourceUser.username,
          isLinked: true,
          linkedAt: sourceUser.linkedAt,
          isArchived: false
        }
      });
    }

    // Delete the source user
    await prisma.user.delete({ where: { id: sourceUser.id } });

    return { success: true, message: `Merged ${sourceUser.fullName} into ${targetUser.fullName}.` };
  }

  async addUserAlias(userId, alias) {
    const aliasUpper = alias.toUpperCase();
    try {
      const existing = await prisma.userAlias.findUnique({
        where: { alias: aliasUpper }
      });
      if (existing) {
        if (existing.userId === userId) {
          return existing;
        }
        throw new Error(`Alias ${aliasUpper} is already mapped to another user.`);
      }
      return await prisma.userAlias.create({
        data: {
          userId,
          alias: aliasUpper
        }
      });
    } catch (error) {
      console.error(`Failed to add user alias: ${error.message}`);
      throw error;
    }
  }

  // Returns up to `limit` closest nameIds from the database to the given input
  async findClosestNameIds(input, limit = 3) {
    const allUsers = await prisma.user.findMany({ select: { nameId: true, fullName: true } });

    // Build a flat list of all valid nameId candidates (primary + variants)
    const candidates = [];
    for (const u of allUsers) {
      candidates.push({ nameId: u.nameId, fullName: u.fullName });
      const variants = this.generateNameIdVariants(u.fullName);
      for (const v of variants) {
        if (v !== u.nameId) candidates.push({ nameId: v, fullName: u.fullName });
      }
    }

    // Score by Levenshtein distance and keep the closest ones
    const scored = candidates.map(c => ({
      ...c,
      distance: this.levenshteinDistance(input, c.nameId)
    }));

    scored.sort((a, b) => a.distance - b.distance);

    // Deduplicate by nameId and only return "plausible" suggestions (distance ≤ 5)
    const seen = new Set();
    const results = [];
    for (const item of scored) {
      if (item.distance > 5) break;
      if (!seen.has(item.nameId)) {
        seen.add(item.nameId);
        results.push(item);
        if (results.length >= limit) break;
      }
    }
    return results;
  }

  // UPDATED: linkUserByNameId - tries all possible nameId formats, suggests closest on failure
  async linkUserByNameId(nameId, telegramId, telegramFirstName, telegramLastName, username) {
    const nameIdUpper = nameId.toUpperCase();

    // First try exact match
    let user = await prisma.user.findUnique({
      where: { nameId: nameIdUpper }
    });

    // If not found, try all known variants for every user
    if (!user) {
      const allUsers = await prisma.user.findMany();

      for (const dbUser of allUsers) {
        const variants = this.generateNameIdVariants(dbUser.fullName);
        if (variants.includes(nameIdUpper)) {
          user = dbUser;
          console.log(`Found user ${user.nameId} via variant match: ${nameIdUpper}`);
          break;
        }
      }
    }

    if (!user) {
      // Find closest name IDs to help the user correct their typo
      const suggestions = await this.findClosestNameIds(nameIdUpper);
      const error = new Error('Name ID not found.');
      error.suggestions = suggestions;
      throw error;
    }

    if (user.telegramId && user.telegramId !== telegramId) {
      throw new Error('This account is already linked to another Telegram account. Please contact administrator.');
    }

    return await prisma.user.update({
      where: { nameId: user.nameId },
      data: {
        telegramId,
        username: username || null,
        isLinked: true,
        isArchived: false,
        linkedAt: new Date()
      }
    });
  }

  // UPDATED: getUserByNameId - tries all possible formats
  async getUserByNameId(nameId) {
    const nameIdUpper = nameId.toUpperCase();

    // First try exact match
    const user = await prisma.user.findUnique({
      where: { nameId: nameIdUpper }
    });

    if (user) return user;

    // If not found, try to find by checking variants
    const allUsers = await prisma.user.findMany();

    for (const dbUser of allUsers) {
      const variants = this.generateNameIdVariants(dbUser.fullName);
      if (variants.includes(nameIdUpper)) {
        console.log(`Found user ${dbUser.nameId} via variant match: ${nameIdUpper}`);
        return dbUser;
      }
    }

    return null;
  }

  async getUserByTelegramId(telegramId) {
    return await prisma.user.findUnique({
      where: { telegramId }
    });
  }

  async getAllUsers() {
    return await prisma.user.findMany({
      orderBy: { nameId: 'asc' }
    });
  }

  // Permanently delete a user and their incentives (DB cascade handles incentives)
  async deleteUser(userId) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new Error(`User with ID ${userId} not found`);
    await prisma.user.delete({ where: { id: userId } });
    return { success: true };
  }

  async getUserById(userId) {
    return await prisma.user.findUnique({ where: { id: userId } });
  }
  // TIME LIMITED FUNCTION TO BE REMOVED
  async linkUsername(username, telegramId) {
    try {
      await prisma.user.update({
        where: {
          telegramId
        },
        data: {
          username
        }
      });
      return

    } catch (err) {
      console.error(`Error linking username ${username} to tgID ${telegramId} \n
          ERR:${err}`)
      return

    }
  }

  async unlinkAccount(nameId) {
    try {
      // Use the enhanced lookup that checks all formats
      const user = await this.getUserByNameId(nameId);

      if (!user) {
        throw new Error(`User with Name ID "${nameId}" not found`);
      }

      if (!user.isLinked) {
        throw new Error(`User "${user.nameId}" is already unlinked`);
      }

      const updatedUser = await prisma.user.update({
        where: { nameId: user.nameId },
        data: {
          isLinked: false,
          linkedAt: null,
          telegramId: null,
          username: null
        }
      });

      return {
        success: true,
        message: `✅ Account "${user.nameId}" unlinked successfully`,
        user: {
          nameId: updatedUser.nameId,
          fullName: updatedUser.fullName,
          isLinked: updatedUser.isLinked,
          username: updatedUser.username
        }
      };
    } catch (error) {
      throw new Error(`Failed to unlink account "${nameId}": ${error.message}`);
    }
  }

  /**
   * Identifies users who have no incentive record in the last 2 months
   * and removes them from the database (with a farewell notification if linked).
   *
   * @param {import('node-telegram-bot-api')} bot  - Bot instance (needed for farewell messages)
   * @param {boolean} dryRun                       - If true, report without deleting
   * @returns {{ deleted: number, notified: number, wouldDelete: object[] }}
   */
  async pruneInactiveUsers(bot, dryRun = false) {
    // 1. Find the 2 most recent distinct months that have incentive data
    const recentMonthRows = await prisma.incentive.findMany({
      distinct: ['month'],
      orderBy: { createdAt: 'desc' },
      take: 2,
      select: { month: true }
    });

    if (recentMonthRows.length < 2) {
      // Not enough history yet — don't prune anyone
      return { deleted: 0, archived: 0, notified: 0, wouldDelete: [], skippedReason: 'Not enough month history (need at least 2 months of data)' };
    }

    const recentMonths = recentMonthRows.map(r => r.month); // e.g. ["February-2026", "January-2026"]

    // 2. Find users who have NO incentive in ANY of the last 2 months and are not already archived
    const allUsers = await prisma.user.findMany({
      where: { isArchived: false },
      include: {
        incentives: {
          where: { month: { in: recentMonths } },
          select: { month: true }
        }
      }
    });

    const inactiveUsers = allUsers.filter(u => u.incentives.length === 0);

    if (inactiveUsers.length === 0) {
      return { deleted: 0, archived: 0, notified: 0, wouldDelete: [] };
    }

    // 3. Dry-run: just return who would be archived
    if (dryRun) {
      return {
        deleted: 0,
        archived: 0,
        notified: 0,
        wouldDelete: inactiveUsers.map(u => ({
          nameId: u.nameId,
          fullName: u.fullName,
          isLinked: u.isLinked
        }))
      };
    }

    // 4. Live run: notify linked users, then delete incentives and archive inactive users
    let notified = 0;

    for (const user of inactiveUsers) {
      if (user.telegramId && bot) {
        try {
          await bot.sendMessage(user.telegramId,
            `👋 Hi ${user.firstName || user.fullName},\n\n` +
            `We noticed you were not included in the last two incentive periods on the E-ncentives Bot.\n\n` +
            `Your account has been automatically archived.\n\n` +
            `If you receive future incentives, your account will be reactivated automatically. If you believe this is a mistake, please contact your administrator.`
          );
          notified++;
        } catch (err) {
          // User may have blocked the bot — log and continue
          console.warn(`Could not notify ${user.nameId} before archiving: ${err.message}`);
        }
      }
    }

    const inactiveIds = inactiveUsers.map(u => u.id);
    
    // Delete their past incentives to save database space
    await prisma.incentive.deleteMany({
      where: { userId: { in: inactiveIds } }
    });

    // Mark as archived
    await prisma.user.updateMany({
      where: { id: { in: inactiveIds } },
      data: { isArchived: true }
    });

    console.log(`🗑️ Archived ${inactiveIds.length} inactive users and deleted their incentives (notified ${notified})`);

    return {
      deleted: inactiveIds.length,
      archived: inactiveIds.length,
      notified,
      wouldDelete: [],
      months: recentMonths
    };
  }

  async getLinkingStatusReport() {
    const users = await this.getAllUsers();
    // Exclude archived users from the linking report to keep it relevant
    const activeUsers = users.filter(u => !u.isArchived);

    // Escape characters that break Telegram Markdown entity parsing
    const esc = (str) => String(str || '').replace(/[_*`\[\]()]/g, '\\$&');

    let report = "🔗 *User Linking Status Report*\n\n";

    const linked   = activeUsers.filter(u => u.isLinked);
    const unlinked = activeUsers.filter(u => !u.isLinked);

    report += `✅ *Linked:* ${linked.length} users\n`;
    report += `❌ *Unlinked:* ${unlinked.length} users\n\n`;

    if (linked.length > 0) {
      report += "*Linked Users:*\n";
      linked.forEach(user => {
        const handle = user.username ? `@${esc(user.username)}` : esc(user.telegramId);
        report += `\u2022 ${esc(user.fullName)} \\(${handle}\\)\n`;
      });
    }

    if (unlinked.length > 0) {
      report += "\n*Unlinked Users:*\n";
      unlinked.forEach(user => {
        report += `\u2022 ${esc(user.fullName)} \\(ID: ${esc(user.nameId)}\\)\n`;
      });
    }

    return report;
  }
}

module.exports = new UserService();