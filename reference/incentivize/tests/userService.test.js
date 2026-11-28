
// 1. Mock Prisma Client properly before requiring the service
const mockPrisma = {
    user: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    admin: {
        findUnique: jest.fn(),
    },
    userAlias: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    },
    incentive: {
        findUnique: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
    }
};

jest.mock('@prisma/client', () => {
    return {
        PrismaClient: jest.fn(() => mockPrisma)
    };
});

// 2. Require the service AFTER mocking
const userService = require('../src/services/userService');

describe('UserService', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('parseFullName', () => {
        test('should parse 2-part names correctly', () => {
            const result = userService.parseFullName('Abebe Balcha');
            expect(result.firstName).toBe('Abebe');
            expect(result.lastName).toBe('Balcha');
            // Logic: First + L + Last => AbebeBBalcha
            expect(result.nameId).toBe('ABEBEBBALCHA');
        });

        test('should parse 3-part names correctly (standard)', () => {
            const result = userService.parseFullName('Abebe Balcha Chala');
            // Logic: First + FatherInitial + GrandFather => AbebeBChala
            expect(result.nameId).toBe('ABEBEBCHALA');
            expect(result.possibleNameIds).toContain('ABEBEBCHALA');
            // Logic 2: First + FatherInitial + Father => AbebeBBalcha
            expect(result.possibleNameIds).toContain('ABEBEBBALCHA');
        });
    });

    describe('linkUserByNameId', () => {
        test('should throw error if user not found via any method', async () => {
            mockPrisma.user.findUnique.mockResolvedValue(null);
            mockPrisma.user.findMany.mockResolvedValue([]); // No users to fuzzy match against

            await expect(userService.linkUserByNameId('INVALIDID', '123', 'John', 'Doe', 'jdoe'))
                .rejects.toThrow('Name ID not found');
        });

        test('should successfully link if user found by exact match', async () => {
            const mockUser = {
                nameId: 'ABEBEBBALCHA',
                fullName: 'Abebe Balcha',
                isLinked: false
            };
            mockPrisma.user.findUnique.mockResolvedValue(mockUser);
            mockPrisma.user.update.mockResolvedValue({ ...mockUser, isLinked: true, telegramId: '123' });

            await userService.linkUserByNameId('ABEBEBBALCHA', '123', 'John', 'Doe', 'jdoe');

            expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
                where: { nameId: 'ABEBEBBALCHA' },
                data: expect.objectContaining({ telegramId: '123', isLinked: true })
            }));
        });
    });

    describe('calculateSimilarity', () => {
        test('should return 1.0 for exact matches', () => {
            const score = userService.calculateSimilarity('Abebe Balcha', 'Abebe Balcha');
            expect(score).toBe(1.0);
        });

        test('should return 0.90 for exact first + father name match with differing/missing grandfather name', () => {
            const score1 = userService.calculateSimilarity('Abebe Balcha', 'Abebe Balcha Chala');
            expect(score1).toBe(0.90);

            const score2 = userService.calculateSimilarity('Abebe Balcha Chala', 'Abebe Balcha');
            expect(score2).toBe(0.90);
        });

        test('should return >= 0.85 for single typo in name parts', () => {
            const score = userService.calculateSimilarity('Abebe Bekle', 'Abebe Bekele');
            expect(score).toBeGreaterThanOrEqual(0.85);
        });

        test('should return low score for completely different names', () => {
            const score = userService.calculateSimilarity('Abebe Balcha', 'Kebede Chala');
            expect(score).toBeLessThan(0.50);
        });
    });

    describe('resolveUploadName', () => {
        test('should return AUTO_MATCH if exact user is found', async () => {
            const mockUser = { id: 1, nameId: 'ABEBEBBALCHA', fullName: 'Abebe Balcha' };
            mockPrisma.user.findFirst.mockResolvedValue(mockUser);

            const result = await userService.resolveUploadName('Abebe Balcha');
            expect(result.matchType).toBe('AUTO_MATCH');
            expect(result.user).toEqual(mockUser);
        });

        test('should return FUZZY_MATCH if no exact user but fuzzy candidates exist', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(null);
            mockPrisma.userAlias.findFirst.mockResolvedValue(null);
            mockPrisma.user.findMany.mockResolvedValue([
                { id: 2, nameId: 'ABEBEBBEKELE', fullName: 'Abebe Bekele', isArchived: false }
            ]);

            const result = await userService.resolveUploadName('Abebe Bekle');
            expect(result.matchType).toBe('FUZZY_MATCH');
            expect(result.suggestions).toHaveLength(1);
            expect(result.suggestions[0].fullName).toBe('Abebe Bekele');
            expect(result.suggestions[0].similarity).toBeGreaterThanOrEqual(80);
        });

        test('should return NEW_USER if no match is found', async () => {
            mockPrisma.user.findFirst.mockResolvedValue(null);
            mockPrisma.userAlias.findFirst.mockResolvedValue(null);
            mockPrisma.user.findMany.mockResolvedValue([
                { id: 2, nameId: 'ABEBEBBEKELE', fullName: 'Abebe Bekele', isArchived: false }
            ]);

            const result = await userService.resolveUploadName('Kebede Chala');
            expect(result.matchType).toBe('NEW_USER');
        });
    });
    describe('mergeUsers', () => {
        test('should reassign incentives and create alias successfully', async () => {
            const targetUser = { id: 1, nameId: 'TARGETID', fullName: 'Target User', isLinked: true };
            const sourceUser = { 
                id: 2, 
                nameId: 'SOURCEID', 
                fullName: 'Source User', 
                isLinked: false,
                incentives: [{ id: 10, month: 'Jan-2026' }]
            };

            mockPrisma.user.findUnique
                .mockResolvedValueOnce(targetUser) // first call gets target
                .mockResolvedValueOnce(sourceUser); // second call gets source

            mockPrisma.incentive.findUnique.mockResolvedValue(null); // No conflict
            mockPrisma.userAlias.findUnique.mockResolvedValue(null);
            mockPrisma.userAlias.findMany.mockResolvedValue([]);

            const result = await userService.mergeUsers(1, 2);

            expect(result.success).toBe(true);
            expect(mockPrisma.incentive.update).toHaveBeenCalledWith({
                where: { id: 10 },
                data: { userId: 1 }
            });
            expect(mockPrisma.userAlias.create).toHaveBeenCalledWith({
                data: { userId: 1, alias: 'SOURCEID' }
            });
            expect(mockPrisma.user.delete).toHaveBeenCalledWith({
                where: { id: 2 }
            });
        });

        test('should throw error if merging user into themselves', async () => {
            await expect(userService.mergeUsers(1, 1)).rejects.toThrow('Cannot merge a user into themselves.');
        });
    });
});
