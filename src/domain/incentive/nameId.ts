/**
 * Ported from legacy/incentivize/src/services/userService.js.
 * Name ID derivation, variants and similarity heuristics are business rules
 * mirrored from incentivize's SPECIFICATION.md §7.1–§7.2; keep them in sync.
 */

export interface ParsedName {
  firstName: string;
  lastName?: string;
  fatherName: string;
  grandfatherName: string;
  nameId: string;
  possibleNameIds: string[];
  fullName: string;
}

export function parseFullName(fullName: string): ParsedName {
  const nameParts = fullName.trim().split(/\s+/);
  if (nameParts.length < 2) {
    throw new Error(`Full name must have at least 2 parts: ${fullName}`);
  }

  if (nameParts.length === 2) {
    const firstName = nameParts[0];
    const lastName = nameParts[1];
    const nameId = firstName + lastName[0].toUpperCase() + lastName;
    return {
      firstName,
      lastName,
      fatherName: '',
      grandfatherName: '',
      nameId: nameId.toUpperCase(),
      possibleNameIds: [nameId.toUpperCase()],
      fullName: `${firstName} ${lastName}`,
    };
  }

  const firstName = nameParts[0];
  const fatherName = nameParts[1];
  const grandfatherName = nameParts[2];
  const nameId1 = firstName + fatherName[0].toUpperCase() + grandfatherName;
  const nameId2 = firstName + fatherName[0].toUpperCase() + fatherName;
  const possibleNameIds = [nameId1.toUpperCase(), nameId2.toUpperCase()];

  if (nameParts.length === 3) {
    const nameId3 = firstName + grandfatherName[0].toUpperCase() + grandfatherName;
    possibleNameIds.push(nameId3.toUpperCase());
  }

  return {
    firstName,
    fatherName,
    grandfatherName,
    nameId: nameId1.toUpperCase(),
    possibleNameIds,
    fullName: `${firstName} ${fatherName} ${grandfatherName}`,
  };
}

export function generateNameIdVariants(fullName: string): string[] {
  try {
    return parseFullName(fullName).possibleNameIds;
  } catch {
    return [];
  }
}

export function levenshteinDistance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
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

export function calculateSimilarity(nameA: string, nameB: string): number {
  const clean = (str: string) =>
    str.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim().split(/\s+/);
  const partsA = clean(nameA);
  const partsB = clean(nameB);
  const fullNameA = partsA.join(' ');
  const fullNameB = partsB.join(' ');

  // Empty names must never be treated as matches.
  if (!fullNameA || !fullNameB) return 0.0;

  if (fullNameA === fullNameB) return 1.0;

  // Same first + father name, with a missing or different grandfather name.
  if (partsA[0] === partsB[0] && partsA[1] === partsB[1]) return 0.9;

  // Two-part names sharing a first name may be the same person with a corrected
  // surname, so surface them for review rather than treating them as unrelated.
  if (partsA.length === 2 && partsB.length === 2 && partsA[0] === partsB[0]) return 0.85;

  const maxLen = Math.max(fullNameA.length, fullNameB.length);
  if (maxLen === 0) return 0.0;

  const distance = levenshteinDistance(fullNameA, fullNameB);
  const levSim = 1 - distance / maxLen;

  if (partsA.length === partsB.length) {
    let typos = 0;
    let matchedParts = 0;
    for (let i = 0; i < partsA.length; i++) {
      if (partsA[i] === partsB[i]) matchedParts++;
      else if (levenshteinDistance(partsA[i], partsB[i]) <= 2) typos++;
    }
    if (matchedParts + typos === partsA.length && typos === 1) {
      return Math.max(0.85, levSim);
    }
  }

  return levSim;
}

export interface NameCandidate {
  nameId: string;
  fullName: string;
}

export function closestNameIds(input: string, candidates: NameCandidate[], limit = 3): NameCandidate[] {
  const scored = candidates.map((c) => ({
    ...c,
    distance: levenshteinDistance(input, c.nameId),
  }));
  scored.sort((a, b) => a.distance - b.distance);

  const seen = new Set<string>();
  const results: NameCandidate[] = [];
  for (const item of scored) {
    if (item.distance > 5) break;
    if (!seen.has(item.nameId)) {
      seen.add(item.nameId);
      results.push({ nameId: item.nameId, fullName: item.fullName });
      if (results.length >= limit) break;
    }
  }
  return results;
}
