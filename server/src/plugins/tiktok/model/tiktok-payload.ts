import type { JsonObject } from "@/modules/shared/domain/valueobject/json-value";

export type TiktokPayload = JsonObject & {
  data?: JsonObject;
  error?: { code?: string; message?: string; log_id?: string };
};

export type TiktokProfile = {
  id: string;
  name: string;
};
