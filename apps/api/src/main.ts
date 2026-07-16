import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NextFunction, Request, Response } from "express";
import * as express from "express";
import * as path from "path";
import { AppModule } from "./app.module";
import { PrismaService } from "./prisma/prisma.service";
import { AnalyticsResilienceFilter } from "./common/analytics-resilience.filter";

const REQUIRED_SCHEMA_COLUMNS: Record<string, string[]> = {
  Applicant: ["appliedAt"],
  SalesRecord: ["id"],
  SalesRecordAggregate: ["id"],
};

type SchemaColumnRow = {
  table_name: string;
  column_name: string;
};

async function assertSchemaCompatibility(prisma: PrismaService) {
  const rows = await prisma.$queryRaw<SchemaColumnRow[]>`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND (
        (table_name = 'Applicant' AND column_name IN ('appliedAt'))
        OR (table_name = 'SalesRecord' AND column_name IN ('id'))
        OR (table_name = 'SalesRecordAggregate' AND column_name IN ('id'))
      )
  `;

  const available = new Set(rows.map((row) => `${row.table_name}.${row.column_name}`));
  const missing = Object.entries(REQUIRED_SCHEMA_COLUMNS).flatMap(([tableName, columns]) =>
    columns
      .filter((columnName) => !available.has(`${tableName}.${columnName}`))
      .map((columnName) => `${tableName}.${columnName}`),
  );

  if (missing.length > 0) {
    console.warn(
      `[Schema] WARNING: Missing expected columns: ${missing.join(", ")}. ` +
      "Run 'prisma migrate deploy' to apply pending migrations. " +
      "Analytics endpoints may return degraded data until the migration completes.",
    );
  }
}

// ── Tier-4: Startup integration-readiness check ───────────────────────────
// Synthesised from agency-agent playbooks:
//   engineering-devops-automator: "Required secrets must be validated at boot, not at first request."
//   engineering-sre: "Log degraded integrations at startup so ops can see which features are live."
//
// Does NOT exit on missing optional secrets — degrades gracefully.
// DOES log a clear table so container start-up logs are self-diagnosing.

const REQUIRED_SECRETS = ["DATABASE_URL", "JWT_SECRET"] as const;

const OPTIONAL_INTEGRATIONS: Array<{ env: string; description: string }> = [
  { env: "GOOGLE_SERVICE_ACCOUNT_JSON", description: "Private Google Sheets sync (falls back to public CSV)" },
  { env: "DIRECT_URL", description: "Prisma direct DB connection for migrations (falls back to DATABASE_URL)" },
  { env: "STRIPE_SECRET_KEY", description: "Stripe billing webhooks" },
  { env: "STRIPE_WEBHOOK_SECRET", description: "Stripe webhook signature verification" },
  { env: "OPENAI_API_KEY", description: "OpenAI / AI recommendations" },
  { env: "FRONTEND_URL", description: "Extra allowed CORS origins" },
];

function logIntegrationReadiness() {
  const missing = REQUIRED_SECRETS.filter((key) => !process.env[key]);

  const optionalRows = OPTIONAL_INTEGRATIONS.map((item) => ({
    env: item.env,
    status: process.env[item.env] ? "✓ configured" : "✗ missing (degraded)",
    description: item.description,
  }));

  if (missing.length > 0) {
    console.error(
      `[Startup] FATAL: Required environment variables are not set: ${missing.join(", ")}. ` +
      "The API may fail to start or authenticate requests.",
    );
  }

  const rows = [
    ...REQUIRED_SECRETS.map((key) => ({
      env: key,
      status: process.env[key] ? "✓ set" : "✗ MISSING (required)",
      description: "Required",
    })),
    ...optionalRows,
  ];

  const envWidth = Math.max(...rows.map((r) => r.env.length), 3);
  const statusWidth = Math.max(...rows.map((r) => r.status.length), 6);
  const line = `${"─".repeat(envWidth + 2)}┼${"─".repeat(statusWidth + 2)}┼${"─".repeat(42)}`;

  console.log("[Startup] Integration readiness:");
  console.log(` ${"ENV".padEnd(envWidth)} │ ${"STATUS".padEnd(statusWidth)} │ NOTE`);
  console.log(` ${line}`);
  for (const row of rows) {
    console.log(` ${row.env.padEnd(envWidth)} │ ${row.status.padEnd(statusWidth)} │ ${row.description}`);
  }
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false });

  app.use(
    express.json({
      limit: "10mb",
      verify: (req: any, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  app.use(
    express.urlencoded({
      limit: "10mb",
      extended: true,
      verify: (req: any, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );

  app.enableShutdownHooks();

  logIntegrationReadiness();

  const prisma = app.get(PrismaService);
  try {
    await prisma.$queryRaw`SELECT 1`;
    await prisma.$executeRawUnsafe(`
      ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "profilePhoto" TEXT
    `);
    console.log('[Schema] User.profilePhoto column verified/added successfully.');
    await assertSchemaCompatibility(prisma);
  } catch (error) {
    console.warn(
      "[Schema] Startup schema check could not complete. Analytics endpoints will return degraded responses if the database is unavailable.",
      error,
    );
  }

  app.setGlobalPrefix("api");

  const defaultOrigins = [
    "https://app.zitboard.dev",
    "https://www.zitboard.dev",
    "https://zitboard.dev",
    "https://zitboard.vercel.app",
    "https://www.zitboard.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "https://api.jollyfield-1a95ff5f.centralindia.azurecontainerapps.io",
  ];
  const configuredOrigins = (process.env.FRONTEND_URL || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const allowedOrigins = Array.from(new Set([...defaultOrigins, ...configuredOrigins]));

  const dynamicOriginMatchers: RegExp[] = [
    /^https:\/\/([a-z0-9-]+\.)*zitboard\.dev$/i,
    /^https:\/\/[a-z0-9-]+\.vercel\.app$/i,
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
  ];

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      if (allowedOrigins.includes(origin) || dynamicOriginMatchers.some((re) => re.test(origin))) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: origin not allowed: ${origin}`));
      }
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-tenant-id", "x-role"],
    exposedHeaders: ["Set-Cookie"],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Analytics, hiring, sales and plugin-refresh routes must never return raw 5xx
  // pages. The resilience filter converts uncaught failures (including those
  // thrown by guards / interceptors / pipes) into typed JSON envelopes so the
  // dashboard can render warnings inline instead of a hard error card.
  app.useGlobalFilters(new AnalyticsResilienceFilter());

  const expressApp = app.getHttpAdapter().getInstance();
  expressApp.use("/uploads", express.static(path.join(process.cwd(), "storage")));
  expressApp.set("trust proxy", 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const isProd = process.env.NODE_ENV === "production";
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "");
    const proto = forwardedProto.split(",")[0].trim().toLowerCase() || String(req.protocol || "http").toLowerCase();
    const isHttps = proto === "https" || req.secure;

    if (isProd && !isHttps) {
      res.status(426).json({ message: "HTTPS is required" });
      return;
    }

    // Minimal secure defaults without adding another middleware dependency.
    if (isProd) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "DENY");
    }

    next();
  });

  const config = new DocumentBuilder()
    .setTitle("Dashboard API")
    .setDescription("Multi-tenant SaaS API for sales, hiring, AI, and billing")
    .setVersion("0.1.0")
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup("api/docs", app, document);

  const port = Number(process.env.PORT || process.env.APP_PORT || 4000);
  await app.listen(port, "0.0.0.0");
}

bootstrap();
