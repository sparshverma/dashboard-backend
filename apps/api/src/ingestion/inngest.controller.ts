import { Controller, All, Req, Res } from "@nestjs/common";
import { Request, Response } from "express";
import { serve } from "inngest/express";
import { inngest } from "../common/inngest.client";
import { cleanPipelineWorkflow } from "./inngest.workflow";

@Controller("api/inngest")
export class InngestController {
  private handler: any;

  constructor() {
    this.handler = serve({
      client: inngest,
      functions: [cleanPipelineWorkflow],
    });
  }

  @All()
  async handle(@Req() req: Request, @Res() res: Response) {
    return this.handler(req, res);
  }
}
