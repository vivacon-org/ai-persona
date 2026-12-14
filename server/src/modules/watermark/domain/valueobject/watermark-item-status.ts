export enum WatermarkItemStatus {
  READY = "ready",
  QUEUED = "queued",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export function canStartWatermarkItem(status: `${WatermarkItemStatus}`): boolean {
  return (
    status === WatermarkItemStatus.READY ||
    status === WatermarkItemStatus.FAILED ||
    status === WatermarkItemStatus.CANCELLED
  );
}
