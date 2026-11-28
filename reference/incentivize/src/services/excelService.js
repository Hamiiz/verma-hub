const XLSX = require('xlsx');
const fs = require('fs');
const incentiveService = require('./incentiveService');
const notificationService = require('./notificationService');
const userService = require('./userService');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const logger = require('../utils/logger');

class ExcelService {

  async parseAndPreviewIncentiveFile(filePath) {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 1);
    const previousMonthName = date.toLocaleString('default', { month: 'long' });
    const yearOfPreviousMonth = date.getFullYear();
    const month = `${previousMonthName}-${yearOfPreviousMonth}`;

    logger.info(`Parsing and previewing incentives for: ${month}`);

    try {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json(worksheet);

      const rows = [];
      const errors = [];
      const resolvedNamesCache = new Map();

      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        const fullName = row.FullName || row['Full Name'] || row.fullName || row.Name || row.name || row.NAME;
        const amount = parseFloat(row.Amount || row.amount || row.Total || row.total || row.TOTAL);

        if (!fullName || isNaN(amount)) {
          errors.push(`Row ${i + 2}: Invalid row data ${JSON.stringify(row)}`);
          continue;
        }

        const nameParts = fullName.trim().split(/\s+/);
        if (nameParts.length < 2) {
          errors.push(`Row ${i + 2}: Name must have at least 2 parts: "${fullName}"`);
          continue;
        }

        let matchPromise = resolvedNamesCache.get(fullName);
        if (!matchPromise) {
          matchPromise = userService.resolveUploadName(fullName);
          resolvedNamesCache.set(fullName, matchPromise);
        }

        rows.push({
          fullName: fullName.trim(),
          amount: amount,
          promise: matchPromise
        });
      }

      // Resolve all matching promises in parallel batches
      const previewRows = await Promise.all(
        rows.map(async (r) => {
          const matchResult = await r.promise;
          return {
            fullName: r.fullName,
            amount: r.amount,
            matchType: matchResult.matchType,
            user: matchResult.user || null,
            suggestions: matchResult.suggestions || []
          };
        })
      );

      // Clean up the temporary file
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (cleanupError) {
        logger.warn(`Could not delete temp file: ${cleanupError.message}`);
      }

      return {
        month,
        rows: previewRows,
        errors
      };

    } catch (error) {
      // Clean up file if error occurs
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (cleanupError) {
        logger.warn(`Could not delete file after error: ${cleanupError.message}`);
      }
      throw new Error(`Failed to parse Excel file: ${error.message}`);
    }
  }

  async importIncentives(month, rows, processedByTelegramId) {
    logger.info(`Starting final import of incentives for ${month}`);

    const results = {
      processed: 0,
      errors: [],
      month,
      affectedUsers: new Set(),
      newUsersCreated: 0
    };

    const batchSize = 10;

    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);

      await Promise.all(batch.map(async (row) => {
        const { fullName, amount, resolution, userId } = row;

        try {
          if (resolution === 'ignore') {
            return;
          }

          let userRecord = null;

          if (resolution === 'create') {
            userRecord = await userService.createOrGetUserFromFullName(fullName);
            
            // If they matched a variant but were archived, unarchive them
            if (userRecord.isArchived) {
              userRecord = await prisma.user.update({
                where: { id: userRecord.id },
                data: { isArchived: false }
              });
            }

            if (userRecord.wasCreated) {
              results.newUsersCreated++;
            }
          } else if (resolution === 'link') {
            if (!userId) {
              throw new Error(`Missing user ID for link resolution on: "${fullName}"`);
            }

            userRecord = await prisma.user.findUnique({
              where: { id: parseInt(userId) }
            });

            if (!userRecord) {
              throw new Error(`User with ID ${userId} not found`);
            }

            // Unarchive the user if they were archived
            if (userRecord.isArchived) {
              userRecord = await prisma.user.update({
                where: { id: userRecord.id },
                data: { isArchived: false }
              });
            }

            // Save alias for this user if it's different spelling
            try {
              const uploadedNameVariants = userService.generateNameIdVariants(fullName);
              const primaryUploadedNameId = uploadedNameVariants[0];

              // Check if primary nameId is already matched by user's own variants
              const existingVariants = userService.generateNameIdVariants(userRecord.fullName);

              if (primaryUploadedNameId && !existingVariants.includes(primaryUploadedNameId)) {
                await userService.addUserAlias(userRecord.id, primaryUploadedNameId);
                logger.info(`Saved alias "${primaryUploadedNameId}" for user "${userRecord.fullName}" (ID: ${userRecord.id})`);
              }
            } catch (aliasErr) {
              logger.warn(`Could not save alias for "${fullName}" linked to user ${userRecord.id}: ${aliasErr.message}`);
            }
          } else {
            throw new Error(`Invalid resolution type: "${resolution}"`);
          }

          // Create or update the incentive
          await incentiveService.createOrUpdateIncentive(userRecord.nameId, month, amount);
          results.processed++;
          results.affectedUsers.add(userRecord.nameId);

        } catch (error) {
          results.errors.push(`Error processing "${fullName}": ${error.message}`);
        }
      }));
    }

    let notificationResults = null;

    if (results.processed > 0) {
      notificationResults = await notificationService.sendIncentiveUpdateNotification(
        results.month,
        Array.from(results.affectedUsers),
        processedByTelegramId
      );
    }

    // Trim history of affected users to top 6
    for (const nameId of results.affectedUsers) {
      try {
        const user = await prisma.user.findUnique({
          where: { nameId },
          select: { id: true }
        });
        if (!user) continue;

        const allIncentives = await prisma.incentive.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          select: { id: true }
        });

        if (allIncentives.length > 6) {
          const toDelete = allIncentives.slice(6).map(i => i.id);
          await prisma.incentive.deleteMany({ where: { id: { in: toDelete } } });
          logger.info(`Trimmed ${toDelete.length} old incentive record(s) for ${nameId}`);
        }
      } catch (trimError) {
        logger.warn(`History trim failed for ${nameId}: ${trimError.message}`);
      }
    }

    return {
      processed: results.processed,
      errors: results.errors,
      month: results.month,
      affectedUsers: Array.from(results.affectedUsers),
      newUsersCreated: results.newUsersCreated,
      notificationResults
    };
  }
}

module.exports = new ExcelService();