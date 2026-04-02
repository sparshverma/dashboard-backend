import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import { IsBoolean, IsOptional, IsString } from "class-validator";
import { TenantRequest } from "../common/tenant-context";
import { TasksService } from "./tasks.service";
import { JwtAuthGuard } from "../common/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/roles.decorator";

class CreateTaskDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

class ToggleTaskDto {
  @IsBoolean()
  done!: boolean;
}

@Controller("tasks")
@UseGuards(JwtAuthGuard, RolesGuard)
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @Roles("owner", "admin", "member")
  list(@Req() req: TenantRequest) {
    return this.tasks.list(req.tenantId);
  }

  @Post()
  @Roles("owner", "admin", "member")
  create(@Req() req: TenantRequest, @Body() dto: CreateTaskDto) {
    return this.tasks.create(req.tenantId, dto.title, dto.description);
  }

  @Patch(":id")
  @Roles("owner", "admin", "member")
  toggle(@Req() req: TenantRequest, @Param("id") id: string, @Body() dto: ToggleTaskDto) {
    return this.tasks.toggle(req.tenantId, id, dto.done);
  }
}
