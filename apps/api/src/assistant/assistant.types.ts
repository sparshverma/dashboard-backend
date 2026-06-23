export type ToolName =
  | "query_sales_summary"
  | "query_sales_by_product"
  | "query_sales_by_channel"
  | "query_daily_sales"
  | "query_monthly_sales"
  | "query_hiring_summary"
  | "query_applicants"
  | "search_knowledge_base"
  | "query_integration_status";

export type ToolFilters = {
  dateFrom?: string;
  dateTo?: string;
  product?: string;
  channel?: string;
  stage?: string;
  source?: string;
  limit?: number;
  query?: string;
};

export type ChatMessageRole = "user" | "assistant";

export type ChatRequest = {
  sessionId: string;
  message: string;
};

export type ChatResponse = {
  sessionId: string;
  reply: string;
  model: string;
  toolsUsed: ToolName[];
};

export type SessionListItem = {
  sessionId: string;
  messageCount: number;
  lastMessage: string | null;
  createdAt: string;
};

export type OpenAiToolCall = {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
};

export type OpenAiMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OpenAiToolCall[];
  tool_call_id?: string;
};

export type OpenAiTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, { type: string; description: string }>;
      required: string[];
    };
  };
};
