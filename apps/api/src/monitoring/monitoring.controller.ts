import { Controller, Get, Header } from "@nestjs/common";
import { collectDefaultMetrics, register } from "prom-client";

collectDefaultMetrics();

@Controller()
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
