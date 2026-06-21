import { Test, TestingModule } from "@nestjs/testing";
import { IngestionGatewayController } from "./ingestion.gateway.controller";
import { StorageService } from "../common/storage.service";
import { DedupService } from "../common/dedup.service";
import { BadRequestException } from "@nestjs/common";

describe("IngestionGatewayController", () => {
  let controller: IngestionGatewayController;
  let mockStorageService: jest.Mocked<StorageService>;
  let mockDedupService: jest.Mocked<DedupService>;

  beforeEach(async () => {
    mockStorageService = {
      uploadBlob: jest.fn().mockResolvedValue("local://raw_ingestion_log/test.json"),
      readBlob: jest.fn(),
    } as any;

    mockDedupService = {
      isDuplicate: jest.fn().mockResolvedValue(false),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      controllers: [IngestionGatewayController],
      providers: [
        { provide: StorageService, useValue: mockStorageService },
        { provide: DedupService, useValue: mockDedupService },
      ],
    }).compile();

    controller = module.get<IngestionGatewayController>(IngestionGatewayController);
  });

  it("should be defined", () => {
    expect(controller).toBeDefined();
  });

  it("should throw BadRequestException if x-tenant-id is missing", async () => {
    await expect(
      controller.handleWebhook("salesforce", { Id: "123" }, undefined, undefined),
    ).rejects.toThrow(BadRequestException);
  });

  it("should accept unique payload and return accepted status", async () => {
    const result = (await controller.handleWebhook(
      "salesforce",
      { Id: "123", Name: "Jane Doe" },
      "test-tenant",
      undefined,
    )) as any;

    expect(result.status).toBe("accepted");
    expect(result.jobId).toBeDefined();
    expect(mockDedupService.isDuplicate).toHaveBeenCalled();
    expect(mockStorageService.uploadBlob).toHaveBeenCalled();
  });

  it("should ignore duplicate payload", async () => {
    mockDedupService.isDuplicate.mockResolvedValueOnce(true);

    const result = (await controller.handleWebhook(
      "salesforce",
      { Id: "123", Name: "Jane Doe" },
      "test-tenant",
      undefined,
    )) as any;

    expect(result.status).toBe("ignored");
    expect(mockStorageService.uploadBlob).not.toHaveBeenCalled();
  });
});
