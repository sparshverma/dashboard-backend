import * as request from "supertest";

const LIVE_URL = process.env.API_URL || "https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";

jest.setTimeout(120000);

describe("Core workflows (e2e - Live Environment)", () => {
  it("covers signup, plugins, billing, and dashboard request chain against live deployment", async () => {
    // Generate isolated test tenant for concurrency safety
    const uniqueId = Math.random().toString(36).substring(7);
    const testTenant = `tenant-e2e-${uniqueId}`;
    const testEmail = `owner_${uniqueId}@example.com`;

    const login = await request(LIVE_URL)
      .post("/api/auth/dev-login")
      .send({
        email: testEmail,
        fullName: "Owner E2E",
        tenantId: testTenant,
        role: "owner",
      })
      .expect(201);

    const token = login.body.accessToken as string;

    await request(LIVE_URL)
      .get("/api/plugins")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    const billingStatus = await request(LIVE_URL)
      .get("/api/billing/status")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    expect(billingStatus.body.tier).toBeDefined();

    const entitlements = await request(LIVE_URL)
      .get("/api/billing/entitlements")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    expect(Array.isArray(entitlements.body.features)).toBe(true);

    await request(LIVE_URL)
      .get("/api/sales/trends")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(LIVE_URL)
      .get("/api/hiring/funnel")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(LIVE_URL)
      .get("/api/ai/models/leads")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    // Negative validation scenario - Check 401 response for bad token
    await request(LIVE_URL)
      .get("/api/ai/models/leads")
      .set("authorization", `Bearer BAD_TOKEN_STRING`)
      .expect(401);
  });

  it("onboards a new user with both plugins and exercises sales and hiring flows", async () => {
    const uniqueId = Math.random().toString(36).substring(7);
    const testTenant = `tenant-both-${uniqueId}`;
    const testEmail = `owner_both_${uniqueId}@example.com`;

    const login = await request(LIVE_URL)
      .post("/api/auth/dev-login")
      .send({
        email: testEmail,
        fullName: "Both Plugins Owner",
        tenantId: testTenant,
        role: "owner",
      })
      .expect(201);

    const token = login.body.accessToken as string;
    const auth = { authorization: `Bearer ${token}` };

    const started = await request(LIVE_URL)
      .post("/api/onboarding/start")
      .set(auth)
      .send({ pluginScope: "both" })
      .expect(201);

    expect(started.body.pluginScope).toBe("both");
    expect(started.body.status).toBe("in_progress");
    expect(Array.isArray(started.body.steps)).toBe(true);

    await request(LIVE_URL)
      .patch("/api/onboarding/step")
      .set(auth)
      .send({
        stepKey: "common-workspace",
        payload: {
          organizationName: `Acme ${uniqueId}`,
          timezone: "UTC",
        },
      })
      .expect(200);

    await request(LIVE_URL)
      .patch("/api/onboarding/step")
      .set(auth)
      .send({
        stepKey: "common-crm",
        payload: {
          dedupKey: "externalId",
        },
      })
      .expect(200);

    await request(LIVE_URL)
      .patch("/api/onboarding/step")
      .set(auth)
      .send({
        stepKey: "sales-required",
        payload: {
          source: "crm",
          externalId: "sales-record-id-1",
          companyName: "Northwind",
          valueEstimate: 6400,
          status: "qualified",
        },
      })
      .expect(200);

    await request(LIVE_URL)
      .patch("/api/onboarding/step")
      .set(auth)
      .send({
        stepKey: "hiring-required",
        payload: {
          source: "google-form",
          externalId: "applicant-id-1",
          stage: "screening",
          syncMode: "upload",
          uploadFileName: "candidates.csv",
        },
      })
      .expect(200);

    await request(LIVE_URL)
      .post("/api/onboarding/complete")
      .set(auth)
      .expect(201);

    const finalStatus = await request(LIVE_URL)
      .get("/api/onboarding/status")
      .set(auth)
      .expect(200);

    expect(finalStatus.body.status).toBe("completed");
    expect(finalStatus.body.pluginScope).toBe("both");

    const salesTrends = await request(LIVE_URL)
      .get("/api/sales/trends")
      .set(auth)
      .expect(200);

    expect(typeof salesTrends.body.totalLeads).toBe("number");
    expect(salesTrends.body.pipelineValue).toBeGreaterThanOrEqual(0);

    await request(LIVE_URL)
      .get("/api/sales/top")
      .set(auth)
      .expect(200);

    const hiringFunnel = await request(LIVE_URL)
      .get("/api/hiring/funnel")
      .set(auth)
      .expect(200);

    expect(typeof hiringFunnel.body.totalApplicants).toBe("number");
    expect(hiringFunnel.body.stageCounts).toBeDefined();

    await request(LIVE_URL)
      .get("/api/hiring/top")
      .set(auth)
      .expect(200);
  });
});
