import { describe, expect, it } from 'vitest';
import {
  calculateSimilarity,
  closestNameIds,
  generateNameIdVariants,
  levenshteinDistance,
  parseFullName,
} from '../src/domain/incentive/nameId';

describe('nameId derivation — frozen business rules', () => {
  it('derives 2-part names as FirstName + LastInitial + LastName', () => {
    expect(parseFullName('John Smith')).toMatchObject({
      firstName: 'John',
      lastName: 'Smith',
      fatherName: '',
      grandfatherName: '',
      nameId: 'JOHNSSMITH',
      possibleNameIds: ['JOHNSSMITH'],
      fullName: 'John Smith',
    });
  });

  it('derives 3-part names with three variants', () => {
    expect(parseFullName('Hamza Mohammed Seyfedin')).toMatchObject({
      firstName: 'Hamza',
      fatherName: 'Mohammed',
      grandfatherName: 'Seyfedin',
      nameId: 'HAMZAMSEYFEDIN',
      possibleNameIds: ['HAMZAMSEYFEDIN', 'HAMZAMMOHAMMED', 'HAMZASSEYFEDIN'],
      fullName: 'Hamza Mohammed Seyfedin',
    });
  });

  it('ignores parts beyond the third, like the legacy bot', () => {
    expect(parseFullName('Abebe Kebede Tesfaye Extra')).toMatchObject({
      nameId: 'ABEBEKTESFAYE',
      possibleNameIds: ['ABEBEKTESFAYE', 'ABEBEKKEBEDE'],
      fullName: 'Abebe Kebede Tesfaye',
    });
  });

  it('rejects single-part names with the legacy error message', () => {
    expect(() => parseFullName('Cherubiel')).toThrow('Full name must have at least 2 parts: Cherubiel');
  });

  it('returns no variants for invalid names', () => {
    expect(generateNameIdVariants('OnlyName')).toEqual([]);
  });
});

describe('similarity heuristics — frozen 0.80 threshold', () => {
  it('returns 1 for identical normalized names', () => {
    expect(calculateSimilarity('John Smith', 'john smith')).toBe(1);
  });

  it('returns 0.90 for matching first and father parts', () => {
    expect(calculateSimilarity('Abebe Kebede Tesfaye', 'Abebe Kebede Ali')).toBe(0.9);
  });

  it('surfaces two-part names with the same first name at 0.85', () => {
    expect(calculateSimilarity('John Smith', 'John Brown')).toBe(0.85);
  });

  it('never matches empty names', () => {
    expect(calculateSimilarity('', '')).toBe(0);
    expect(calculateSimilarity(' ', 'John Smith')).toBe(0);
  });

  it('applies the single-typo 0.85 floor', () => {
    expect(calculateSimilarity('John Smith', 'John Smiht')).toBeGreaterThanOrEqual(0.85);
  });

  it('computes Levenshtein distance identically', () => {
    expect(levenshteinDistance('kitten', 'sitting')).toBe(3);
    expect(levenshteinDistance('', 'abc')).toBe(3);
  });

  it('returns closest nameIds only within distance 5', () => {
    const candidates = [
      { nameId: 'JSMITH', fullName: 'John Smith' },
      { nameId: 'JSMYTH', fullName: 'John Smythe' },
      { nameId: 'ABCDEFGHIJ', fullName: 'Other Person' },
    ];
    expect(closestNameIds('JSMIT', candidates)).toEqual([
      { nameId: 'JSMITH', fullName: 'John Smith' },
      { nameId: 'JSMYTH', fullName: 'John Smythe' },
    ]);
  });
});
