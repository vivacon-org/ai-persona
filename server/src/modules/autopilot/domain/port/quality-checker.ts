import type { QualityQuestion } from "@/modules/autopilot/domain/valueobject/quality-question";
import type { QualityReport } from "@/modules/autopilot/domain/valueobject/quality-report";

/** Looks at a finished picture or clip the way a strict photo editor would. */
export interface QualityChecker {
  check(question: QualityQuestion): Promise<QualityReport>;
}
