import { existsSync, unlinkSync } from 'node:fs';
import { Prisma } from '@prisma/client';
import { logger } from '../../infra/logger';
import { prisma } from '../../infra/prisma';
import { parseFullName } from './nameId';
import {
  findDatabaseDuplicates,
  getAgentMatchIndex,
  normalizeName,
  resolveUploadNameByIndex,
  toMatchUser,
  type DatabaseDuplicatePair,
  type MatchSuggestion,
  type MatchUser,
  type UploadMatchType,
} from './matching';
import { parseReconciliationFile, type SheetSelection } from './excel';
import { incentiveService, type ImportRow } from './service';

export type RowResolution = 'create' | 'link' | 'ignore';
export type DuplicateAction = 'sum' | 'first' | 'last' | 'skip';

export interface PreviewRow {
  rowNumber: number;
  fullName: string;
  amount: number;
  matchType: UploadMatchType;
  user: MatchUser | null;
  suggestions: MatchSuggestion[];
  resolution: RowResolution;
  employeeId?: number;
  nameId?: string;
  reason?: string;
  warnings?: string[];
}

export interface DuplicateRow {
  rowNumber: number;
  fullName: string;
  amount: number;
  matchType: UploadMatchType;
}

export interface DuplicateRowGroup {
  id: string;
  key: string;
  names: string[];
  totalAmount: number;
  count: number;
  rows: DuplicateRow[];
  action?: DuplicateAction;
}

export interface PreviewSummary {
  totalRows: number;
  autoMatched: number;
  needsReview: number;
  newUsers: number;
  ignoredStatistics: number;
  inFileDuplicateGroups: number;
  databaseDuplicateGroups: number;
}

export interface Preview {
  reconciliationId?: string;
  month: string;
  sheetName: string;
  availableSheets: string[];
  sheetSelection: SheetSelection;
  rows: PreviewRow[];
  errors: string[];
  ignoredStats: Array<{ rowNumber: number; name: string }>;
  duplicates: {
    inFile: DuplicateRowGroup[];
    inDatabase: DatabaseDuplicatePair[];
  };
  summary: PreviewSummary;
  warnings: string[];
  mergedTransferredMonths?: string[];
  decidedRows: number[];
}

export interface RowDecision {
  rowNumber: number;
  resolution: RowResolution;
  employeeId?: number;
}

export interface DuplicateDecision {
  id: string;
  action: DuplicateAction;
}

export interface Decisions {
  rows?: RowDecision[];
  duplicateGroups?: DuplicateDecision[];
}

interface StoredRow extends Omit<PreviewRow, 'resolution'> {
  resolution?: RowResolution;
}

interface StoredSummary {
  summary: PreviewSummary;
  duplicates: {
    inFile: DuplicateRowGroup[];
    inDatabase: DatabaseDuplicatePair[];
  };
  ignoredStats: Array<{ rowNumber: number; name: string }>;
  sheetSelection: SheetSelection;
  availableSheets: string[];
  warnings: string[];
  mergedTransferredMonths?: string[];
}

export class ReconciliationError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly needsDuplicateDecision = false,
    public readonly data?: Preview,
  ) {
    super(message);
    this.name = 'ReconciliationError';
  }
}

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

function duplicateKeyForRow(row: PreviewRow, decision?: RowDecision): string | null {
  const resolution = decision?.resolution ?? row.resolution;
  if (resolution === 'ignore') return null;
  if (resolution === 'link') {
    const employeeId = decision?.employeeId ?? row.employeeId ?? row.user?.id;
    return employeeId ? `link:${employeeId}` : null;
  }
  try {
    return `create:${parseFullName(row.fullName).nameId}`;
  } catch {
    return `create:${normalizeName(row.fullName)}`;
  }
}

function effectiveRows(rows: StoredRow[], decisions: Decisions): PreviewRow[] {
  const byRow = new Map((decisions.rows ?? []).map((decision) => [decision.rowNumber, decision]));
  return rows.map((row) => {
    const decision = byRow.get(row.rowNumber);
    return {
      ...row,
      resolution: decision?.resolution ?? row.resolution ?? (row.user ? 'link' : 'create'),
      employeeId: decision?.employeeId ?? row.employeeId ?? row.user?.id,
    };
  });
}

/** Group resolved rows that target the same employee or would create the same Name ID. */
export function buildInFileDuplicates(
  rows: PreviewRow[],
  decisions: Decisions = {},
): DuplicateRowGroup[] {
  const byRow = new Map((decisions.rows ?? []).map((decision) => [decision.rowNumber, decision]));
  const actions = new Map(
    (decisions.duplicateGroups ?? []).map((decision) => [decision.id, decision.action]),
  );
  const groups = new Map<string, PreviewRow[]>();

  for (const row of rows) {
    const key = duplicateKeyForRow(row, byRow.get(row.rowNumber));
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const duplicates: DuplicateRowGroup[] = [];
  for (const [key, groupRows] of groups) {
    if (groupRows.length < 2) continue;
    duplicates.push({
      id: key,
      key,
      names: [...new Set(groupRows.map((row) => row.fullName))],
      totalAmount: groupRows.reduce((sum, row) => sum + row.amount, 0),
      count: groupRows.length,
      rows: groupRows.map((row) => ({
        rowNumber: row.rowNumber,
        fullName: row.fullName,
        amount: row.amount,
        matchType: row.matchType,
      })),
      action: actions.get(key),
    });
  }
  return duplicates;
}

function buildSummaryRows(
  rows: StoredRow[],
  ignoredCount: number,
  inFileGroups: number,
  databaseGroups: number,
): PreviewSummary {
  return {
    totalRows: rows.length,
    autoMatched: rows.filter((row) => row.matchType === 'AUTO_MATCH').length,
    needsReview: rows.filter(
      (row) => row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH',
    ).length,
    newUsers: rows.filter((row) => row.matchType === 'NEW_USER').length,
    ignoredStatistics: ignoredCount,
    inFileDuplicateGroups: inFileGroups,
    databaseDuplicateGroups: databaseGroups,
  };
}

async function resolveRows(filePath: string, requestedSheet?: string): Promise<{
  parsed: ReturnType<typeof parseReconciliationFile>;
  rows: StoredRow[];
  warnings: string[];
  index: Awaited<ReturnType<typeof getAgentMatchIndex>>;
}> {
  const parsed = parseReconciliationFile(filePath, { requestedSheet });
  const index = await getAgentMatchIndex();
  const warnings: string[] = [];
  if (parsed.sheetSelection.warning) warnings.push(parsed.sheetSelection.warning);

  const rows: StoredRow[] = parsed.rows.map((row) => {
    const resolved = resolveUploadNameByIndex(row.fullName, index);
    if (resolved.matchType === 'ARCHIVED_MATCH' && resolved.user) {
      warnings.push(
        `"${row.fullName}" matches archived employee ${resolved.user.fullName} (${resolved.user.nameId}).`,
      );
    }
    const rowWarnings = resolved.warnings ?? [];
    return {
      rowNumber: row.rowNumber,
      fullName: row.fullName,
      amount: row.amount,
      matchType: resolved.matchType,
      user: resolved.user ?? null,
      suggestions: resolved.suggestions,
      resolution: resolved.user ? 'link' : resolved.matchType === 'FUZZY_MATCH' ? 'ignore' : 'create',
      employeeId: resolved.user?.id,
      nameId: resolved.user?.nameId,
      reason: resolved.reason,
      ...(rowWarnings.length ? { warnings: rowWarnings } : {}),
    };
  });

  return { parsed, rows, warnings, index };
}

function deleteSourceFile(path: string | null | undefined): void {
  if (!path) return;
  try {
    if (existsSync(path)) unlinkSync(path);
  } catch (error) {
    logger.warn({ err: error, path }, 'Could not delete reconciliation source file');
  }
}

export class ReconciliationService {
  async cleanupExpired(): Promise<void> {
    try {
      const expired = await prisma.uploadReconciliation.findMany({
        where: { status: 'PENDING', expiresAt: { lte: new Date() } },
        select: { id: true, sourceFilePath: true },
      });
      if (expired.length === 0) return;
      await prisma.uploadReconciliation.updateMany({
        where: { id: { in: expired.map((draft) => draft.id) } },
        data: { status: 'CANCELLED' },
      });
      for (const draft of expired) deleteSourceFile(draft.sourceFilePath);
    } catch (error) {
      logger.warn({ err: error }, 'Could not sweep expired reconciliation drafts');
    }
  }

  private async buildPreviewFromRows(
    id: string,
    month: string,
    sheetName: string,
    rows: StoredRow[],
    errors: string[],
    summaryJson: StoredSummary,
    decisions: Decisions,
  ): Promise<Preview> {
    const resolvedRows = effectiveRows(rows, decisions);
    const inFile = buildInFileDuplicates(resolvedRows, decisions);
    const summary: StoredSummary = {
      ...summaryJson,
      summary: {
        ...summaryJson.summary,
        inFileDuplicateGroups: inFile.length,
      },
      duplicates: { ...summaryJson.duplicates, inFile },
    };
    return {
      reconciliationId: id,
      month,
      sheetName,
      availableSheets: summaryJson.availableSheets,
      sheetSelection: summaryJson.sheetSelection,
      rows: resolvedRows,
      errors,
      ignoredStats: summaryJson.ignoredStats,
      duplicates: {
        inFile,
        inDatabase: summaryJson.duplicates.inDatabase,
      },
      summary: summary.summary,
      warnings: summaryJson.warnings,
      mergedTransferredMonths: summaryJson.mergedTransferredMonths ?? [],
      decidedRows: (decisions.rows ?? []).map((decision) => decision.rowNumber),
    };
  }

  private toPreview(draft: {
    id: string;
    month: string;
    sheetName: string | null;
    rowsJson: Prisma.JsonValue;
    errorsJson: Prisma.JsonValue;
    summaryJson: Prisma.JsonValue;
    decisionsJson: Prisma.JsonValue | null;
  }): Promise<Preview> {
    const summaryJson = draft.summaryJson as unknown as StoredSummary;
    return this.buildPreviewFromRows(
      draft.id,
      draft.month,
      draft.sheetName ?? summaryJson.sheetSelection?.sheetName ?? '',
      draft.rowsJson as unknown as StoredRow[],
      draft.errorsJson as unknown as string[],
      summaryJson,
      (draft.decisionsJson as unknown as Decisions | null) ?? {},
    );
  }

  private async pending(id: string) {
    const draft = await prisma.uploadReconciliation.findUnique({ where: { id } });
    if (!draft) throw new ReconciliationError(404, 'Reconciliation draft not found.');
    if (draft.status !== 'PENDING') {
      throw new ReconciliationError(409, `This upload is already ${draft.status.toLowerCase()}.`);
    }
    if (draft.expiresAt.getTime() <= Date.now()) {
      await prisma.uploadReconciliation.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      deleteSourceFile(draft.sourceFilePath);
      throw new ReconciliationError(410, 'This reconciliation draft has expired.');
    }
    return draft;
  }

  /** Parse, resolve and detect duplicates without writing a draft (bot path). */
  async analyzeFile(filePath: string, options: { requestedSheet?: string } = {}): Promise<Preview> {
    const { parsed, rows, warnings, index } = await resolveRows(filePath, options.requestedSheet);
    const inDatabase = findDatabaseDuplicates(rows, index);
    const decisions: Decisions = {};
    const resolvedRows = effectiveRows(rows, decisions);
    const inFile = buildInFileDuplicates(resolvedRows, decisions);
    if (inDatabase.length > 0) {
      warnings.push(
        `${inDatabase.length} database duplicate pair(s) affect this upload. Review them in the dashboard before importing.`,
      );
    }
    return {
      month: parsed.month,
      sheetName: parsed.sheetName,
      availableSheets: parsed.availableSheets,
      sheetSelection: parsed.sheetSelection,
      rows: resolvedRows,
      errors: parsed.errors,
      ignoredStats: parsed.ignoredStats,
      duplicates: { inFile, inDatabase },
      summary: buildSummaryRows(rows, parsed.ignoredStats.length, inFile.length, inDatabase.length),
      warnings,
      decidedRows: [],
    };
  }

  async createDraft(
    filePath: string,
    options: { requestedSheet?: string; createdBy?: string; fileName?: string } = {},
  ): Promise<Preview> {
    await this.cleanupExpired();
    const { parsed, rows, warnings, index } = await resolveRows(filePath, options.requestedSheet);
    const inDatabase = findDatabaseDuplicates(rows, index);
    const decisions: Decisions = {};
    const resolvedRows = effectiveRows(rows, decisions);
    const inFile = buildInFileDuplicates(resolvedRows, decisions);
    if (inDatabase.length > 0) {
      warnings.push(
        `${inDatabase.length} database duplicate pair(s) affect this upload. Review them before importing.`,
      );
    }

    const summaryJson: StoredSummary = {
      summary: buildSummaryRows(rows, parsed.ignoredStats.length, inFile.length, inDatabase.length),
      duplicates: { inFile, inDatabase },
      ignoredStats: parsed.ignoredStats,
      sheetSelection: parsed.sheetSelection,
      availableSheets: parsed.availableSheets,
      warnings,
      mergedTransferredMonths: [],
    };

    const draft = await prisma.uploadReconciliation.create({
      data: {
        month: parsed.month,
        sheetName: parsed.sheetName,
        fileName: options.fileName,
        sourceFilePath: filePath,
        createdBy: options.createdBy,
        rowsJson: rows as unknown as Prisma.InputJsonValue,
        errorsJson: parsed.errors as unknown as Prisma.InputJsonValue,
        summaryJson: summaryJson as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + DRAFT_TTL_MS),
      },
    });

    return this.buildPreviewFromRows(
      draft.id,
      draft.month,
      parsed.sheetName,
      rows,
      parsed.errors,
      summaryJson,
      decisions,
    );
  }

  async getDraft(id: string): Promise<Preview> {
    const draft = await this.pending(id);
    return this.toPreview(draft);
  }

  /** Newest unexpired draft for the caller, so bot uploads can be opened on the web. */
  async latestPending(createdBy?: string): Promise<Preview | null> {
    await this.cleanupExpired();
    const draft = await prisma.uploadReconciliation.findFirst({
      where: {
        status: 'PENDING',
        expiresAt: { gt: new Date() },
        ...(createdBy ? { createdBy } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!draft) return null;
    return this.toPreview(draft);
  }

  async saveDecisions(id: string, decisions: Decisions): Promise<Preview> {
    const draft = await this.pending(id);
    const rows = draft.rowsJson as unknown as StoredRow[];
    const summaryJson = draft.summaryJson as unknown as StoredSummary;
    const resolvedRows = effectiveRows(rows, decisions);
    const inFile = buildInFileDuplicates(resolvedRows, decisions);
    const nextSummary: StoredSummary = {
      ...summaryJson,
      summary: { ...summaryJson.summary, inFileDuplicateGroups: inFile.length },
      duplicates: { ...summaryJson.duplicates, inFile },
    };
    const updated = await prisma.uploadReconciliation.update({
      where: { id },
      data: {
        decisionsJson: decisions as unknown as Prisma.InputJsonValue,
        summaryJson: nextSummary as unknown as Prisma.InputJsonValue,
      },
    });
    return this.toPreview(updated);
  }

  async changeSheet(id: string, sheetName: string): Promise<Preview> {
    const draft = await this.pending(id);
    if (!draft.sourceFilePath || !existsSync(draft.sourceFilePath)) {
      throw new ReconciliationError(
        410,
        'The source workbook is no longer available. Upload the file again.',
      );
    }
    const { parsed, rows, warnings, index } = await resolveRows(draft.sourceFilePath, sheetName);
    const inDatabase = findDatabaseDuplicates(rows, index);
    const inFile = buildInFileDuplicates(effectiveRows(rows, {}), {});
    if (inDatabase.length > 0) {
      warnings.push(`${inDatabase.length} database duplicate pair(s) affect this upload.`);
    }
    const summaryJson: StoredSummary = {
      summary: buildSummaryRows(rows, parsed.ignoredStats.length, inFile.length, inDatabase.length),
      duplicates: { inFile, inDatabase },
      ignoredStats: parsed.ignoredStats,
      sheetSelection: parsed.sheetSelection,
      availableSheets: parsed.availableSheets,
      warnings,
      mergedTransferredMonths:
        (draft.summaryJson as unknown as StoredSummary).mergedTransferredMonths ?? [],
    };
    const updated = await prisma.uploadReconciliation.update({
      where: { id },
      data: {
        month: draft.month,
        sheetName: parsed.sheetName,
        rowsJson: rows as unknown as Prisma.InputJsonValue,
        errorsJson: parsed.errors as unknown as Prisma.InputJsonValue,
        summaryJson: summaryJson as unknown as Prisma.InputJsonValue,
        decisionsJson: Prisma.DbNull,
      },
    });
    return this.toPreview(updated);
  }

  async mergeUsers(
    id: string,
    targetUserId: number,
    sourceUserId: number,
    processedBy: string,
  ): Promise<Preview> {
    const draft = await this.pending(id);
    const source = await prisma.employee.findUnique({ where: { id: sourceUserId } });
    if (!source) {
      // The pair may already have been merged elsewhere (e.g. /duplicates in the bot),
      // leaving only the stored duplicate list stale. If the draft no longer refers to
      // the source employee, recompute and return the refreshed preview instead of 404.
      const rows = draft.rowsJson as unknown as StoredRow[];
      const stillReferenced = rows.some(
        (row) =>
          row.user?.id === sourceUserId ||
          row.employeeId === sourceUserId ||
          (row.suggestions ?? []).some((suggestion) => suggestion.id === sourceUserId),
      );
      if (stillReferenced) throw new ReconciliationError(404, 'Source employee not found.');
      await this.refreshDuplicates(id, draft, rows);
      return this.getDraft(id);
    }

    const result = await incentiveService.mergeUsers(targetUserId, sourceUserId);
    const target = await prisma.employee.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        nameId: true,
        fullName: true,
        isArchived: true,
        link: { select: { isLinked: true } },
      },
    });
    const targetUser = toMatchUser(target);
    const rows = (draft.rowsJson as unknown as StoredRow[]).map((row) => {
      let next = row;
      if (row.user?.id === sourceUserId) {
        next = {
          ...next,
          ...(targetUser ? { user: targetUser } : {}),
          employeeId: targetUserId,
          matchType: 'AUTO_MATCH' as const,
        };
      } else if (row.employeeId === sourceUserId) {
        next = { ...next, employeeId: targetUserId };
      }
      const suggestions = (row.suggestions ?? [])
        .filter((suggestion) => suggestion.id !== sourceUserId)
        .map((suggestion) =>
          suggestion.id === targetUserId
            ? targetUser
              ? { ...targetUser, similarity: 100 }
              : suggestion
            : suggestion,
        );
      return { ...next, suggestions };
    });

    // Keep the admin's row decisions but point links at the surviving record.
    // Duplicate-group ids may change, so those decisions are cleared.
    const existingDecisions = (draft.decisionsJson as unknown as Decisions | null) ?? {};
    const decisions: Decisions = {
      ...existingDecisions,
      rows: (existingDecisions.rows ?? []).map((decision) =>
        decision.resolution === 'link' && decision.employeeId === sourceUserId
          ? { ...decision, employeeId: targetUserId }
          : decision,
      ),
      duplicateGroups: [],
    };

    const summaryJson = draft.summaryJson as unknown as StoredSummary;
    const mergedTransferredMonths = [
      ...new Set([...(summaryJson.mergedTransferredMonths ?? []), ...(result.transferredMonths ?? [])]),
    ];
    const index = await getAgentMatchIndex();
    const resolved = effectiveRows(rows, decisions);
    const inFile = buildInFileDuplicates(resolved, decisions);
    const inDatabase = findDatabaseDuplicates(resolved, index);
    const nextSummary: StoredSummary = {
      ...summaryJson,
      summary: {
        ...summaryJson.summary,
        inFileDuplicateGroups: inFile.length,
        databaseDuplicateGroups: inDatabase.length,
      },
      duplicates: { inFile, inDatabase },
      mergedTransferredMonths,
    };
    await prisma.uploadReconciliation.update({
      where: { id },
      data: {
        rowsJson: rows as unknown as Prisma.InputJsonValue,
        summaryJson: nextSummary as unknown as Prisma.InputJsonValue,
        decisionsJson: decisions as unknown as Prisma.InputJsonValue,
      },
    });

    await incentiveService
      .sendMergeNotification(
        targetUserId,
        source.fullName,
        result.transferredMonths ?? [],
        processedBy,
      )
      .catch((error) => logger.warn({ err: error }, 'Merge notification failed'));

    return this.getDraft(id);
  }

  /** Recompute stored in-file/in-database duplicates from the draft's current rows. */
  private async refreshDuplicates(
    id: string,
    draft: { summaryJson: Prisma.JsonValue },
    rows: StoredRow[],
  ): Promise<void> {
    const summaryJson = draft.summaryJson as unknown as StoredSummary;
    const index = await getAgentMatchIndex();
    const resolved = effectiveRows(rows, {});
    const inFile = buildInFileDuplicates(resolved, {});
    const inDatabase = findDatabaseDuplicates(resolved, index);
    const nextSummary: StoredSummary = {
      ...summaryJson,
      summary: {
        ...summaryJson.summary,
        inFileDuplicateGroups: inFile.length,
        databaseDuplicateGroups: inDatabase.length,
      },
      duplicates: { inFile, inDatabase },
    };
    await prisma.uploadReconciliation.update({
      where: { id },
      data: { summaryJson: nextSummary as unknown as Prisma.InputJsonValue },
    });
  }

  async approve(id: string, decisions: Decisions, processedBy: string) {
    const draft = await this.pending(id);
    const storedRows = draft.rowsJson as unknown as StoredRow[];
    const summaryJson = draft.summaryJson as unknown as StoredSummary;
    const rows = effectiveRows(storedRows, decisions);
    const rowDecisions = new Map(
      (decisions.rows ?? []).map((decision) => [decision.rowNumber, decision]),
    );

    // Flagged rows require an explicit decision.
    for (const row of rows) {
      if (
        (row.matchType === 'FUZZY_MATCH' || row.matchType === 'ARCHIVED_MATCH') &&
        !rowDecisions.has(row.rowNumber)
      ) {
        throw new ReconciliationError(
          409,
          `Row ${row.rowNumber} ("${row.fullName}") needs a link, create or ignore decision.`,
        );
      }
      if (row.resolution === 'link' && !row.employeeId) {
        throw new ReconciliationError(
          409,
          `Row ${row.rowNumber} ("${row.fullName}") must be linked to an employee.`,
        );
      }
    }

    const groups = buildInFileDuplicates(rows, decisions);
    const actions = new Map(
      (decisions.duplicateGroups ?? []).map((decision) => [decision.id, decision.action]),
    );
    const missingGroup = groups.find((group) => !actions.get(group.id));

    if (missingGroup) {
      await prisma.uploadReconciliation.update({
        where: { id },
        data: { decisionsJson: decisions as unknown as Prisma.InputJsonValue },
      });
      const preview = await this.getDraft(id);
      throw new ReconciliationError(
        409,
        `Duplicate group for ${missingGroup.names.join(', ')} needs an action (sum, first, last or skip).`,
        true,
        preview,
      );
    }

    const groupedRowNumbers = new Map<string, PreviewRow[]>();
    const singles: PreviewRow[] = [];
    const groupByRow = new Map<number, DuplicateRowGroup>();
    for (const group of groups) {
      for (const row of group.rows) groupByRow.set(row.rowNumber, group);
    }
    for (const row of rows) {
      const group = groupByRow.get(row.rowNumber);
      if (!group) {
        singles.push(row);
        continue;
      }
      const list = groupedRowNumbers.get(group.id) ?? [];
      list.push(row);
      groupedRowNumbers.set(group.id, list);
    }

    const importRows: ImportRow[] = [];
    const duplicateGroups = groups.map((group) => ({
      id: group.id,
      action: actions.get(group.id)!,
      count: group.count,
      names: group.names,
    }));
    const skippedGroupRows = new Set<number>();

    for (const [groupId, groupRows] of groupedRowNumbers) {
      const action = actions.get(groupId)!;
      const candidates = groupRows.filter((row) => row.resolution !== 'ignore');
      if (action === 'skip' || candidates.length === 0) {
        for (const row of groupRows) skippedGroupRows.add(row.rowNumber);
        continue;
      }

      const chosen = action === 'last' ? candidates[candidates.length - 1] : candidates[0];
      if (action === 'sum') {
        // Summing implies a single target; otherwise the admin must choose
        // first/last or skip so no row is silently dropped.
        const conflict = candidates.some(
          (row) =>
            row.resolution !== chosen.resolution ||
            (row.resolution === 'link' && row.employeeId !== chosen.employeeId),
        );
        if (conflict) {
          throw new ReconciliationError(
            409,
            `Duplicate group for ${groupRows.map((row) => row.fullName).join(', ')} resolves to different employees. Use "first", "last" or "skip" instead of "sum".`,
          );
        }
      }

      const amount =
        action === 'sum'
          ? groupRows.reduce((sum, row) => sum + row.amount, 0)
          : chosen.amount;
      const aliases = [...new Set(groupRows.map((row) => row.fullName))];
      if (chosen.resolution === 'link' && chosen.employeeId) {
        importRows.push({
          fullName: groupRows[0].fullName,
          amount,
          resolution: 'link',
          employeeId: chosen.employeeId,
          aliases,
        });
      } else {
        importRows.push({
          fullName: groupRows[0].fullName,
          amount,
          resolution: 'create',
          aliases,
        });
      }
    }

    for (const row of singles) {
      if (row.resolution === 'ignore') continue;
      if (row.resolution === 'link' && row.employeeId) {
        importRows.push({
          fullName: row.fullName,
          amount: row.amount,
          resolution: 'link',
          employeeId: row.employeeId,
          aliases: [row.fullName],
        });
      } else {
        importRows.push({
          fullName: row.fullName,
          amount: row.amount,
          resolution: 'create',
          aliases: [row.fullName],
        });
      }
    }

    // Only the draft month is notified here. Months transferred by a merge in
    // this draft were already notified by the merge endpoint.
    const results = await incentiveService.importIncentives(
      draft.month,
      importRows,
      processedBy,
      { notificationMonths: [draft.month] },
    );

    const importedAt = new Date().toISOString();
    await prisma.uploadReconciliation.update({
      where: { id },
      data: {
        status: 'IMPORTED',
        decisionsJson: decisions as unknown as Prisma.InputJsonValue,
        summaryJson: {
          ...summaryJson,
          summary: { ...summaryJson.summary, inFileDuplicateGroups: groups.length },
          importedAt,
          approvedBy: processedBy,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    deleteSourceFile(draft.sourceFilePath);

    return {
      reconciliationId: id,
      month: draft.month,
      processed: results.processed,
      errors: results.errors,
      newUsersCreated: results.newUsersCreated,
      notificationResults: results.notificationResults,
      affectedEmployees: results.affectedEmployees,
      affectedUsers: results.affectedUsers,
      ignoredRows: rows.filter((row) => row.resolution === 'ignore').length + skippedGroupRows.size,
      duplicateGroups,
      duplicateRows: groups.reduce((sum, group) => sum + group.count, 0),
      warnings: summaryJson.warnings,
    };
  }

  async cancel(id: string): Promise<{ success: true }> {
    const draft = await prisma.uploadReconciliation.findUnique({ where: { id } });
    if (!draft) throw new ReconciliationError(404, 'Reconciliation draft not found.');
    if (draft.status === 'IMPORTED') {
      throw new ReconciliationError(409, 'Imported uploads cannot be cancelled.');
    }
    await prisma.uploadReconciliation.update({
      where: { id },
      data: { status: 'CANCELLED' },
    });
    deleteSourceFile(draft.sourceFilePath);
    return { success: true };
  }
}

export const reconciliationService = new ReconciliationService();
