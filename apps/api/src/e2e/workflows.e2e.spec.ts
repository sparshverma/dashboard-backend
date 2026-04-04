import * as request from "supertest";

const LIVE_URL = process.env.API_URL || "https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io";

describe("Core workflows (e2e - Live Environment)", () => {
  it("covers signup, plugins, billing, and dashboard request chain against live deployment", async () => {
    // Generate isolated test tenant for concurrency safety
    const uniqueId = Math.random().toString(36).substring(7);
    const testTenant = `tenant-e2e-${uniqueId}`;
    const testEmail = `owner_${uniqueId}@example.com`;

    const login = await request(LIVE_URL)
      .post("/auth/dev-login")
      .send({
        email: testEmail,
        fullName: "Owner E2E",
        tenantId: testTenant,
        role: "owner",
      })
      .expect(201);

    const token = login.body.accessToken as string;

    await request(LIVE_URL)
      .get("/plugins")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(LIVE_URL)
      .post("/billing/checkout")
      .set("authorization", `Bearer ${token}`)
      .send({ priceId: "price_pro", customerEmail: testEmail })
      .expect(201);

    await request(LIVE_URL)
      .get("/sales/trends")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(LIVE_URL)
      .get("/hiring/funnel")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    await request(LIVE_URL)
      .get("/ai/recommendations")
      .set("authorization", `Bearer ${token}`)
      .expect(200);

    // Negative validation scenario - Check 401 response for bad token
    await request(LIVE_URL)
      .get("/ai/recommendations")
      .set("authorization", `Bearer BAD_TOKEN_STRING`)
      .expect(401);
  });
});
