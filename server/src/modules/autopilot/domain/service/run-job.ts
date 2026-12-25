import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { AutopilotRunRepo } from "@/modules/autopilot/domain/port/autopilot-run-repo";
import type { Clock } from "@/modules/shared/domain/port/clock";
import { LeaseLost } from "./lease-lost";

/** A run while one step works on it. What a step has paid for is saved at once, so an error later never pays twice. */
export class RunJob {
  constructor(
    private current: AutopilotRun,
    private autopilotRunRepo: AutopilotRunRepo,
    private clock: Clock,
  ) {}

  get run(): AutopilotRun {
    return this.current;
  }

  async keep(patch: Partial<AutopilotRun>): Promise<void> {
    const next: AutopilotRun = { ...this.current, ...patch, updatedAt: this.clock.now() };
    if (!(await this.autopilotRunRepo.save(this.current, next))) throw new LeaseLost();
    this.current = next;
  }
}
