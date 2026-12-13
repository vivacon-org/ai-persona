import type { MetricsRow } from "../valueobject/metrics-row";

export interface MetricsRepo {
  add(row: MetricsRow): Promise<void>;
  list(): Promise<MetricsRow[]>;
}
