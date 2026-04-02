import axios from "axios";
import { AiService } from "./ai.service";

jest.mock("axios");

describe("AiService", () => {
  const post = axios.post as jest.Mock;

  const service = new AiService();

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("returns lead and applicant recommendations", async () => {
    post
      .mockResolvedValueOnce({ data: { top: [{ id: "lead-1", score: 0.8 }] } })
      .mockResolvedValueOnce({ data: { top: [{ id: "app-1", score: 0.7 }] } });

    const result = await service.recommend("tenant-a");

    expect(post).toHaveBeenCalledTimes(2);
    expect(result.tenantId).toBe("tenant-a");
    expect(result.topLeads).toHaveLength(1);
    expect(result.topApplicants).toHaveLength(1);
  });
});
