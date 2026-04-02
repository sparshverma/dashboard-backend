export type TenantScoped = {
  tenantId: string;
};

export type TaskItem = TenantScoped & {
  id: string;
  title: string;
  description?: string;
  done: boolean;
  assigneeUserId?: string;
  createdAt: string;
  updatedAt: string;
};

export type SalesLead = TenantScoped & {
  id: string;
  source: string;
  externalId: string;
  companyName: string;
  valueEstimate: number;
  status: "new" | "contacted" | "qualified" | "won" | "lost";
  score?: number;
  createdAt: string;
};

export type Applicant = TenantScoped & {
  id: string;
  source: string;
  externalId: string;
  fullName: string;
  email: string;
  stage: "applied" | "screening" | "interview" | "offer" | "hired" | "rejected";
  score?: number;
  createdAt: string;
};

export type RecommendationResponse = {
  topLeads: Array<{ id: string; score: number; reason: string }>;
  topApplicants: Array<{ id: string; score: number; reason: string }>;
};
