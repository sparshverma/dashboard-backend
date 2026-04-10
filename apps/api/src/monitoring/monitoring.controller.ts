import { Controller, Get, Header } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { collectDefaultMetrics, register } from "prom-client";

collectDefaultMetrics();

@Controller()
@SkipThrottle()
export class MonitoringController {
  @Get("health")
  health() {
    return { status: "ok" };
  }

  @Get("metrics")
  @Header("Content-Type", register.contentType)
  metrics() {
    return register.metrics();
  }
}
