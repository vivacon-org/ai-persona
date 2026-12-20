import type { MetricsRow } from "@/modules/publishing/domain/valueobject/metrics-row";

export interface MetricsRepo {
  add(row: MetricsRow): Promise<void>;
  list(): Promise<MetricsRow[]>;
}
