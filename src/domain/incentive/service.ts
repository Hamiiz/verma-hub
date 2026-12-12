import { prisma } from '../../infra/prisma';
import { enqueue } from '../../infra/outbox';
import { logger } from '../../infra/logger';
import { envSuperAdminIds } from '../appAccess';
import { SCOPES } from '../scopes';
import { getActiveUsersWithScope } from '../users';
import { esc, money } from './format';
import {
  calculateSimilarity,
  closestNameIds,
  generateNameIdVariants,
  parseFullName,
  type NameCandidate,
} from './nameId';

export class NotLinkedError extends Error {
  constructor() {
    super('NOT_LINKED');
    this.name = 'NotLinkedError';
  }
}

export class UploadParseError extends Error {
  constructor() {
    super('The uploaded file could not be read. Use a valid .xlsx or .xls workbook and try again.');
    this.name = 'UploadParseError';
  }
}

export type PreviewResolution = 'create' | 'link' | 'ignore';

export interface PreviewRow {
  fullName: string;
  amount: number;
  resolution: PreviewResolution;
  matchType: 'AUTO_MATCH' | 'FUZZY_MATCH' | 'NEW_USER';
  employeeId?: number;
  nameId?: string;
  suggestions?: Array<{ employeeId: number; nameId: string; fullName: string; isArchived: boolean; similarity: number }>;
  reason?: string;
}

const FULL_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/** Accept both the legacy "November-2026" form and "2026-11". */
export function normalizeMonthKey(value: string): string | null {
  const input = value.trim();
  const named = /^([A-Za-z]+)-(\d{4})$/.exec(input);
  if (named) {
    const month = FULL_MONTHS.find((name) => name.toLowerCase().startsWith(named[1].toLowerCase()));
    if (!month) return null;
    return `${month}-${named[2]}`;
  }
  const numeric = /^(\d{4})-(\d{1,2})$/.exec(input);
  if (numeric) {
    const index = Number(numeric[2]) - 1;
    return index >= 0 && index < FULL_MONTHS.length ? `${FULL_MONTHS[index]}-${numeric[1]}` : null;
  }
  return null;
}

/** Chronological sort key; unknown months sort last so real data stays visible. */
export function monthSortKey(value: string): string {
  const canonical = normalizeMonthKey(value);
  if (!canonical) return '9999-99';
  const [name, year] = canonical.split('-');
  const monthIndex = FULL_MONTHS.indexOf(name as (typeof FULL_MONTHS)[number]) + 1;
  return `${year}-${String(monthIndex).padStart(2, '0')}`;
}

export interface ImportRow {
  fullName: string;
  amount: number;
  resolution: 'create' | 'link' | 'ignore';
  employeeId?: number;
  /** Every uploaded spelling collapsed into this row (duplicate groups). */
  aliases?: string[];
}

function previousMonthKey(now = new Date()): string {
  const date = new Date(now);
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return `${date.toLocaleString('default', { month: 'long' })}-${date.getFullYear()}`;
}

async function findEmployeeByNameId(nameId: string) {
  const upper = nameId.toUpperCase();
  const exact = await prisma.employee.findUnique({ where: { nameId: upper } });
  if (exact) return exact;

  const all = await prisma.employee.findMany({ select: { id: true, fullName: true, nameId: true } });
  for (const employee of all) {
    if (generateNameIdVariants(employee.fullName).includes(upper)) {
      return prisma.employee.findUnique({ where: { id: employee.id } });
    }
  }
  return null;
}

async function findClosestCandidates(input: string, limit = 3): Promise<NameCandidate[]> {
  const all = await prisma.employee.findMany({ select: { nameId: true, fullName: true } });
  const candidates: NameCandidate[] = [];
  for (const employee of all) {
    candidates.push({ nameId: employee.nameId, fullName: employee.fullName });
    for (const variant of generateNameIdVariants(employee.fullName)) {
      if (variant !== employee.nameId) {
        candidates.push({ nameId: variant, fullName: employee.fullName });
      }
    }
  }
  return closestNameIds(input.toUpperCase(), candidates, limit);
}

export class IncentiveService {
  async getEmployeeById(id: number) {
    return prisma.employee.findUnique({ where: { id } });
  }

  // ── User-facing reads ─────────────────────────────────────────────────────

  async getCurrentIncentive(telegramId: string) {
    const link = await prisma.incentiveLink.findUnique({
      where: { telegramId: BigInt(telegramId) },
      include: { employee: true },
    });
    if (!link || !link.isLinked) throw new NotLinkedError();

    return prisma.incentive.findFirst({
      where: { employeeId: link.employeeId },
      orderBy: { createdAt: 'desc' },
      select: { month: true, amount: true, currency: true },
    });
  }

  async getIncentiveHistory(telegramId: string, months = 6) {
    const link = await prisma.incentiveLink.findUnique({
      where: { telegramId: BigInt(telegramId) },
    });
    if (!link || !link.isLinked) throw new NotLinkedError();

    return prisma.incentive.findMany({
      where: { employeeId: link.employeeId },
      orderBy: { createdAt: 'desc' },
      take: months,
    });
  }

  async getProfile(telegramId: string) {
    const link = await prisma.incentiveLink.findUnique({
      where: { telegramId: BigInt(telegramId) },
      include: { employee: true, user: true },
    });
    if (!link || !link.isLinked) throw new NotLinkedError();
    return link;
  }

  // ── Linking (strict 1:1) ──────────────────────────────────────────────────

  async linkUserByNameId(
    nameId: string,
    telegramId: string,
    firstName: string,
    lastName: string,
    username: string | null,
  ) {
    const employee = await findEmployeeByNameId(nameId);
    if (!employee) {
      const error = new Error('Name ID not found.');
      (error as Error & { suggestions?: NameCandidate[] }).suggestions = await findClosestCandidates(nameId);
      throw error;
    }

    const id = BigInt(telegramId);
    return prisma.$transaction(async (tx) => {
      const employeeLink = await tx.incentiveLink.findUnique({ where: { employeeId: employee.id } });
      if (employeeLink && employeeLink.telegramId !== id) {
        throw new Error('This Name ID is already linked to another Telegram account.');
      }
      const existingLink = await tx.incentiveLink.findUnique({ where: { telegramId: id } });
      await tx.user.upsert({
        where: { telegramId: id },
        update: { username, ...(firstName ? { firstName } : {}), lastName: lastName || null },
        create: { telegramId: id, username, firstName: firstName || 'Unknown', lastName: lastName || null },
      });

      // Update the existing row in place so changing records is atomic: the old
      // Name ID is released only when the new record is successfully claimed.
      if (existingLink) {
        return tx.incentiveLink.update({
          where: { telegramId: id },
          data: { employeeId: employee.id, isLinked: true, linkedAt: new Date(), telegramUsername: username },
        });
      }
      return tx.incentiveLink.create({
        data: { telegramId: id, employeeId: employee.id, isLinked: true, linkedAt: new Date(), telegramUsername: username },
      });
    });
  }

  async unlinkAccount(nameId: string) {
    const employee = await findEmployeeByNameId(nameId);
    if (!employee) throw new Error(`User with Name ID "${nameId}" not found`);

    const link = await prisma.incentiveLink.findUnique({ where: { employeeId: employee.id } });
    if (!link || !link.isLinked) throw new Error(`User "${employee.nameId}" is already unlinked`);

    await prisma.incentiveLink.delete({ where: { telegramId: link.telegramId } });
    return {
      success: true,
      message: `Account "${employee.nameId}" unlinked successfully`,
      user: { nameId: employee.nameId, fullName: employee.fullName, isLinked: false, username: null },
    };
  }

  async getAllEmployees() {
    return prisma.employee.findMany({
      orderBy: { nameId: 'asc' },
      include: { link: true },
    });
  }

  // ── Upload / import ───────────────────────────────────────────────────────

  async parseAndPreviewIncentiveFile(filePath: string) {
    const month = previousMonthKey();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const XLSX = require('xlsx') as typeof import('xlsx');
    const fs = require('node:fs') as typeof import('node:fs');

    try {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);

      const rows: Array<{ fullName: string; amount: number; match: Promise<PreviewRow> }> = [];
      const errors: string[] = [];

      for (let i = 0; i < data.length; i++) {
        const row = data[i];
        const pick = (...keys: string[]) => {
          for (const key of keys) if (row[key] !== undefined && row[key] !== '') return row[key];
          return undefined;
        };
        const fullName = String(pick('FullName', 'Full Name', 'fullName', 'Name', 'name', 'NAME') ?? '');
        const amount = parseFloat(String(pick('Amount', 'amount', 'Total', 'total', 'TOTAL') ?? ''));

        if (!fullName || Number.isNaN(amount)) {
          errors.push(`Row ${i + 2}: Invalid row data ${JSON.stringify(row)}`);
          continue;
        }
        const nameParts = fullName.trim().split(/\s+/);
        if (nameParts.length < 2) {
          errors.push(`Row ${i + 2}: Name must have at least 2 parts: "${fullName}"`);
          continue;
        }
        rows.push({ fullName: fullName.trim(), amount, match: this.resolveUploadName(fullName.trim()) });
      }

      const previewRows = await Promise.all(
        rows.map(async (r) => ({ ...(await r.match), amount: r.amount })),
      );
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (cleanupError) {
        logger.warn({ err: cleanupError }, 'Could not delete temporary upload');
      }

      return { month, rows: previewRows, errors };
    } catch (error) {
      try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
      throw new UploadParseError();
    }
  }

  async resolveUploadName(uploadedName: string): Promise<PreviewRow> {
    let nameData;
    try {
      nameData = parseFullName(uploadedName);
    } catch (err) {
      return {
        fullName: uploadedName,
        amount: 0,
        resolution: 'create',
        matchType: 'NEW_USER',
        reason: (err as Error).message,
      };
    }

    const matched = await prisma.employee.findFirst({
      where: {
        OR: [
          { nameId: { in: nameData.possibleNameIds } },
          { fullName: { equals: nameData.fullName, mode: 'insensitive' } },
        ],
      },
    });

    let employee = matched;
    if (!employee) {
      const alias = await prisma.employeeAlias.findFirst({
        where: { alias: { in: nameData.possibleNameIds } },
        include: { employee: true },
      });
      employee = alias?.employee ?? null;
    }

    if (employee) {
      return {
        fullName: uploadedName,
        amount: 0,
        resolution: 'link',
        matchType: 'AUTO_MATCH',
        employeeId: employee.id,
        nameId: employee.nameId,
      };
    }

    const all = await prisma.employee.findMany({
      select: { id: true, nameId: true, fullName: true, isArchived: true },
    });
    const suggestions = all
      .map((user) => {
        // Frozen legacy rule: compare the RAW score against 0.80, then round
        // only for display. Rounding first would admit 0.795 (→ 80%).
        const score = calculateSimilarity(nameData.fullName, user.fullName);
        return {
          employeeId: user.id,
          nameId: user.nameId,
          fullName: user.fullName,
          isArchived: user.isArchived,
          similarity: Math.round(score * 100),
          _raw: score,
        };
      })
      .filter((s) => s._raw >= 0.80)
      .sort((a, b) => b._raw - a._raw)
      .slice(0, 3)
      .map(({ _raw, ...suggestion }) => suggestion);

    if (suggestions.length > 0) {
      return { fullName: uploadedName, amount: 0, resolution: 'ignore', matchType: 'FUZZY_MATCH', suggestions };
    }
    return { fullName: uploadedName, amount: 0, resolution: 'create', matchType: 'NEW_USER' };
  }

  async createOrGetEmployeeFromFullName(fullName: string) {
    const nameData = parseFullName(fullName);
    try {
      for (const variant of nameData.possibleNameIds) {
        const found = await prisma.employee.findUnique({ where: { nameId: variant } });
        if (found) return { employee: found, wasCreated: false };
      }
      const created = await prisma.employee.create({
        data: {
          nameId: nameData.nameId,
          fullName: nameData.fullName,
          firstName: nameData.firstName,
          fatherName: nameData.fatherName || '',
          grandfatherName: nameData.grandfatherName || '',
          isArchived: false,
        },
      });
      return { employee: created, wasCreated: true };
    } catch (error) {
      throw new Error(`Failed to create/get user ${nameData.nameId}: ${(error as Error).message}`);
    }
  }

  async createOrUpdateIncentive(nameId: string, month: string, amount: number) {
    const employee = await prisma.employee.findUnique({ where: { nameId: nameId.toUpperCase() } });
    if (!employee) throw new Error(`User with Name ID ${nameId} not found`);

    return prisma.incentive.upsert({
      where: { employeeId_month: { employeeId: employee.id, month } },
      update: { amount },
      create: { employeeId: employee.id, month, amount },
    });
  }

  async addEmployeeAlias(employeeId: number, alias: string) {
    const aliasUpper = alias.toUpperCase();
    const existing = await prisma.employeeAlias.findUnique({ where: { alias: aliasUpper } });
    if (existing) {
      if (existing.employeeId === employeeId) return existing;
      throw new Error(`Alias ${aliasUpper} is already mapped to another user.`);
    }
    return prisma.employeeAlias.create({ data: { employeeId, alias: aliasUpper } });
  }

  async importIncentives(
    month: string,
    rows: ImportRow[],
    processedBy: string,
    options: { notificationMonths?: string[] } = {},
  ) {
    const results = {
      processed: 0,
      errors: [] as string[],
      month,
      affected: new Set<number>(),
      affectedNameIds: new Set<string>(),
      newUsersCreated: 0,
    };

    const batchSize = 10;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      await Promise.all(
        batch.map(async (row) => {
          try {
            if (row.resolution === 'ignore') return;

            let employee;
            if (row.resolution === 'create') {
              const result = await this.createOrGetEmployeeFromFullName(row.fullName);
              employee = result.employee;
              if (employee.isArchived) {
                employee = await prisma.employee.update({
                  where: { id: employee.id },
                  data: { isArchived: false },
                });
              }
              if (result.wasCreated) results.newUsersCreated++;
            } else if (row.resolution === 'link') {
              if (!row.employeeId) throw new Error(`Missing user ID for link resolution on: "${row.fullName}"`);
              const found = await prisma.employee.findUnique({ where: { id: row.employeeId } });
              if (!found) throw new Error(`User with ID ${row.employeeId} not found`);
              employee = found.isArchived
                ? await prisma.employee.update({ where: { id: found.id }, data: { isArchived: false } })
                : found;

              // Save the primary Name ID of every uploaded spelling that is
              // not already derivable from the stored full name.
              const spellings = new Set([row.fullName, ...(row.aliases ?? [])]);
              const existingVariants = generateNameIdVariants(employee.fullName);
              for (const spelling of spellings) {
                const primary = generateNameIdVariants(spelling)[0];
                if (!primary || existingVariants.includes(primary)) continue;
                try {
                  await this.addEmployeeAlias(employee.id, primary);
                } catch (aliasError) {
                  logger.warn({ err: aliasError }, 'Could not save alias');
                }
              }
            } else {
              throw new Error(`Invalid resolution type: "${row.resolution}"`);
            }

            await this.createOrUpdateIncentive(employee.nameId, month, row.amount);
            results.processed++;
            results.affected.add(employee.id);
            results.affectedNameIds.add(employee.nameId);
          } catch (error) {
            results.errors.push(`Error processing "${row.fullName}": ${(error as Error).message}`);
          }
        }),
      );
    }

    let notificationResults: Awaited<ReturnType<IncentiveService['sendIncentiveUpdateNotification']>> | null = null;
    if (results.processed > 0) {
      const notificationMonths = options.notificationMonths?.length
        ? [...new Set(options.notificationMonths)]
        : [month];
      notificationResults = await this.sendIncentiveUpdateNotification(
        notificationMonths,
        Array.from(results.affected),
        processedBy,
      );
    }

    for (const employeeId of results.affected) {
      try {
        const all = await prisma.incentive.findMany({
          where: { employeeId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (all.length > 6) {
          await prisma.incentive.deleteMany({ where: { id: { in: all.slice(6).map((i) => i.id) } } });
        }
      } catch (trimError) {
        logger.warn({ err: trimError }, 'History trim failed');
      }
    }

    await this.sendImportSummary({
      month,
      processed: results.processed,
      errors: results.errors,
      newUsersCreated: results.newUsersCreated,
      notificationResults,
    }).catch((error) => logger.warn({ err: error }, 'Incentive import summary failed'));

    return {
      processed: results.processed,
      errors: results.errors,
      month,
      affectedEmployees: Array.from(results.affected),
      affectedUsers: Array.from(results.affectedNameIds),
      newUsersCreated: results.newUsersCreated,
      notificationResults,
    };
  }

  /** DM every active incentive admin a short summary of an import run. */
  async sendImportSummary(input: {
    month: string;
    processed: number;
    errors: string[];
    newUsersCreated: number;
    notificationResults: { notified: number; failed: number } | null;
  }) {
    const recipients = new Set<string>(
      await getActiveUsersWithScope(SCOPES.INCENTIVE_ADMIN).catch(() => []),
    );
    for (const adminId of envSuperAdminIds()) recipients.add(adminId);
    if (recipients.size === 0) return;

    const message = [
      `📊 Incentive import — ${input.month}`,
      `Processed: ${input.processed}`,
      `New users: ${input.newUsersCreated}`,
      `Errors: ${input.errors.length}`,
      input.notificationResults
        ? `Notifications: ${input.notificationResults.notified} sent, ${input.notificationResults.failed} failed`
        : 'Notifications: none sent',
    ].join('\n');

    for (const telegramId of recipients) {
      try {
        await enqueue('incentive', 'ADMIN_SUMMARY', { telegramId, message });
      } catch (error) {
        logger.error({ err: error, telegramId }, 'Failed to queue incentive import summary');
      }
    }
  }

  // ── Notifications ─────────────────────────────────────────────────────────

  async sendBroadcast(message: string, senderId: string) {
    const linked = await prisma.incentiveLink.findMany({
      where: { isLinked: true },
      select: { telegramId: true, employee: { select: { nameId: true } } },
    });

    let successCount = 0;
    let failCount = 0;
    for (const link of linked) {
      try {
        await enqueue('incentive', 'BROADCAST', {
          telegramId: link.telegramId.toString(),
          message: `*Announcement*\n\n${message}`,
          parseMode: 'Markdown',
        });
        successCount++;
      } catch (error) {
        logger.error({ err: error, nameId: link.employee.nameId }, 'Failed to queue broadcast');
        failCount++;
      }
    }

    await prisma.notification.create({
      data: { type: 'BROADCAST', message, processedBy: senderId, successCount, failCount },
    });
    return { success: successCount, failed: failCount };
  }

  async sendIncentiveUpdateNotification(
    monthOrMonths: string | string[],
    affectedEmployeeIds: number[],
    processedBy: string,
  ) {
    const linked = await prisma.incentiveLink.findMany({
      where: { employeeId: { in: affectedEmployeeIds }, isLinked: true },
      select: { telegramId: true, employee: { select: { nameId: true } } },
    });

    const months = Array.isArray(monthOrMonths) ? monthOrMonths : [monthOrMonths];
    const month = months.join(', ');
    let notified = 0;
    const failedNameIds: string[] = [];
    const message =
      months.length > 1
        ? `🎉 Good news! Your incentives for ${month} have been updated and are now available for viewing. Use /current to check your latest incentive!`
        : `🎉 Good news! Your incentive for ${month} has been updated and is now available for viewing. Use /current to check your latest incentive!`;

    for (const link of linked) {
      try {
        await enqueue('incentive', 'INCENTIVE_UPDATE', {
          telegramId: link.telegramId.toString(),
          message,
        });
        notified++;
      } catch (error) {
        logger.error({ err: error }, 'Failed to queue incentive notification');
        failedNameIds.push(link.employee.nameId);
      }
    }

    if (notified > 0 || failedNameIds.length > 0) {
      await prisma.notification.create({
        data: {
          type: 'INCENTIVE',
          month,
          processedBy,
          successCount: notified,
          failCount: failedNameIds.length,
        },
      });
    }

    return {
      totalUsers: linked.length,
      notified,
      failed: failedNameIds.length,
      failedNameIds,
    };
  }

  async sendMergeNotification(
    targetEmployeeId: number,
    sourceFullName: string,
    transferredMonths: string[] = [],
    processedBy = 'SYSTEM',
  ) {
    const link = await prisma.incentiveLink.findUnique({ where: { employeeId: targetEmployeeId } });
    if (!link || !link.isLinked) return;

    if (transferredMonths.length > 0) {
      await this.sendIncentiveUpdateNotification(
        transferredMonths,
        [targetEmployeeId],
        processedBy,
      );
      return;
    }

    await enqueue('incentive', 'MERGE_NOTICE', {
      telegramId: link.telegramId.toString(),
      message:
        `🔀 *Account Merge Notice*\n\n` +
        `Your account has been updated by an administrator.\n\n` +
        `The record for *${sourceFullName}* has been merged into your account. ` +
        `Any incentive records from that account have been transferred to yours.\n\n` +
        `Use /history to view your updated incentive history.`,
      parseMode: 'Markdown',
    });
  }

  async getNotificationHistory(limit = 10) {
    return prisma.notification.findMany({ orderBy: { sentAt: 'desc' }, take: limit });
  }

  // ── Duplicates / merge ────────────────────────────────────────────────────

  async findPotentialDuplicates() {
    const all = await prisma.employee.findMany({
      where: { isArchived: false },
      select: { id: true, nameId: true, fullName: true, isArchived: true, link: true },
    });

    const duplicates: Array<{
      employee1: (typeof all)[number] & { isLinked: boolean };
      employee2: (typeof all)[number] & { isLinked: boolean };
      similarity: number;
    }> = [];
    const processed = new Set<string>();

    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i];
        const b = all[j];
        const pairKey = `${a.id}-${b.id}`;
        if (processed.has(pairKey)) continue;
        const score = calculateSimilarity(a.fullName, b.fullName);
        if (score >= 0.8) {
          duplicates.push({
            employee1: { ...a, isLinked: Boolean(a.link?.isLinked) },
            employee2: { ...b, isLinked: Boolean(b.link?.isLinked) },
            similarity: Math.round(score * 100),
          });
          processed.add(pairKey);
        }
      }
    }
    return duplicates.sort((a, b) => b.similarity - a.similarity);
  }

  async mergeUsers(targetEmployeeId: number, sourceEmployeeId: number) {
    if (targetEmployeeId === sourceEmployeeId) throw new Error('Cannot merge a user into themselves.');

    const target = await prisma.employee.findUnique({ where: { id: targetEmployeeId } });
    const source = await prisma.employee.findUnique({
      where: { id: sourceEmployeeId },
      include: { incentives: true, link: true },
    });
    if (!target || !source) throw new Error('One or both users not found.');

    const transferredMonths: string[] = [];
    for (const incentive of source.incentives) {
      const existing = await prisma.incentive.findUnique({
        where: { employeeId_month: { employeeId: target.id, month: incentive.month } },
      });
      if (existing) await prisma.incentive.delete({ where: { id: incentive.id } });
      else {
        await prisma.incentive.update({ where: { id: incentive.id }, data: { employeeId: target.id } });
        transferredMonths.push(incentive.month);
      }
    }

    await this.addEmployeeAlias(target.id, source.nameId);

    const sourceAliases = await prisma.employeeAlias.findMany({ where: { employeeId: source.id } });
    for (const alias of sourceAliases) {
      try {
        await prisma.employeeAlias.update({
          where: { id: alias.id },
          data: { employeeId: target.id },
        });
      } catch {
        await prisma.employeeAlias.delete({ where: { id: alias.id } });
      }
    }

    const targetLink = await prisma.incentiveLink.findUnique({ where: { employeeId: target.id } });
    if (targetLink && source.link) {
      throw new Error('Both accounts are linked; unlink one before merging.');
    }
    if (!targetLink && source.link) {
      await prisma.incentiveLink.delete({ where: { telegramId: source.link.telegramId } });
      await prisma.incentiveLink.create({
        data: {
          telegramId: source.link.telegramId,
          employeeId: target.id,
          isLinked: true,
          linkedAt: source.link.linkedAt,
          telegramUsername: source.link.telegramUsername,
        },
      });
      await prisma.employee.update({ where: { id: target.id }, data: { isArchived: false } });
    }

    await prisma.employee.delete({ where: { id: source.id } });
    return {
      success: true,
      message: `Merged ${source.fullName} into ${target.fullName}.`,
      transferredMonths,
    };
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────

  async pruneInactiveUsers(dryRun = false) {
    const recentMonthRows = await prisma.incentive.findMany({
      distinct: ['month'],
      orderBy: { createdAt: 'desc' },
      take: 2,
      select: { month: true },
    });

    if (recentMonthRows.length < 2) {
      return {
        deleted: 0,
        archived: 0,
        notified: 0,
        wouldDelete: [] as Array<{ nameId: string; fullName: string; isLinked: boolean }>,
        skippedReason: 'Not enough month history (need at least 2 months of data)',
      };
    }

    const recentMonths = recentMonthRows.map((r) => r.month);
    const all = await prisma.employee.findMany({
      where: { isArchived: false },
      include: { incentives: { where: { month: { in: recentMonths } }, select: { month: true } }, link: true },
    });
    const inactive = all.filter((u) => u.incentives.length === 0);

    if (inactive.length === 0) return { deleted: 0, archived: 0, notified: 0, wouldDelete: [] };

    if (dryRun) {
      return {
        deleted: 0,
        archived: 0,
        notified: 0,
        wouldDelete: inactive.map((u) => ({
          nameId: u.nameId,
          fullName: u.fullName,
          isLinked: !!u.link?.isLinked,
        })),
        months: recentMonths,
      };
    }

    let notified = 0;
    for (const user of inactive) {
      if (user.link?.isLinked) {
        await enqueue('incentive', 'FAREWELL', {
          telegramId: user.link.telegramId.toString(),
          message:
            `👋 Hi ${user.firstName || user.fullName},\n\n` +
            `We noticed you were not included in the last two incentive periods on the E-ncentives Bot.\n\n` +
            `Your account has been automatically archived.\n\n` +
            `If you receive future incentives, your account will be reactivated automatically. If you believe this is a mistake, please contact your administrator.`,
        });
        notified++;
      }
    }

    const ids = inactive.map((u) => u.id);
    await prisma.incentive.deleteMany({ where: { employeeId: { in: ids } } });
    await prisma.employee.updateMany({ where: { id: { in: ids } }, data: { isArchived: true } });

    return { deleted: ids.length, archived: ids.length, notified, wouldDelete: [], months: recentMonths };
  }

  // ── Reports ───────────────────────────────────────────────────────────────

  async getMonthlyReport(): Promise<string> {
    const incentives = await prisma.incentive.groupBy({
      by: ['month'],
      _sum: { amount: true },
      _count: { id: true },
    });
    incentives.sort((a, b) => monthSortKey(b.month).localeCompare(monthSortKey(a.month)));
    if (incentives.length === 0) {
      return '📊 *Monthly Incentive Report*\n\n_No incentive data available yet._';
    }

    let report = '📊 *Monthly Incentive Report*\n\n';
    let grandTotal = 0;
    let totalEmployees = 0;
    for (const item of incentives) {
      const sum = item._sum.amount || 0;
      const count = item._count.id;
      const average = count > 0 ? (sum / count).toFixed(2) : '0';
      grandTotal += sum;
      totalEmployees += count;
      report += `📅 *${item.month}*\n`;
      report += `  • *Total:* ETB ${money(sum)}\n`;
      report += `  • *Employees:* ${count}\n`;
      report += `  • *Average:* ETB ${money(Number(average))}\n\n`;
    }
    report += `📈 *Overall Summary*\n`;
    report += `  • *Total Payouts:* ETB ${money(grandTotal)}\n`;
    report += `  • *Total Records:* ${totalEmployees}\n`;
    return report;
  }

  async getTotalIncentivesReport(): Promise<string> {
    const result = await prisma.incentive.aggregate({ _sum: { amount: true }, _count: { id: true } });
    const totalAmount = result._sum.amount || 0;
    const totalCount = result._count.id || 0;
    const average = totalCount > 0 ? (totalAmount / totalCount).toFixed(2) : '0';
    let report = `💰 *Total Incentives Report*\n\n`;
    report += `💵 *Total Amount:* ETB ${money(totalAmount)}\n`;
    report += `👥 *Total Records:* ${totalCount}\n`;
    if (totalCount > 0) report += `📊 *Avg Per Record:* ETB ${money(Number(average))}\n`;
    return report;
  }

  async getLatestAvailableMonth(): Promise<string> {
    const rows = await prisma.incentive.findMany({
      distinct: ['month'],
      select: { month: true },
    });
    rows.sort((a, b) => monthSortKey(b.month).localeCompare(monthSortKey(a.month)));
    return rows[0]?.month ?? '';
  }

  async getTopEarnersReport(limit = 15) {
    const grouped = await prisma.incentive.groupBy({
      by: ['employeeId'],
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: 'desc' } },
      take: limit,
    });
    if (grouped.length === 0) return { rows: [], message: 'No incentive data available.' };

    const users = await prisma.employee.findMany({
      where: { id: { in: grouped.map((g) => g.employeeId) } },
      select: { id: true, fullName: true, nameId: true, link: true },
    });
    const map = new Map(users.map((u) => [u.id, u]));
    return {
      rows: grouped.map((g, idx) => ({
        rank: idx + 1,
        employeeId: g.employeeId,
        fullName: map.get(g.employeeId)?.fullName || `User #${g.employeeId}`,
        nameId: map.get(g.employeeId)?.nameId || '—',
        isLinked: !!map.get(g.employeeId)?.link?.isLinked,
        total: g._sum.amount || 0,
        months: g._count.id,
      })),
    };
  }

  async getInactiveUsersReport() {
    const latestMonth = await this.getLatestAvailableMonth();
    if (!latestMonth) return { latestMonth: null, rows: [] };

    const all = await prisma.employee.findMany({
      where: { isArchived: false },
      select: {
        id: true,
        fullName: true,
        nameId: true,
        link: true,
        incentives: { where: { month: latestMonth }, select: { id: true } },
      },
    });
    return {
      latestMonth,
      rows: all
        .filter((u) => u.incentives.length === 0)
        .map((u) => ({
          employeeId: u.id,
          fullName: u.fullName,
          nameId: u.nameId,
          isLinked: !!u.link?.isLinked,
        })),
    };
  }

  async getRecentUpdatesReport(limit = 10): Promise<string> {
    const recent = await prisma.incentive.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { employee: { select: { fullName: true, nameId: true } } },
    });
    let report = `⏱️ *Recent Incentive Updates* (last ${recent.length})\n\n`;
    if (recent.length === 0) return report + '_No records found._';

    recent.forEach((inc, i) => {
      const name = esc(inc.employee?.fullName || `User #${inc.employeeId}`);
      const date = new Date(inc.createdAt).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      report += `${i + 1}. ${name}\n`;
      report += `   📅 ${inc.month} — ETB ${money(inc.amount)}\n`;
      report += `   Added: ${date}\n\n`;
    });
    return report;
  }

  async getLinkingStatusReport(): Promise<string> {
    const all = await this.getAllEmployees();
    const active = all.filter((u) => !u.isArchived);
    const linked = active.filter((u) => u.link?.isLinked);
    const unlinked = active.filter((u) => !u.link?.isLinked);

    let report = '🔗 *User Linking Status Report*\n\n';
    report += `✅ *Linked:* ${linked.length} users\n`;
    report += `❌ *Unlinked:* ${unlinked.length} users\n\n`;
    if (linked.length > 0) {
      report += '*Linked Users:*\n';
      linked.forEach((u) => {
        const handle = u.link?.telegramUsername
          ? `@${esc(u.link.telegramUsername)}`
          : esc(u.link?.telegramId.toString());
        report += `\u2022 ${esc(u.fullName)} \\(${handle}\\)\n`;
      });
    }
    if (unlinked.length > 0) {
      report += '\n*Unlinked Users:*\n';
      unlinked.forEach((u) => {
        report += `\u2022 ${esc(u.fullName)} \\(ID: ${esc(u.nameId)}\\)\n`;
      });
    }
    return report;
  }
}

export const incentiveService = new IncentiveService();
