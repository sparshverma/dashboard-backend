import type { OnboardingProvisioningService } from "./onboarding-provisioning.service";
import { OnboardingService } from "./onboarding.service";

describe("OnboardingService", () => {
  const findUnique = jest.fn();
  const upsert = jest.fn();
  const create = jest.fn();
  const update = jest.fn();
  const stepUpsert = jest.fn();

  const prismaMock = {
    onboardingSession: {
      findUnique,
      upsert,
      create,
      update,
    },
    onboardingStep: {
      upsert: stepUpsert,
    },
    membership: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
  };

  const provisioningMock = {
    provision: jest.fn(),
  };

  const mailMock = {
    sendOnboardingComplete: jest.fn().mockResolvedValue(undefined),
    sendLoginNotification: jest.fn().mockResolvedValue(undefined),
    sendLogoutNotification: jest.fn().mockResolvedValue(undefined),
  };

  const service = new OnboardingService(
    prismaMock as never,
    provisioningMock as unknown as OnboardingProvisioningService,
    mailMock as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns provisioning details after completion", async () => {
    const completedAt = new Date("2026-04-21T00:00:00.000Z");
    findUnique.mockResolvedValueOnce({
      id: "session-1",
      tenantId: "tenant-a",
      status: "in_progress",
      pluginScope: "both",
      currentStep: "review",
      answers: {},
      completedAt: null,
      stepResponses: [
        { stepKey: "plugin-selection" },
        { stepKey: "common-workspace" },
        { stepKey: "common-crm" },
        { stepKey: "sales-required" },
        { stepKey: "hiring-required" },
      ],
    });
    update.mockResolvedValue({
      id: "session-1",
      tenantId: "tenant-a",
      status: "completed",
      pluginScope: "both",
      currentStep: "completed",
      answers: {},
      completedAt,
      stepResponses: [],
    });
    provisioningMock.provision.mockResolvedValue({
      sales: { status: "succeeded", refreshed: 1, imported: 4, sourceKey: "google-sheets" },
      hiring: { status: "succeeded", refreshed: 1, imported: 3, sourceKey: "google-sheets" },
    });
    findUnique.mockResolvedValueOnce({
      id: "session-1",
      tenantId: "tenant-a",
      status: "completed",
      pluginScope: "both",
      currentStep: "completed",
      answers: {},
      completedAt,
      stepResponses: [],
    });

    const result = await service.complete("tenant-a");

    expect(provisioningMock.provision).toHaveBeenCalledWith("tenant-a", "both");
    expect(result).toEqual(expect.objectContaining({
      status: "completed",
      pluginScope: "both",
      provisioning: {
        sales: expect.objectContaining({ status: "succeeded", imported: 4 }),
        hiring: expect.objectContaining({ status: "succeeded", imported: 3 }),
      },
    }));
  });
});
