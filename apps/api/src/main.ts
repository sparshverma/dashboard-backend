import { NestFactory } from "@nestjs/core";
import { ValidationPipe } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  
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
      const isDynamicOrigin = !!origin && dynamicOriginMatchers.some((matcher) => matcher.test(origin));
      if (!origin || allowedOrigins.includes(origin) || isDynamicOrigin) {
        callback(null, true);
        return;
      }

      callback(new Error(`Origin ${origin} is not allowed by CORS`), false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-tenant-id"],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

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
