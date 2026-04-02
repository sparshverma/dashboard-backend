import { TasksService } from "./tasks.service";

describe("TasksService", () => {
  const prismaMock = {
    task: {
      findMany: jest.fn(),
      create: jest.fn(),
      updateMany: jest.fn(),
      findFirst: jest.fn(),
    },
  };

  const service = new TasksService(prismaMock as never);

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("lists only tenant-scoped tasks", async () => {
    prismaMock.task.findMany.mockResolvedValue([{ id: "t1", tenantId: "tenant-a" }]);
    const result = await service.list("tenant-a");
    expect(prismaMock.task.findMany).toHaveBeenCalledWith({
      where: { tenantId: "tenant-a" },
      orderBy: { createdAt: "desc" },
    });
    expect(result).toHaveLength(1);
  });

  it("updates and returns task within tenant scope", async () => {
    prismaMock.task.findFirst.mockResolvedValue({ id: "task-1", tenantId: "tenant-a", done: true });

    const result = await service.toggle("tenant-a", "task-1", true);
    expect(prismaMock.task.updateMany).toHaveBeenCalledWith({
      where: { id: "task-1", tenantId: "tenant-a" },
      data: { done: true },
    });
    expect(result).not.toBeNull();
    if (!result) {
      throw new Error("Expected tenant-scoped task result");
    }
    expect(result.done).toBe(true);
  });
});
