import { describe, expect, it } from 'vitest';
import { buildInFileDuplicates, type PreviewRow } from '../src/domain/incentive/reconciliation';

function row(overrides: Partial<PreviewRow> & Pick<PreviewRow, 'rowNumber' | 'fullName' | 'amount'>): PreviewRow {
  return {
    matchType: 'AUTO_MATCH',
    user: null,
    suggestions: [],
    resolution: 'create',
    ...overrides,
  };
}

describe('reconciliation duplicate groups', () => {
  it('groups rows that resolve to the same employee', () => {
    const groups = buildInFileDuplicates([
      row({
        rowNumber: 2,
        fullName: 'Abebe Kebede Tesfaye',
        amount: 10,
        resolution: 'link',
        employeeId: 7,
        user: { id: 7, nameId: 'ABEBEKTESFAYE', fullName: 'Abebe Kebede Tesfaye', isArchived: false, isLinked: true },
      }),
      row({
        rowNumber: 3,
        fullName: 'Abebe K Tesfaye',
        amount: 5,
        resolution: 'link',
        employeeId: 7,
        user: { id: 7, nameId: 'ABEBEKTESFAYE', fullName: 'Abebe Kebede Tesfaye', isArchived: false, isLinked: true },
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: 'link:7', count: 2, totalAmount: 15 });
    expect(groups[0].names).toEqual(['Abebe Kebede Tesfaye', 'Abebe K Tesfaye']);
  });

  it('groups distinct spellings after both row decisions link them', () => {
    const rows = [
      row({ rowNumber: 2, fullName: 'Helen Teshome', amount: 10 }),
      row({ rowNumber: 3, fullName: 'Helen Teshome Demeke', amount: 20 }),
    ];
    const groups = buildInFileDuplicates(rows, {
      rows: [
        { rowNumber: 2, resolution: 'link', employeeId: 4 },
        { rowNumber: 3, resolution: 'link', employeeId: 4 },
      ],
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe('link:4');
    expect(groups[0].totalAmount).toBe(30);
  });

  it('does not group ignored rows', () => {
    const groups = buildInFileDuplicates([
      row({ rowNumber: 2, fullName: 'Helen Teshome', amount: 10, resolution: 'ignore' }),
      row({ rowNumber: 3, fullName: 'Helen Teshome', amount: 20, resolution: 'ignore' }),
    ]);
    expect(groups).toEqual([]);
  });

  it('groups new users that derive the same Name ID', () => {
    const groups = buildInFileDuplicates([
      row({ rowNumber: 2, fullName: 'Helen Teshome', amount: 10, resolution: 'create' }),
      row({ rowNumber: 3, fullName: 'Helen  Teshome', amount: 5, resolution: 'create' }),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].id).toBe('create:HELENTTESHOME');
  });
});
