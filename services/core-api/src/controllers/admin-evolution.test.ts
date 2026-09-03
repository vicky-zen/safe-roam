import { vi, describe, it, expect, beforeEach } from 'vitest';
import { createAccessGrant, executeExplorerQuery, getAdminUiMetadata, queryAiCopilot } from './admin-evolution.controller.js';
import { AppDataSource } from '../config/data-source.js';
import { checkImpossibleTravel } from '../utils/travel.js';

// Mock the AppDataSource and repositories
vi.mock('../config/data-source.js', () => {
  const mockRepo = {
    find: vi.fn(),
    create: vi.fn(x => x),
    save: vi.fn().mockResolvedValue({}),
    createQueryBuilder: vi.fn(() => ({
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn().mockResolvedValue([])
    }))
  };
  return {
    AppDataSource: {
      getRepository: vi.fn(() => mockRepo),
      transaction: vi.fn()
    }
  };
});

// Mock Socket.io broadcasting
vi.mock('../config/socket.js', () => ({
  emitToAdmins: vi.fn()
}));

describe('Admin Evolution Features & Security Tests', () => {
  describe('Admin UI Metadata', () => {
    it('returns server-owned options for every configurable admin selector', async () => {
      const json = vi.fn();

      await getAdminUiMetadata({}, { json } as any);

      expect(json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          fraudCaseStatuses: expect.any(Array),
          incidentStatuses: expect.any(Array),
          supportTicketStatuses: expect.any(Array),
          accessGrantDurations: expect.any(Array),
          userStandingFilters: expect.any(Array),
          webhookMethods: expect.any(Array),
          automation: expect.objectContaining({
            triggers: expect.any(Array),
            conditionFields: expect.any(Array),
            actions: expect.any(Array),
          }),
        }),
      }));
    });

    it('derives an access grant owner from the authenticated admin', async () => {
      const create = vi.fn((value) => value);
      const save = vi.fn(async (value) => ({ ...value, id: 'grant-1' }));
      vi.spyOn(AppDataSource, 'getRepository').mockReturnValue({ create, save } as any);
      const status = vi.fn().mockReturnThis();
      const json = vi.fn();

      await createAccessGrant({
        admin: { id: 'admin-1' },
        body: {
          roleId: 'role-1',
          expiresAt: '2026-09-04T00:00:00.000Z',
          reason: 'Incident response coverage',
        },
      }, { status, json } as any, vi.fn());

      expect(create).toHaveBeenCalledWith(expect.objectContaining({ adminUserId: 'admin-1' }));
      expect(status).toHaveBeenCalledWith(201);
    });
  });
  
  describe('AI Copilot NLP Parser Tests', () => {
    let mockRes: any;
    let mockNext: any;

    beforeEach(() => {
      mockRes = {
        json: vi.fn()
      };
      mockNext = vi.fn();
      vi.clearAllMocks();
    });

    it('should query tickets when "ticket" is in the phrase', async () => {
      const mockFind = vi.fn().mockResolvedValue([
        { id: '1', priority: 'high', subject: 'Login Failure', assignedToAdminId: null }
      ]);
      vi.spyOn(AppDataSource, 'getRepository').mockReturnValue({ find: mockFind } as any);

      const req = { body: { query: 'Show unresolved tickets' } };
      await queryAiCopilot(req, mockRes, mockNext);

      expect(mockFind).toHaveBeenCalled();
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
      status: 200,
        data: expect.objectContaining({
          answer: expect.stringContaining('support tickets'),
          list: expect.arrayContaining([expect.stringContaining('[HIGH] Login Failure')])
        })
      }));
    });

    it('should query incidents when "incident" is in the phrase', async () => {
      const mockFind = vi.fn().mockResolvedValue([
        { id: '1', severity: 'P1', title: 'SOS Triggered in Delhi', status: 'open' }
      ]);
      vi.spyOn(AppDataSource, 'getRepository').mockReturnValue({ find: mockFind } as any);

      const req = { body: { query: 'Show active incidents' } };
      await queryAiCopilot(req, mockRes, mockNext);

      expect(mockFind).toHaveBeenCalled();
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
      status: 200,
        data: expect.objectContaining({
          answer: expect.stringContaining('critical incidents'),
          list: expect.arrayContaining([expect.stringContaining('[P1] SOS Triggered in Delhi')])
        })
      }));
    });

    it('should query anomalies when "anomaly" is in the phrase', async () => {
      const mockFind = vi.fn().mockResolvedValue([
        { id: '1', severity: 'critical', alertType: 'speed_anomaly', sessionId: 's123' }
      ]);
      vi.spyOn(AppDataSource, 'getRepository').mockReturnValue({ find: mockFind } as any);

      const req = { body: { query: 'show anomalies' } };
      await queryAiCopilot(req, mockRes, mockNext);

      expect(mockFind).toHaveBeenCalled();
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
      status: 200,
        data: expect.objectContaining({
          answer: expect.stringContaining('untriaged anomalies'),
          list: expect.arrayContaining([expect.stringContaining('[CRITICAL] speed_anomaly')])
        })
      }));
    });

    it('should return a fallback message for unrecognized search phrases', async () => {
      const req = { body: { query: 'Hello testing' } };
      await queryAiCopilot(req, mockRes, mockNext);

      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
      status: 200,
        data: expect.objectContaining({
          answer: expect.stringContaining('could not find any active items matching "Hello testing"'),
          list: []
        })
      }));
    });
  });

  describe('Data Explorer SQL Security Shield Tests', () => {
    let mockRes: any;
    let mockNext: any;

    beforeEach(() => {
      mockRes = {
        json: vi.fn()
      };
      mockNext = vi.fn();
      vi.clearAllMocks();
    });

    it('should reject unauthorized entities (SQL injection prevention)', async () => {
      const req = {
        body: {
          entity: 'SecretAdminCredentialsTable',
          filters: [],
          limit: 10
        }
      };

      await executeExplorerQuery(req, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({
        status: 400,
        message: expect.stringContaining('Unauthorized explorer query entity')
      }));
      expect(mockRes.json).not.toHaveBeenCalled();
    });

    it('should compile and allow authorized queries (e.g. User)', async () => {
      const mockGetMany = vi.fn().mockResolvedValue([{ id: '1', name: 'John Doe' }]);
      const mockAndWhere = vi.fn().mockReturnThis();
      const mockSelect = vi.fn().mockReturnThis();
      const mockTake = vi.fn().mockReturnThis();
      
      const mockQueryBuilder = {
        andWhere: mockAndWhere,
        select: mockSelect,
        take: mockTake,
        getMany: mockGetMany
      };

      const mockGetRepository = vi.fn().mockImplementation((entity) => {
        if (typeof entity === 'function' && entity.name === 'AuditLog') {
          return {
            create: vi.fn(x => x),
            save: vi.fn().mockResolvedValue({})
          };
        }
        return {
          createQueryBuilder: vi.fn().mockReturnValue(mockQueryBuilder),
          metadata: {
            columns: [
              { propertyName: 'id' },
              { propertyName: 'name' },
              { propertyName: 'isSuspended' }
            ]
          }
        };
      });
      vi.spyOn(AppDataSource, 'getRepository').mockImplementation(mockGetRepository);

      const req = {
        body: {
          entity: 'User',
          columns: ['id', 'name'],
          filters: [{ field: 'isSuspended', operator: 'equals', value: false }],
          limit: 10
        },
        admin: { id: 'admin1' }
      };

      await executeExplorerQuery(req, mockRes, mockNext);

      expect(mockGetRepository).toHaveBeenCalledWith('User');
      expect(mockSelect).toHaveBeenCalledWith(['e.id', 'e.name']);
      expect(mockAndWhere).toHaveBeenCalledWith('e.isSuspended = :param_0', { param_0: false });
      expect(mockTake).toHaveBeenCalledWith(10);
      expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
      status: 201,
        data: [{ id: '1', name: 'John Doe' }]
      }));
    });

    it('should reject fields that are not part of the selected entity schema', async () => {
      const mockQueryBuilder = {
        andWhere: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getMany: vi.fn().mockResolvedValue([])
      };
      vi.spyOn(AppDataSource, 'getRepository').mockReturnValue({
        createQueryBuilder: vi.fn().mockReturnValue(mockQueryBuilder),
        metadata: { columns: [{ propertyName: 'id' }, { propertyName: 'email' }] }
      } as any);

      await executeExplorerQuery({
        body: {
          entity: 'User',
          columns: ['id', 'email'],
          filters: [{ field: 'passwordHash', operator: 'contains', value: '%' }],
          limit: 10
        },
        admin: { id: 'admin1' }
      }, mockRes, mockNext);

      expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({
        status: 400,
        message: expect.stringContaining('Unauthorized explorer filter field')
      }));
      expect(mockQueryBuilder.andWhere).not.toHaveBeenCalled();
    });
  });

  describe('Impossible Travel Speed Heuristic Tests', () => {
    it('should allow normal travel speed (e.g. driving at 60 km/h)', () => {
      const ping1 = { lat: 12.9716, lng: 77.5946, time: new Date('2026-06-03T12:00:00Z') }; // Bangalore
      const ping2 = { lat: 13.0827, lng: 80.2707, time: new Date('2026-06-03T17:00:00Z') }; // Chennai (~290 km, 5 hours)
      
      const check = checkImpossibleTravel(ping1, ping2);
      expect(check.distanceKm).toBeGreaterThan(250);
      expect(check.speedKmh).toBeLessThan(100);
      expect(check.impossible).toBe(false);
    });

    it('should detect impossible speed (e.g. Bangalore to London in 30 minutes)', () => {
      const ping1 = { lat: 12.9716, lng: 77.5946, time: new Date('2026-06-03T12:00:00Z') }; // Bangalore
      const ping2 = { lat: 51.5074, lng: -0.1278, time: new Date('2026-06-03T12:30:00Z') }; // London (~8000 km, 30 min)
      
      const check = checkImpossibleTravel(ping1, ping2);
      expect(check.distanceKm).toBeGreaterThan(7000);
      expect(check.speedKmh).toBeGreaterThan(10000);
      expect(check.impossible).toBe(true);
    });

    it('should trigger anomaly flag for double ping at exact same time with separate coords', () => {
      const ping1 = { lat: 12.9716, lng: 77.5946, time: new Date('2026-06-03T12:00:00Z') };
      const ping2 = { lat: 13.0827, lng: 80.2707, time: new Date('2026-06-03T12:00:00Z') }; // Chennai at exact same time
      
      const check = checkImpossibleTravel(ping1, ping2);
      expect(check.impossible).toBe(true);
      expect(check.speedKmh).toBe(Infinity);
    });
  });
});
