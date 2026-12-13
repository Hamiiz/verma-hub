import { prisma } from '../../infra/prisma';
import {
  calculateSimilarity,
  generateNameIdVariants,
  parseFullName,
} from './nameId';

export type UploadMatchType = 'AUTO_MATCH' | 'ARCHIVED_MATCH' | 'FUZZY_MATCH' | 'NEW_USER';

export interface MatchUser {
  id: number;
  nameId: string;
  fullName: string;
  isArchived: boolean;
  isLinked: boolean;
}

export interface MatchSuggestion extends MatchUser {
  similarity: number;
}

export interface ResolvedUploadName {
  matchType: UploadMatchType;
  user?: MatchUser;
  suggestions: MatchSuggestion[];
  reason?: string;
  warnings?: string[];
}

export interface AgentMatchIndex {
  users: MatchUser[];
  byNameKey: Map<string, MatchUser[]>;
  byNameId: Map<string, MatchUser[]>;
  byAlias: Map<string, MatchUser[]>;
  byGeneratedVariant: Map<string, MatchUser[]>;
  duplicateKeys: Set<string>;
}

interface EmployeeWithRelations {
  id: number;
  nameId: string;
  fullName: string;
  isArchived: boolean;
  aliases?: Array<{ alias: string }>;
  link?: { isLinked: boolean } | null;
}

/** Lower-case, replace punctuation with spaces, collapse whitespace. */
export function normalizeName(name: string | null | undefined): string {
  return String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function toMatchUser(user: EmployeeWithRelations | null | undefined): MatchUser | null {
  if (!user) return null;
  return {
    id: user.id,
    nameId: user.nameId,
    fullName: user.fullName,
    isArchived: user.isArchived,
    isLinked: Boolean(user.link?.isLinked),
  };
}

function pushKey(map: Map<string, MatchUser[]>, key: string, user: MatchUser) {
  const list = map.get(key) ?? [];
  if (!list.some((candidate) => candidate.id === user.id)) list.push(user);
  map.set(key, list);
}

/**
 * Load every employee (active and archived) once and build lookup tables.
 * A repeated Name ID/variant/alias/full name is recorded in duplicateKeys so
 * uploads can surface database duplicate pairs without scanning the database.
 */
export async function getAgentMatchIndex(): Promise<AgentMatchIndex> {
  const employees = await prisma.employee.findMany({
    select: {
      id: true,
      nameId: true,
      fullName: true,
      isArchived: true,
      aliases: { select: { alias: true } },
      link: { select: { isLinked: true } },
    },
    orderBy: { id: 'asc' },
  });

  const index: AgentMatchIndex = {
    users: [],
    byNameKey: new Map(),
    byNameId: new Map(),
    byAlias: new Map(),
    byGeneratedVariant: new Map(),
    duplicateKeys: new Set(),
  };

  for (const employee of employees) {
    const user = toMatchUser(employee)!;
    index.users.push(user);

    const nameKey = normalizeName(user.fullName);
    if (nameKey) pushKey(index.byNameKey, nameKey, user);
    pushKey(index.byNameId, user.nameId, user);
    for (const variant of generateNameIdVariants(user.fullName)) {
      pushKey(index.byGeneratedVariant, variant, user);
    }
    for (const alias of employee.aliases ?? []) {
      pushKey(index.byAlias, alias.alias, user);
    }
  }

  // Any key that belongs to more than one employee is a database duplicate.
  for (const [key, users] of index.byNameId) {
    if (users.length > 1) index.duplicateKeys.add(`id:${key}`);
  }
  for (const [key, users] of index.byAlias) {
    if (users.length > 1) index.duplicateKeys.add(`alias:${key}`);
  }
  for (const [key, users] of index.byGeneratedVariant) {
    if (users.length > 1) index.duplicateKeys.add(`variant:${key}`);
  }
  for (const [key, users] of index.byNameKey) {
    if (users.length > 1) index.duplicateKeys.add(`name:${key}`);
  }

  return index;
}

function firstActiveOrFirst(users: MatchUser[] | undefined): MatchUser | undefined {
  if (!users || users.length === 0) return undefined;
  return users.find((user) => !user.isArchived) ?? users[0];
}

function matched(user: MatchUser): ResolvedUploadName {
  return {
    matchType: user.isArchived ? 'ARCHIVED_MATCH' : 'AUTO_MATCH',
    user,
    suggestions: [],
  };
}

/** Resolve one uploaded name against a prebuilt index. Never creates a user. */
export function resolveUploadNameByIndex(
  uploadedName: string,
  index: AgentMatchIndex,
): ResolvedUploadName {
  const raw = String(uploadedName ?? '').trim();
  let parsed;
  try {
    parsed = parseFullName(raw);
  } catch (error) {
    return {
      matchType: 'NEW_USER',
      suggestions: [],
      reason: (error as Error).message,
      warnings: [(error as Error).message],
    };
  }

  const nameKey = normalizeName(parsed.fullName);
  const exact = firstActiveOrFirst(index.byNameKey.get(nameKey));
  if (exact) return matched(exact);

  for (const variant of parsed.possibleNameIds) {
    const viaAlias = firstActiveOrFirst(index.byAlias.get(variant));
    if (viaAlias) return matched(viaAlias);
  }

  for (const variant of parsed.possibleNameIds) {
    const viaId = firstActiveOrFirst(index.byNameId.get(variant));
    if (viaId && normalizeName(viaId.fullName) === nameKey) return matched(viaId);
  }

  const candidates: MatchSuggestion[] = [];
  for (const user of index.users) {
    let score = calculateSimilarity(parsed.fullName, user.fullName);
    const variants = new Set([
      user.nameId,
      ...generateNameIdVariants(user.fullName),
    ]);
    if (parsed.possibleNameIds.some((variant) => variants.has(variant))) {
      // Name-ID/variant matches must always be surfaced for review.
      score = Math.max(score, 0.8);
    }
    if (score >= 0.8) {
      candidates.push({ ...user, similarity: Math.round(score * 100) });
    }
  }

  candidates.sort((a, b) => {
    if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
    return b.similarity - a.similarity;
  });
  const suggestions = candidates.slice(0, 3);
  if (suggestions.length > 0) {
    return { matchType: 'FUZZY_MATCH', suggestions };
  }
  return { matchType: 'NEW_USER', suggestions: [] };
}

export interface DatabaseDuplicatePair {
  user1: MatchUser;
  user2: MatchUser;
  similarity: number;
}

/** Upload-scoped duplicate detection, capped at 25 pairs. */
export function findDatabaseDuplicates(
  rows: Array<{ user?: MatchUser | null; suggestions?: MatchSuggestion[] }>,
  index: AgentMatchIndex,
  cap = 25,
): DatabaseDuplicatePair[] {
  const referenced = new Map<number, MatchUser>();
  for (const row of rows) {
    if (row.user) referenced.set(row.user.id, row.user);
    for (const suggestion of row.suggestions ?? []) {
      referenced.set(suggestion.id, suggestion);
    }
  }

  // Expand through duplicate keys only when a referenced agent participates in
  // one, so the preview stays scoped to this upload instead of listing every
  // duplicate pair in the database.
  for (const key of index.duplicateKeys) {
    const type = key.slice(0, key.indexOf(':'));
    const value = key.slice(key.indexOf(':') + 1);
    const map =
      type === 'id'
        ? index.byNameId
        : type === 'alias'
          ? index.byAlias
          : type === 'variant'
            ? index.byGeneratedVariant
            : index.byNameKey;
    const users = map.get(value) ?? [];
    if (!users.some((user) => referenced.has(user.id))) continue;
    for (const user of users) referenced.set(user.id, user);
  }

  const users = [...referenced.values()];
  const seen = new Set<string>();
  const pairs: DatabaseDuplicatePair[] = [];
  for (let i = 0; i < users.length; i++) {
    for (let j = i + 1; j < users.length; j++) {
      const a = users[i];
      const b = users[j];
      const pairKey = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
      if (seen.has(pairKey)) continue;
      const score = calculateSimilarity(a.fullName, b.fullName);
      if (score < 0.8) continue;
      seen.add(pairKey);
      pairs.push({ user1: a, user2: b, similarity: Math.round(score * 100) });
    }
  }

  return pairs.sort((a, b) => b.similarity - a.similarity).slice(0, cap);
}
