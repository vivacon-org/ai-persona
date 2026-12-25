import { describe, expect, it } from "vitest";
import type { Container } from "@/app/container";
import { AutopilotRunner } from "@/node/autopilot-runner";

describe("Autopilot in the background", () => {
  it("works on the posts of a persona one after another, and on one that is asked for twice only once", async () => {
    const finished: string[] = [];
    let release: () => void = () => undefined;
    const held: Promise<void> = new Promise((resolve) => (release = resolve));
    const container: Container = {
      personaId: "p",
      log: { error: (message: string) => finished.push(message) },
      autopilotMakerService: {
        finish: async (runId: string) => {
          if (runId === "a") await held;
          finished.push(runId);
        },
      },
    } as unknown as Container;
    const runner: AutopilotRunner = new AutopilotRunner();
    const first: Promise<void> = runner.start(container, ["a", "b"]);
    const second: Promise<void> = runner.start(container, ["b", "c"]);
    expect(runner.inFlight()).toHaveLength(1);
    release();
    await Promise.all([first, second]);
    expect(finished).toEqual(["a", "b", "c"]);
    expect(runner.inFlight()).toEqual([]);
    await runner.start(container, ["b"]);
    expect(finished).toEqual(["a", "b", "c", "b"]);
  });
});
