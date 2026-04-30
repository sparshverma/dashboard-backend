import { HttpException, HttpStatus } from "@nestjs/common";
import type { ArgumentsHost } from "@nestjs/common";
import { AnalyticsResilienceFilter } from "./analytics-resilience.filter";

type MockResponse = {
  status: jest.Mock;
  json: jest.Mock;
  setHeader: jest.Mock;
};

function buildHost(path: string): { host: ArgumentsHost; res: MockResponse } {
  const res: MockResponse = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
  };
  const req = { originalUrl: path, url: path, headers: {} };
  const host = {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ArgumentsHost;
  return { host, res };
}

describe("AnalyticsResilienceFilter", () => {
  let filter: AnalyticsResilienceFilter;

  beforeEach(() => {
    filter = new AnalyticsResilienceFilter();
    jest.spyOn(filter["logger"], "error").mockImplementation(() => undefined);
  });

  it("converts uncaught errors on resilient analytics paths to typed 200 envelopes", () => {
    const { host, res } = buildHost("/api/analytics/sales-trend");

    filter.catch(new Error("boom"), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(res.setHeader).toHaveBeenCalledWith("x-request-id", expect.any(String));
    const payload = res.json.mock.calls[0][0];
    expect(payload).toMatchObject({
      ok: false,
      partial: true,
      sourceKey: "sales-trend",
      errorCode: "DATA_UNAVAILABLE",
      message: "boom",
    });
    expect(typeof payload.requestId).toBe("string");
  });

  it("converts hiring analytics failures to typed envelopes with hiring-analytics sourceKey", () => {
    const { host, res } = buildHost("/api/hiring/analytics?dateFrom=2026-04-01");

    filter.catch(new Error("db timeout"), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      ok: false,
      partial: true,
      sourceKey: "hiring-analytics",
      errorCode: "DATA_UNAVAILABLE",
    });
  });

  it("converts plugin refresh failures to typed envelopes", () => {
    const { host, res } = buildHost("/api/plugins/analytics/refresh/sales");

    filter.catch(new Error("sync exploded"), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      ok: false,
      partial: true,
      sourceKey: "plugin-refresh-sales",
    });
  });

  it("passes 401 unauthorized through unchanged so the UI clears the session", () => {
    const { host, res } = buildHost("/api/analytics/sales-trend");

    filter.catch(new HttpException("Unauthorized", HttpStatus.UNAUTHORIZED), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.UNAUTHORIZED);
    const body = res.json.mock.calls[0][0];
    expect(body).toBeDefined();
    // Must NOT be wrapped in the partial envelope.
    expect(body).not.toHaveProperty("partial", true);
  });

  it("passes 403 forbidden through unchanged", () => {
    const { host, res } = buildHost("/api/analytics/sales-trend");

    filter.catch(new HttpException("Forbidden", HttpStatus.FORBIDDEN), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.FORBIDDEN);
  });

  it("passes 4xx validation errors through unchanged", () => {
    const { host, res } = buildHost("/api/analytics/sales-trend");

    filter.catch(new HttpException({ message: "bad request" }, HttpStatus.BAD_REQUEST), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
  });

  it("does not wrap non-resilient paths", () => {
    const { host, res } = buildHost("/api/auth/login");

    filter.catch(new Error("boom"), host);

    expect(res.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(res.json.mock.calls[0][0]).not.toHaveProperty("partial", true);
  });

  it("respects the inbound x-request-id header", () => {
    const { host, res } = buildHost("/api/analytics/recommendations");
    const req = (host.switchToHttp().getRequest() as { headers: Record<string, string> });
    req.headers["x-request-id"] = "trace-abc-123";

    filter.catch(new Error("boom"), host);

    expect(res.setHeader).toHaveBeenCalledWith("x-request-id", "trace-abc-123");
    expect(res.json.mock.calls[0][0].requestId).toBe("trace-abc-123");
  });
});
