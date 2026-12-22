import type { Container } from "@/app/container";
import type { FetchSummary } from "@/modules/trends";
import { TrendFetchRunner } from "./trend-fetch-runner";

type Entry = { service: Container["trendFetchService"]; runner: TrendFetchRunner };

/** One TrendFetchRunner per persona: personas fetch side by side, each at most one fetch at a time. */
export class PersonaFetchRunners {
  private readonly runners: Map<string, Entry> = new Map();

  /** The runner of this persona's container (a new one after the container was rebuilt, unless a fetch still runs). */
  for(container: Container): TrendFetchRunner {
    const entry: Entry | undefined = this.runners.get(container.personaId);
    if (entry && (entry.service === container.trendFetchService || entry.runner.running)) return entry.runner;
    const runner: TrendFetchRunner = new TrendFetchRunner(container.trendFetchService, container.log);
    this.runners.set(container.personaId, { service: container.trendFetchService, runner });
    return runner;
  }

  /** Fetches in flight, for a clean shutdown. */
  inFlight(): Promise<FetchSummary>[] {
    return [...this.runners.values()]
      .map((entry) => entry.runner.current())
      .filter((fetching): fetching is Promise<FetchSummary> => fetching !== null);
  }
}
