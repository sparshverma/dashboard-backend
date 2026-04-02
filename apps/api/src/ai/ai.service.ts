import { Injectable, Logger } from "@nestjs/common";
import axios from "axios";

@Injectable()
export class AiService {
  private readonly mlBaseUrl = process.env.ML_SERVICE_URL || "http://localhost:8000";
  private readonly logger = new Logger(AiService.name);

  async recommend(tenantId: string) {
    const [leadScores, applicantScores] = await Promise.all([
      axios.post(`${this.mlBaseUrl}/score/leads`, { tenantId }),
      axios.post(`${this.mlBaseUrl}/score/applicants`, { tenantId }),
    ]);

    return {
      tenantId,
      topLeads: leadScores.data.top,
      topApplicants: applicantScores.data.top,
      models: {
        leads: leadScores.data.modelVersion ?? "heuristic",
        applicants: applicantScores.data.modelVersion ?? "heuristic",
      },
    };
  }

  async train(tenantId: string, dataType: "leads" | "applicants", features: number[][], labels: number[], featureNames?: string[]) {
    const res = await axios.post(`${this.mlBaseUrl}/train`, {
      tenantId,
      dataType,
      features,
      labels,
      featureNames,
    });
    return res.data;
  }

  async getModelInfo(tenantId: string, dataType: "leads" | "applicants") {
    try {
      const res = await axios.get(`${this.mlBaseUrl}/models/${tenantId}/${dataType}`);
      return res.data;
    } catch {
      return null;
    }
  }

  async rollbackModel(tenantId: string, dataType: "leads" | "applicants") {
    const res = await axios.post(`${this.mlBaseUrl}/models/${tenantId}/${dataType}/rollback`);
    return res.data;
  }
}
