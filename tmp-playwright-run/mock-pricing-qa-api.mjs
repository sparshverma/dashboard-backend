import http from "node:http";

const HOST = "127.0.0.1";
const PORT = 4000;

const plans = [
  {
    tier: "starter",
    label: "Starter",
    monthlyPriceUsd: 19,
    monthlyPriceLabel: "$19",
    summary: "For solo operators getting started with AI workflows.",
    bestFor: "solo operators and early-stage teams",
    features: ["AI recommendations", "10 invites", "10 team members"],
    limits: { inviteLimit: 10, memberLimit: 10 },
    trialDays: 7,
    checkoutConfigured: true,
  },
  {
    tier: "pro",
    label: "Pro",
    monthlyPriceUsd: 39,
    monthlyPriceLabel: "$39",
    summary: "For growing teams that need deeper analytics and plugin control.",
    bestFor: "cross-functional teams scaling operations",
    features: ["Everything in Starter", "Advanced analytics", "Plugin configuration"],
    badge: "Most popular",
    limits: { inviteLimit: 25, memberLimit: 25 },
    trialDays: 7,
    checkoutConfigured: true,
  },
  {
    tier: "enterprise",
    label: "Enterprise",
    monthlyPriceUsd: 99,
    monthlyPriceLabel: "$99",
    summary: "For larger organizations with advanced operations and exports.",
    bestFor: "organizations with advanced governance needs",
    features: ["Everything in Pro", "Analytics export", "Organization member management"],
    limits: { inviteLimit: 100, memberLimit: 100 },
    trialDays: 7,
    checkoutConfigured: false,
  },
];

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function setCors(req, res) {
  const origin = req.headers.origin;
  if (origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-tenant-id");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }
  if (!chunks.length) {
    return {};
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

const server = http.createServer(async (req, res) => {
  setCors(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/api/auth/me") {
    sendJson(res, 200, {
      sub: "qa-owner@example.com",
      email: "qa-owner@example.com",
      fullName: "QA Owner",
      tenantId: "qa-tenant",
      role: "owner",
      tokenType: "access",
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/auth/refresh") {
    sendJson(res, 200, {
      accessToken: "mock-access-token",
      refreshToken: "mock-refresh-token",
      tokenType: "Bearer",
      email: "qa-owner@example.com",
      fullName: "QA Owner",
      tenantId: "qa-tenant",
      role: "owner",
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/billing/status") {
    sendJson(res, 200, {
      tier: "free",
      active: false,
      status: "none",
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/api/billing/plans") {
    sendJson(res, 200, {
      trialDays: 7,
      currency: "USD",
      cadence: "month",
      plans,
    });
    return;
  }

  if (req.method === "POST" && url.pathname === "/api/billing/checkout") {
    const body = await readBody(req);
    const tier = typeof body?.tier === "string" ? body.tier : "starter";
    sendJson(res, 201, {
      id: `cs_mock_${tier}`,
      url: `https://checkout.stripe.com/mock/session/${tier}`,
    });
    return;
  }

  sendJson(res, 404, {
    message: `Not found: ${req.method} ${url.pathname}`,
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Mock pricing QA API listening on http://${HOST}:${PORT}`);
});
