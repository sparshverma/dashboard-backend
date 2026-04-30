import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NextFunction, Request, Response } from "express";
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

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  
  const prisma = app.get(PrismaService);
  try {
    await prisma.$queryRaw`SELECT 1`;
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
    origin: true,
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
