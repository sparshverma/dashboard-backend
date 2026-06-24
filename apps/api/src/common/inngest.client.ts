import { Inngest, EventSchemas } from "inngest";

export type InngestEvents = {
  "ingest.raw": {
    data: {
      tenantId: string;
      source: string;
      storagePath: string;
      hash: string;
    };
  };
};

export const inngest = new Inngest({
  id: "zitboard-pipeline",
  schemas: new EventSchemas().fromRecord<InngestEvents>(),
  eventKey: process.env.INNGEST_EVENT_KEY || "local-dev-dummy-key",
});
