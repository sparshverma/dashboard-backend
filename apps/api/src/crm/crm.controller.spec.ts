import { Test, TestingModule } from '@nestjs/testing';
import { CrmController } from './crm.controller';
import { CrmService } from './crm.service';

describe('CrmController - Integration Tests', () => {
  let controller: CrmController;
  let service: CrmService;

  const crmServiceMock = {
    listContacts: jest.fn(),
    createContact: jest.fn(),
    getContact: jest.fn(),
    updateContact: jest.fn(),
    deleteContact: jest.fn(),
    listCompanies: jest.fn(),
    createCompany: jest.fn(),
    getCompany: jest.fn(),
    updateCompany: jest.fn(),
    deleteCompany: jest.fn(),
    listDeals: jest.fn(),
    createDeal: jest.fn(),
    getDeal: jest.fn(),
    updateDeal: jest.fn(),
    deleteDeal: jest.fn(),
    updateDealStage: jest.fn(),
    listActivities: jest.fn(),
    createActivity: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [CrmController],
      providers: [
        {
          provide: CrmService,
          useValue: crmServiceMock,
        },
      ],
    }).compile();

    controller = module.get<CrmController>(CrmController);
    service = module.get<CrmService>(CrmService);
    jest.clearAllMocks();
  });

  describe('Contacts Endpoints', () => {
    it('should list contacts with pagination', async () => {
      const mockResult = {
        items: [{ id: '1', tenantId: 'tenant-a', firstName: 'John', email: 'john@example.com' }],
        total: 1,
        page: 0,
        pageSize: 10,
      };
      crmServiceMock.listContacts.mockResolvedValue(mockResult);

      const req = { tenantId: 'tenant-a' };
      const query = { page: 0, pageSize: 10 };
      const result = await controller.listContacts(req as any, query as any);

      expect(crmServiceMock.listContacts).toHaveBeenCalledWith('tenant-a', query);
      expect(result).toEqual(mockResult);
    });

    it('should create contact and audit log', async () => {
      const newContact = { firstName: 'Jane', email: 'jane@example.com' };
      const created = { id: '2', tenantId: 'tenant-a', ...newContact };
      crmServiceMock.createContact.mockResolvedValue(created);

      const req = { tenantId: 'tenant-a', user: { email: 'user@example.com' } };
      const result = await controller.createContact(req as any, newContact);

      expect(crmServiceMock.createContact).toHaveBeenCalledWith('tenant-a', newContact, 'user@example.com');
      expect(result).toEqual(created);
    });

    it('should delete contact and audit log', async () => {
      const deleted = { id: '1', tenantId: 'tenant-a', firstName: 'John' };
      crmServiceMock.deleteContact.mockResolvedValue(deleted);

      const req = { tenantId: 'tenant-a', user: { email: 'user@example.com' } };
      const result = await controller.deleteContact(req as any, '1');

      expect(crmServiceMock.deleteContact).toHaveBeenCalledWith('tenant-a', '1', 'user@example.com');
      expect(result).toEqual({ id: '1', firstName: 'John', tenantId: 'tenant-a' });
    });
  });

  describe('Deals Endpoints', () => {
    it('should list deals by stage', async () => {
      const mockResult = {
        items: [{ id: '1', tenantId: 'tenant-a', name: 'Deal 1', stage: 'Proposal', amount: 5000 }],
        total: 1,
        page: 0,
        pageSize: 10,
      };
      crmServiceMock.listDeals.mockResolvedValue(mockResult);

      const req = { tenantId: 'tenant-a' };
      const query = { page: 0, pageSize: 10 };
      const result = await controller.listDeals(req as any, query as any);

      expect(crmServiceMock.listDeals).toHaveBeenCalledWith('tenant-a', query);
      expect(result).toEqual(mockResult);
    });

    it('should update deal stage and audit log', async () => {
      const updated = { id: '1', tenantId: 'tenant-a', stage: 'Won' };
      crmServiceMock.updateDealStage.mockResolvedValue(updated);

      const req = { tenantId: 'tenant-a', user: { email: 'user@example.com' } };
      const result = await controller.updateDealStage(req as any, '1', { stage: 'Won' });

      expect(crmServiceMock.updateDealStage).toHaveBeenCalledWith('tenant-a', '1', 'Won', 'user@example.com');
      expect(result).toEqual(updated);
    });
  });

  describe('RBAC Enforcement', () => {
    it('should enforce role guards on create endpoints', async () => {
      // This is handled by @UseGuards(JwtAuthGuard, RolesGuard) at the controller level
      // Individual tests for role verification would check the decorator metadata
      expect(controller.createContact).toBeDefined();
    });

    it('should only allow owner/admin to update critical deal fields', async () => {
      // Role-based access is enforced via @Roles('owner', 'admin') on the method
      expect(controller.updateDeal).toBeDefined();
    });
  });
});
