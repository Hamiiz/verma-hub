import * as XLSX from 'xlsx';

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

export interface SheetSelection {
  sheetName: string;
  availableSheets: string[];
  reason: string;
  needsChoice: boolean;
  warning?: string;
}

export interface ParsedRow {
  rowNumber: number;
  fullName: string;
  amount: number;
}

export interface IgnoredStat {
  rowNumber: number;
  name: string;
}

export interface ParsedReconciliation {
  month: string;
  sheetName: string;
  availableSheets: string[];
  sheetSelection: SheetSelection;
  rows: ParsedRow[];
  errors: string[];
  ignoredStats: IgnoredStat[];
}

/** Previous calendar month as `MonthName-YYYY` (e.g. November-2026). */
export function computeIncentiveMonth(now = new Date()): string {
  const date = new Date(now);
  date.setDate(1);
  date.setMonth(date.getMonth() - 1);
  return `${FULL_MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

export function normalizeSheetName(name: string): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTotalSheet(name: string): boolean {
  return /(^|\s)total$/.test(normalizeSheetName(name));
}

/**
 * Select the worksheet that holds Total amounts. Priority mirrors the legacy
 * dashboard; the month is never derived from a sheet name.
 */
export function selectWorksheet(
  sheetNames: string[],
  expectedMonth: string,
  requestedSheet?: string,
): SheetSelection {
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error('Workbook contains no sheets.');
  }

  const availableSheets = [...sheetNames];
  const totalSheets = sheetNames.filter(isTotalSheet);

  if (requestedSheet) {
    const exact = sheetNames.find((name) => name === requestedSheet);
    const normalized = sheetNames.find(
      (name) => normalizeSheetName(name) === normalizeSheetName(requestedSheet),
    );
    const sheetName = exact ?? normalized;
    if (!sheetName) {
      throw new Error(`Requested sheet "${requestedSheet}" was not found in the workbook.`);
    }
    return {
      sheetName,
      availableSheets,
      reason: 'requested',
      needsChoice: false,
    };
  }

  const [monthName, year] = expectedMonth.split('-');
  const monthTotal = sheetNames.find(
    (name) => normalizeSheetName(name) === normalizeSheetName(`${monthName} ${year} Total`),
  );
  const shortTotal = sheetNames.find(
    (name) => normalizeSheetName(name) === normalizeSheetName(`${monthName} Total`),
  );
  if (monthTotal || shortTotal) {
    return {
      sheetName: (monthTotal ?? shortTotal)!,
      availableSheets,
      reason: 'month-total',
      needsChoice: totalSheets.length > 1,
    };
  }

  if (totalSheets.length === 1) {
    return {
      sheetName: totalSheets[0],
      availableSheets,
      reason: 'single-total',
      needsChoice: false,
    };
  }

  if (totalSheets.length > 1) {
    const containingMonth = totalSheets.find((name) =>
      normalizeSheetName(name).includes(normalizeSheetName(monthName)),
    );
    return {
      sheetName: containingMonth ?? totalSheets[totalSheets.length - 1],
      availableSheets,
      reason: containingMonth ? 'month-in-multiple-totals' : 'multiple-totals',
      needsChoice: true,
    };
  }

  if (sheetNames.length === 2) {
    return {
      sheetName: sheetNames[1],
      availableSheets,
      reason: 'second-sheet',
      needsChoice: false,
      warning:
        'No sheet ending in "Total" was found. The second worksheet was selected; verify it before importing.',
    };
  }

  return {
    sheetName: sheetNames[0],
    availableSheets,
    reason: 'first-sheet',
    needsChoice: false,
    warning:
      'No sheet ending in "Total" was found. The first worksheet was selected; verify it before importing.',
  };
}

const NAME_KEYS = ['FullName', 'Full Name', 'fullName', 'Name', 'name', 'NAME'];
const AMOUNT_KEYS = ['Amount', 'amount', 'Total', 'total', 'TOTAL'];

function pick(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== '') return row[key];
  }
  return undefined;
}

/** Parse a workbook without resolving names. Does not delete the file. */
export function parseReconciliationFile(
  filePath: string,
  options: { requestedSheet?: string } = {},
): ParsedReconciliation {
  const month = computeIncentiveMonth();
  const workbook = XLSX.readFile(filePath);
  const sheetSelection = selectWorksheet(workbook.SheetNames, month, options.requestedSheet);
  const worksheet = workbook.Sheets[sheetSelection.sheetName];
  const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet);

  const rows: ParsedRow[] = [];
  const errors: string[] = [];
  const ignoredStats: IgnoredStat[] = [];

  for (let i = 0; i < data.length; i++) {
    const rowNumber = i + 2;
    const row = data[i];
    const fullName = String(pick(row, NAME_KEYS) ?? '').trim();
    const amount = parseFloat(String(pick(row, AMOUNT_KEYS) ?? ''));

    if (!fullName) {
      errors.push(`Row ${rowNumber}: Invalid row data ${JSON.stringify(row)}`);
      continue;
    }
    if (fullName.split(/\s+/).length === 1) {
      ignoredStats.push({ rowNumber, name: fullName });
      continue;
    }
    if (Number.isNaN(amount)) {
      errors.push(`Row ${rowNumber}: Invalid row data ${JSON.stringify(row)}`);
      continue;
    }
    rows.push({ rowNumber, fullName, amount });
  }

  return {
    month,
    sheetName: sheetSelection.sheetName,
    availableSheets: sheetSelection.availableSheets,
    sheetSelection,
    rows,
    errors,
    ignoredStats,
  };
}
