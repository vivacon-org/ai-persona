// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  AutopilotTab,
  type AutopilotRun,
  type AutopilotSettings,
  type AutopilotView,
  type QueuedPost,
  type RunSlide,
} from "@/features/autopilot";
import type { Publication } from "@/features/publishing";
import type { FlowResult } from "@/features/studio";
import { runStages } from "@/features/autopilot/utils/run-stages";
import { queryClient } from "@/shared/api";
import type { TabProps } from "@/shared/types";
import { feature, statusOf } from "./support/status";

const settings: AutopilotSettings = {
  enabled: true,
  approval: "ask",
  media: "photos",
  times: ["19:00"],
  timeZone: "UTC",
  platforms: [],
  note: "",
  presetId: null,
  offerEvery: 0,
};
const post = { id: "post1", caption: "A slow morning", hashtags: ["cozy"], platforms: ["instagram"] } as Publication;
const waiting: AutopilotRun = {
  id: "run1",
  candidateId: "idea1",
  wanted: [],
  slides: [{ media: "photo", resultId: "r1", problems: ["left hand is blurred"] }],
  slide: 0,
  videoId: null,
  slotAt: Date.UTC(2026, 11, 26, 19),
  media: "photo",
  status: "review",
  step: "post",
  score: 82,
  problems: [],
  error: null,
  working: false,
  manual: false,
  watermark: null,
  createdAt: 1,
  results: [{ id: "r1", file: "results/r1.jpg" } as FlowResult],
  publication: post,
};
const failed: AutopilotRun = {
  ...waiting,
  id: "run2",
  status: "failed",
  media: "video",
  step: "check",
  score: 40,
  problems: [],
  error: "None of 3 pictures was good enough to become a video.",
  publication: null,
};

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

function renderTab(shown: Partial<AutopilotView>, over: Partial<TabProps> = {}): { calls: string[]; props: TabProps } {
  const calls: string[] = [];
  const view: AutopilotView = { settings, runs: [], posts: [], ...shown };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (!init?.method || init.method === "GET")
        return Response.json(path.startsWith("/api/autopilot?zone=") ? view : { presets: [], media: [] });
      calls.push(`${init.method} ${path} ${String(init.body ?? "")}`);
      if (path.includes("/api/results/upload") || path.startsWith("/api/candidates/"))
        return Response.json({ id: "new1", file: "results/new1.jpg" });
      if (path === "/api/autopilot/posts") return Response.json({ captionError: null });
      if (path.includes("/api/autopilot/posts/")) return Response.json({ ...post, scheduledAt: waiting.slotAt });
      return Response.json(view);
    }),
  );
  const props: TabProps = {
    notify: vi.fn(),
    go: vi.fn(),
    status: statusOf({ autoPublish: true }),
    counts: null,
    refresh: vi.fn(),
    active: true,
    ...over,
  };
  render(createElement(QueryClientProvider, { client: queryClient }, createElement(AutopilotTab, props)));
  return { calls, props };
}

it("shows what waits for a yes, with its planned time and what the check found, and approves it", async () => {
  const { calls, props } = renderTab({ settings, runs: [waiting] });
  const card: HTMLElement = await screen.findByRole("article");
  expect(within(card).getByRole("heading").textContent).toContain("Sat, Dec 26");
  expect(within(card).getByText("Quality 82/100")).toBeTruthy();
  expect(within(card).getByText("left hand is blurred")).toBeTruthy();
  expect(within(card).getByText("A slow morning")).toBeTruthy();
  await userEvent.click(within(card).getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(props.refresh).toHaveBeenCalled());
  expect(calls).toEqual(['POST /api/autopilot/runs/run1/approve {"note":""}']);
  expect(props.notify).toHaveBeenCalledWith(expect.stringMatching(/^Goes out Sat, Dec 26/));
});

it("cannot approve a post that no network takes", async () => {
  renderTab({ settings, runs: [{ ...waiting, publication: { ...post, platforms: [] } }] });
  expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Approve" })).disabled).toBe(true);
  expect(screen.getByText(/No connected network takes this post/)).toBeTruthy();
});

it("makes another one with the user's wish, and rejects only after asking", async () => {
  const { calls } = renderTab({ settings, runs: [failed] });
  expect(await screen.findByText("None of 3 pictures was good enough to become a video.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Make another one" }));
  const dialog: HTMLElement = screen.getByRole("dialog");
  await userEvent.type(within(dialog).getByRole("textbox"), "closer");
  await userEvent.click(within(dialog).getByRole("button", { name: "Make another one" }));
  await waitFor(() => expect(calls).toEqual(['POST /api/autopilot/runs/run2/redo {"note":"closer"}']));
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  await userEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(ask).toHaveBeenCalledOnce();
  expect(calls).toHaveLength(1);
});

it("saves the rules with the user's time zone and warns before posting without approval", async () => {
  const { calls } = renderTab({ settings: { ...settings, enabled: false }, runs: [] });
  await userEvent.click(await screen.findByRole("checkbox", { name: /^Autopilot: make posts/ }));
  expect(screen.queryByText(/without anybody looking/)).toBeNull();
  await userEvent.selectOptions(screen.getByLabelText("Before a post goes out"), "auto");
  expect(screen.getByText(/without anybody looking/)).toBeTruthy();
  await userEvent.selectOptions(screen.getByLabelText("Before a post goes out"), "ask");
  await userEvent.selectOptions(screen.getByLabelText("What to make"), "both");
  await userEvent.click(screen.getByRole("button", { name: "Add a time" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "TikTok" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(JSON.parse(calls[0]!.replace("PUT /api/autopilot/settings ", ""))).toEqual({
    ...settings,
    media: "both",
    times: ["19:00", "12:00"],
    platforms: ["instagram", "facebook", "youtube"],
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
});

it("says what is missing: a provider for videos, and publishing that is turned off", async () => {
  const status = statusOf({ autoPublish: false }, [feature("video-ai", { state: "not_connected" })]);
  renderTab({ settings: { ...settings, media: "videos" }, runs: [] }, { status });
  expect(await screen.findByText(/connect one of these in Settings: Acme/)).toBeTruthy();
  expect(screen.getByText(/Automatic publishing is off/)).toBeTruthy();
});

const draft = (id: string, over: Partial<Publication> = {}): QueuedPost => ({
  publication: { ...post, id, status: "draft", scheduledAt: null, publishedAt: null, ...over },
  results: [{ id: "r-" + id, file: `results/${id}.jpg` } as FlowResult],
});

it("the user's own posts wait for a yes too; all of them can be approved at once", async () => {
  const { calls, props } = renderTab({ posts: [draft("a"), draft("b"), draft("c", { platforms: [] })] });
  expect(await screen.findAllByRole("article")).toHaveLength(3);
  await userEvent.click(screen.getByRole("button", { name: "Approve all (2)" }));
  await waitFor(() => expect(props.notify).toHaveBeenCalledWith("Posts planned: 2"));
  expect(calls.map((call) => call.split("?")[0])).toEqual([
    "POST /api/autopilot/posts/a/approve",
    "POST /api/autopilot/posts/b/approve",
  ]);
});

it("the calendar shows every post on its day and how many of the next days have one", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 26, 9) }); // a Saturday
  try {
    const at = (day: number): number => Date.UTC(2026, 11, day, 19);
    renderTab({
      runs: [{ ...waiting, slotAt: at(29) }],
      posts: [
        draft("sent", { status: "published", publishedAt: at(23), scheduledAt: at(23) }),
        draft("next", { status: "scheduled", scheduledAt: at(27) }),
        draft("later"),
      ],
    });
    expect(await screen.findByText("1 of the next 7 days have a post.")).toBeTruthy();
    const days: HTMLElement[] = within(screen.getByRole("list", { name: "Calendar" })).getAllByRole("listitem");
    const textOf = (day: number): string | null | undefined => days[day - 21]?.textContent;
    expect(days).toHaveLength(14);
    expect(textOf(21)).toBe("Mon, Dec 21"); // past and empty: nothing to do about it
    expect(textOf(26)).toBe("Sat, Dec 26No post");
    expect(within(days[27 - 21]!).getByRole("button", { name: /Scheduled$/ })).toBeTruthy();
    expect(within(days[23 - 21]!).getByRole("button", { name: /Published$/ })).toBeTruthy();
    expect(within(days[29 - 21]!).getByRole("button", { name: /Waiting for your yes$/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Later weeks" }));
    expect(screen.getByText("Mon, Jan 4")).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

it("a dropped file becomes a post", async () => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1080, height: 1350, close: vi.fn() })),
  );
  const { calls, props } = renderTab({});
  const input: Element | null = (await screen.findByRole("button", { name: "Add pictures and videos" })).querySelector(
    "input",
  );
  await userEvent.upload(input as HTMLInputElement, new File(["x"], "celine.jpg", { type: "image/jpeg" }));
  await waitFor(() => expect(props.notify).toHaveBeenCalledWith(expect.stringMatching(/^Added: 1\./)));
  expect(calls.map((call) => call.split(" ")[1])).toEqual([
    "/api/results/upload?w=1080&h=1350",
    "/api/autopilot/posts",
  ]);
});

it("one click makes a post right away, and the page shows where it is", async () => {
  const { calls } = renderTab({ settings: { ...settings, enabled: false } });
  await userEvent.click(await screen.findByRole("button", { name: "Make a post now" }));
  expect(calls[0]).toMatch(/^POST \/api\/autopilot\/now\?zone=\S+ \{"media":"photo"\}$/);
  cleanup();
  queryClient.clear();

  const making: AutopilotRun = { ...waiting, manual: true, status: "preparing", step: "watermark", publication: null };
  renderTab({ runs: [making] }, { status: statusOf({ features: { watermarkCustomAvailable: true } }) });
  const stages: HTMLElement = await screen.findByRole("list", { name: "Make a post now" });
  expect(
    within(stages)
      .getAllByRole("listitem")
      .map((stage) => stage.textContent),
  ).toEqual(["Trends", "Idea", "Picture", "Watermark", "Quality check", "Caption", "Ready for your yes"]);
  expect(stages.querySelector("[aria-current=step]")?.textContent).toBe("Watermark");
  expect(screen.getByRole("button", { name: "Being made" })).toHaveProperty("disabled", true);
  expect(screen.queryByRole("article")).toBeNull(); // shown once, not in the list of posts being made as well
});

it("a post that waits says why, can be tried again, and can be stopped", async () => {
  const stuck: AutopilotRun = {
    ...waiting,
    manual: true,
    status: "preparing",
    step: "idea",
    error: "AI quota used up: day limit",
    results: [],
    publication: null,
  };
  const { calls } = renderTab({ runs: [stuck] });
  expect(await screen.findByText(/day limit/)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(calls[0]).toContain("POST /api/autopilot/run");
  await userEvent.click(screen.getByRole("button", { name: "Stop" }));
  expect(calls[1]).toContain("POST /api/autopilot/runs/run1/reject");
  expect(screen.queryByText("Show the prompt")).toBeNull(); // no idea yet, so there is nothing to make
});

it("without an image AI the user makes the picture elsewhere and adds it, and the run goes on", async () => {
  const prompt: string = "Celine (my saved character) on a rainy balcony";
  const stuck: AutopilotRun = {
    ...waiting,
    manual: true,
    status: "preparing",
    step: "image",
    error: "Google makes no pictures or videos with a free Gemini key.",
    results: [],
    publication: null,
    wanted: [{ place: 0, index: 0, media: "photo", prompt }],
  };
  const { calls, props } = renderTab(
    { runs: [stuck] },
    { status: statusOf({}, [feature("image-ai", { state: "not_connected" })]) },
  );
  const opened = vi.fn();
  vi.stubGlobal("open", opened);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Copy the prompt and open Google Flow" }));
  expect(await navigator.clipboard.readText()).toBe(prompt);
  expect(opened).toHaveBeenCalledTimes(1);
  expect(props.notify).toHaveBeenCalledWith("Prompt copied. Paste it in Google Flow, then add the result here.");

  const zone: HTMLElement = screen.getByRole("button", { name: "Add your own picture" });
  const input = zone.querySelector("input")!;
  expect(input.accept).not.toContain("video");
  cleanup();
  queryClient.clear();

  const video = renderTab({
    runs: [{ ...stuck, media: "video", wanted: [{ place: 0, index: 0, media: "video", prompt }] }],
  });
  const clipZone: HTMLElement = await screen.findByRole("button", { name: "Add your own video" });
  await user.upload(clipZone.querySelector("input")!, new File(["v"], "clip.mp4", { type: "video/mp4" }));
  await waitFor(() => expect(video.calls).toHaveLength(2));
  expect(video.calls[0]).toContain("POST /api/candidates/idea1/results?w=");
  expect(video.calls[1]).toBe('POST /api/autopilot/runs/run1/media {"resultIds":["new1"]}');
  expect(calls).toHaveLength(0);

  // Nothing but trends and a text AI is needed to start.
  cleanup();
  queryClient.clear();
  renderTab({}, { status: statusOf({}, [feature("image-ai", { state: "not_connected" })]) });
  expect(await screen.findByRole("button", { name: "Make a post now" })).toHaveProperty("disabled", false);
});

it("a clip shows the picture first; its own watermark and check come after", () => {
  const nowAt = (step: AutopilotRun["step"], over: Partial<AutopilotRun> = {}): string | undefined =>
    runStages({ ...waiting, slides: [slideOf("video")], status: "preparing", step, ...over }, true).find(
      ({ state }) => state === "now",
    )?.label;
  expect([nowAt("watermark"), nowAt("check"), nowAt("video")]).toEqual(["Picture", "Picture", "Video"]);
  const clip = { videoId: "c" };
  expect([nowAt("watermark", clip), nowAt("video_check", clip)]).toEqual(["Watermark", "Quality check"]);
  // In a carousel it depends on the slide.
  const slides: RunSlide[] = [slideOf("photo"), slideOf("video")];
  expect([nowAt("check", { slides }), nowAt("check", { slides, slide: 1 })]).toEqual(["Quality check", "Picture"]);
  expect(runStages(waiting, false).every(({ state }) => state === "done")).toBe(true);
});

const slideOf = (media: RunSlide["media"], resultId: string | null = null, problems: string[] = []): RunSlide => ({
  media,
  resultId,
  problems,
});

it("a carousel shows every slide and what is wrong with which, and one slide can be made again", async () => {
  const run: AutopilotRun = {
    ...waiting,
    slides: [slideOf("photo", "r1"), slideOf("video", "r2", ["soft sound"]), slideOf("photo", "r3")],
    results: ["r1.jpg", "r2.mp4", "r3.jpg"].map((name) => ({ id: name, file: "results/" + name }) as FlowResult),
    problems: ["Too tall for Moon."],
  };
  const { calls } = renderTab({ runs: [run] });
  const card: HTMLElement = await screen.findByRole("article");
  expect(within(card).getByText("Carousel · 3")).toBeTruthy();
  expect(within(card).getAllByRole("button", { name: /^Preview Slide/ })).toHaveLength(3);
  expect(
    within(card)
      .getAllByRole("listitem")
      .map((one) => one.textContent),
  ).toEqual(["Slide 2: soft sound", "Too tall for Moon."]);
  await userEvent.click(within(card).getByRole("button", { name: "Make another one" }));
  const dialog: HTMLElement = screen.getByRole("dialog");
  await userEvent.selectOptions(within(dialog).getByLabelText("What to make again"), "Slide 2");
  await userEvent.click(within(dialog).getByRole("button", { name: "Make another one" }));
  await waitFor(() => expect(calls).toEqual(['POST /api/autopilot/runs/run1/redo {"note":"","slide":1}']));
});

it("a carousel takes the user's own files for the missing slides together, or goes without them", async () => {
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1080, height: 1350, close: vi.fn() })),
  );
  const run: AutopilotRun = {
    ...waiting,
    manual: true,
    status: "preparing",
    step: "image",
    error: "Google makes no pictures or videos with a free Gemini key.",
    publication: null,
    slide: 1,
    slides: [slideOf("photo", "r1"), slideOf("video"), slideOf("photo")],
    wanted: [
      { place: 1, index: 2, media: "video", prompt: "she turns around" },
      { place: 2, index: 3, media: "photo", prompt: "her cup of tea" },
    ],
  };
  const { calls } = renderTab({ runs: [run] });
  const go: HTMLButtonElement = await screen.findByRole("button", { name: "Go on with these files (0)" });
  expect(go.disabled).toBe(true);
  expect(screen.getByText("her cup of tea")).toBeTruthy();
  const input = screen.getByRole("button", { name: "Add a file for slide 2" }).querySelector("input")!;
  const files: File[] = [
    new File(["v"], "turn.mp4", { type: "video/mp4" }),
    new File(["p"], "tea.jpg", { type: "image/jpeg" }),
  ];
  await userEvent.upload(input, files); // two files: this slide and the next one
  expect(screen.getByRole("button", { name: "Add a file for slide 3" }).textContent).toBe("tea.jpg");
  expect(calls).toHaveLength(0);
  await userEvent.click(screen.getByRole("button", { name: "Go on with these files (2)" }));
  await waitFor(() => expect(calls).toHaveLength(3));
  expect(calls.map((call) => /slide=\d|\{.*/.exec(call)?.[0])).toEqual([
    "slide=2",
    "slide=3",
    '{"resultIds":["new1","new1"]}',
  ]);
  await userEvent.click(await screen.findByRole("button", { name: "Leave out the missing slides" }));
  await waitFor(() => expect(calls.at(-1)).toContain("POST /api/autopilot/runs/run1/leave-out"));
});

it("says which slide of a carousel is made", async () => {
  const slides: RunSlide[] = [slideOf("photo", "r1"), slideOf("photo")];
  renderTab({ runs: [{ ...waiting, manual: true, status: "preparing", step: "image", slides, slide: 1 }] });
  expect((await screen.findByText(/^Slide 2 of 2/)).textContent).toBe("Slide 2 of 2 · Making the picture");
});
