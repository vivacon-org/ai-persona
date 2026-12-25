import type { Container } from "@/app/container";
import { errorMessage } from "@/modules/shared/domain/util/error-message";

/** Works on Autopilot posts in the background: personas side by side, the posts of one persona one after another. */
export class AutopilotRunner {
  private readonly working: Map<string, Promise<void>> = new Map();
  /** Posts that wait for their turn. A click may ask for them again: once is enough. */
  private readonly waiting: Set<string> = new Set();

  /** Resolves when these runs have nothing left to do now. Never rejects. */
  start(container: Container, runIds: readonly string[]): Promise<void> {
    const { personaId, autopilotMakerService, log } = container;
    const added: string[] = runIds.filter((runId) => !this.waiting.has(runId));
    for (const runId of added) this.waiting.add(runId);
    const before: Promise<void> = this.working.get(personaId) ?? Promise.resolve();
    const work: Promise<void> = before
      .then(async () => {
        for (const runId of added) {
          this.waiting.delete(runId); // from here on a click counts again: the step may have stopped with an error
          await autopilotMakerService.finish(runId, log);
        }
      })
      .catch((error: unknown) => log.error(`Autopilot: ${errorMessage(error)}`))
      .finally(() => {
        for (const runId of added) this.waiting.delete(runId);
        if (this.working.get(personaId) === work) this.working.delete(personaId);
      });
    this.working.set(personaId, work);
    return work;
  }

  /** Posts being worked on, for a clean shutdown. */
  inFlight(): Promise<void>[] {
    return [...this.working.values()];
  }
}
