import type { Context, Hono } from "hono";
import { jsonBody, parseBody } from "@/modules/shared/infra/http/request-body";
import type { Log } from "@/modules/shared/domain/port/logger";
import {
  expectOptionalNonNegInt,
  expectOptionalString,
  expectString,
  expectStringArray,
} from "@/modules/shared/infra/http/request-validators";
import type { AutopilotPlanService } from "./domain/service/autopilot-plan-service";
import type { AutopilotReviewService } from "./domain/service/autopilot-review-service";
import { type AutopilotSettingsService, settingsFrom } from "./domain/service/autopilot-settings-service";
import type { RunMedia } from "./domain/valueobject/run-media";
import type { PostQueueService } from "./domain/service/post-queue-service";

export type AutopilotRoutesDeps = {
  autopilotSettingsService: AutopilotSettingsService;
  autopilotPlanService: AutopilotPlanService;
  autopilotReviewService: AutopilotReviewService;
  postQueueService: PostQueueService;
  log: Log;
};

/** Autopilot tab. start: works on runs in the background, because a picture takes seconds and a clip minutes. */
export function autopilotRoutes(
  app: Hono,
  {
    autopilotSettingsService,
    autopilotPlanService,
    autopilotReviewService,
    postQueueService,
    log,
  }: AutopilotRoutesDeps,
  start: (runIds: string[]) => Promise<void>,
): void {
  /** After each change: what is to be done now is started, and the page gets the new state in one answer. */
  const answer = async (ctx: Context): Promise<Response> => {
    const runIds: string[] = await autopilotPlanService.plan();
    if (runIds.length) await start(runIds);
    return ctx.json(await autopilotReviewService.view());
  };

  // zone: the user's time zone, used until they save the settings.
  app.get("/api/autopilot", async (ctx) => ctx.json(await autopilotReviewService.view(ctx.req.query("zone"))));
  app.put("/api/autopilot/settings", jsonBody(settingsFrom), async (ctx) => {
    await autopilotSettingsService.save(ctx.req.valid("json"));
    return answer(ctx);
  });
  app.post("/api/autopilot/run", answer);
  // "Make a post now": one post from the trends to the draft that waits for a yes, also while Autopilot is off.
  app.post(
    "/api/autopilot/now",
    jsonBody((data): RunMedia => (data.media === "video" ? "video" : "photo")),
    async (ctx) => {
      await autopilotPlanService.startNow(ctx.req.valid("json"), ctx.req.query("zone"));
      return answer(ctx);
    },
  );
  app.post(
    "/api/autopilot/posts",
    jsonBody((data) => ({ resultId: expectString(data, "resultId") })),
    async (ctx) => ctx.json(await postQueueService.add(ctx.req.valid("json").resultId, log)),
  );
  app.post("/api/autopilot/posts/:id/approve", async (ctx) =>
    ctx.json(await postQueueService.approve(ctx.req.param("id"), ctx.req.query("zone"))),
  );
  app.post("/api/autopilot/runs/:id/approve", async (ctx) => {
    await autopilotReviewService.approve(ctx.req.param("id"));
    return ctx.json(await autopilotReviewService.view());
  });
  // Pictures or clips of the run's idea, uploaded to that idea before: one, or one for each open slide of a carousel.
  app.post(
    "/api/autopilot/runs/:id/media",
    jsonBody((data) => ({ resultIds: expectStringArray(data, "resultIds") })),
    async (ctx) => {
      await autopilotReviewService.addMedia(ctx.req.param("id"), ctx.req.valid("json").resultIds);
      return answer(ctx);
    },
  );
  app.post("/api/autopilot/runs/:id/leave-out", async (ctx) => {
    await autopilotReviewService.leaveOutRest(ctx.req.param("id"));
    return answer(ctx);
  });
  app.post("/api/autopilot/runs/:id/reject", async (ctx) => {
    await autopilotReviewService.reject(ctx.req.param("id"));
    return answer(ctx);
  });
  app.post("/api/autopilot/runs/:id/redo", async (ctx) => {
    const { note, slide } = await parseBody(ctx, (data) => ({
      note: expectOptionalString(data, "note"),
      slide: expectOptionalNonNegInt(data, "slide"),
    }));
    await autopilotReviewService.redo(ctx.req.param("id"), note, slide);
    return answer(ctx);
  });
}
