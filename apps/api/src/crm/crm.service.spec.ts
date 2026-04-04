import { Test, TestingModule } from '@nestjs/testing';
import { CrmService } from './crm.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

describe('CrmService - Unit Tests', () => {
  let service: CrmService;
  const prismaMock = {
    $transaction: jest.fn().mockImplementation((args) => Promise.all(args)),
    crmContact: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    crmCompany: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    crmDeal: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    crmActivity: {
      findMany: jest.fn(),
      create: jest.fn(),
    },
  };

  const auditMock = {
    log: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CrmService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: AuditService,
          useValue: auditMock,
        },
      ],
    }).compile();

    service = module.get<CrmService>(CrmService);
    jest.clearAllMocks();
  });

  describe('Contacts', () => {
    it('should list contacts scoped by tenant', async () => {
      const mockContacts = [
        { id: '1', tenantId: 'tenant-a', firstName: 'John', lastName: 'Doe', email: 'john@example.com' },
      ];
      prismaMock.crmContact.findMany.mockResolvedValue(mockContacts);
      prismaMock.crmContact.count.mockResolvedValue(1);

      const result = await service.listContacts('tenant-a', { page: 1, pageSize: 10 });

      expect(prismaMock.crmContact.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-a' },
        skip: 0,
        take: 10,
        orderBy: { createdAt: "desc" },
        include: { company: true }
      });
      expect(result.items).toEqual(mockContacts);
    });

    it('should prevent cross-tenant contact access', async () => {
      prismaMock.crmContact.findFirst.mockResolvedValue(null);

      await expect(service.updateContact('tenant-a', 'contact-999', {})).rejects.toThrow('Contact not found');
    });

    it('should create contact with tenant scoping', async () => {
      const newContact = { firstName: 'Jane', lastName: 'Smith', email: 'jane@example.com' };
      const createdContact = { id: '2', tenantId: 'tenant-a', ...newContact };
      prismaMock.crmContact.create.mockResolvedValue(createdContact);

      const result = await service.createContact('tenant-a', newContact);

      expect(prismaMock.crmContact.create).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-a',
          ...newContact,
        },
      });
      expect(result).toEqual(createdContact);
    });
  });

  describe('Deals', () => {
    it('should list deals scoped by tenant', async () => {
      const mockDeals = [
        { id: '1', tenantId: 'tenant-a', name: 'Deal 1', stage: 'Lead', amount: 5000 },
      ];
      prismaMock.crmDeal.findMany.mockResolvedValue(mockDeals);
      prismaMock.crmDeal.count.mockResolvedValue(1);

      const result = await service.listDeals('tenant-a', { page: 1, pageSize: 10 });

      expect(prismaMock.crmDeal.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-a' },
        skip: 0,
        take: 10,
        orderBy: { createdAt: "desc" },
        include: { company: true, contact: true }
      });
      expect(result.items).toEqual(mockDeals);
    });

    it('should update deal stage via updateDealStage', async () => {
      const existingDeal = { id: 'deal-1', tenantId: 'tenant-a', name: 'Deal 1', stage: 'Lead' };
      prismaMock.crmDeal.findUnique.mockResolvedValue(existingDeal);
      prismaMock.crmDeal.update.mockResolvedValue({ ...existingDeal, stage: 'Proposal' });

      const result = await service.updateDealStage('tenant-a', 'deal-1', 'Proposal');

      expect(prismaMock.crmDeal.findUnique).toHaveBeenCalledWith({ where: { id: 'deal-1' } });
      expect(prismaMock.crmDeal.update).toHaveBeenCalled();
      expect(result.stage).toBe('Proposal');
    });
  });

  describe('Tenant Isolation', () => {
    it('should fail to update deal from different tenant', async () => {
      const dealFromOtherTenant = { id: 'deal-1', tenantId: 'tenant-b', stage: 'Lead' };
      prismaMock.crmDeal.findUnique.mockResolvedValue(dealFromOtherTenant);

      const result = await service.updateDealStage('tenant-a', 'deal-1', 'Proposal');

      expect(result).toBeNull();
    });

    it('should fail to delete contact from different tenant', async () => {
      const contactFromOtherTenant = { id: 'contact-1', tenantId: 'tenant-b' };
      prismaMock.crmContact.findUnique.mockResolvedValue(contactFromOtherTenant);

      const result = await service.deleteContact('tenant-a', 'contact-1');

      expect(result).toBeNull();
    });
  });
});
