import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityPanel } from "@/features/watermark/ActivityPanel";
import { ManageScriptsModal } from "@/features/watermark/ManageScriptsModal";
import { CUSTOM_WATERMARK_SCRIPTS } from "@/features/watermark/custom-scripts";
import { WatermarkItemStatus, type WatermarkItemView } from "@/features/watermark/types";
import { WatermarkTab } from "@/features/watermark/WatermarkTab";
import type { Status } from "@/shared/api/api";

describe("WatermarkTab", () => {
  it("renders Custom selected and hides General when watermarkGeneralTab is disabled", () => {
    const status: Status = {
      meta: false,
      metaUsage: 0,
      metaPausedUntil: null,
      gemini: false,
      geminiUsage: [],
      hashtagsThisWeek: 0,
      autoPublish: false,
      accountEveryHours: 4,
      hashtagEveryHours: 6,
      accountPriority: 50,
      quotaResetsAt: 0,
      features: { watermarkGeneralTab: false, watermarkCustomAvailable: true },
    };
    const markup = renderToStaticMarkup(createElement(WatermarkTab, {
      status, active: true, counts: null, notify: () => {}, go: () => {}, refresh: () => {},
    }));
    expect(markup).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Custom</);
    expect(markup).toContain("Watermark type");
    expect(markup).not.toContain(">General</button>");
  });
});

describe("Watermark script controls", () => {
  it("renders the script registry and rename control", () => {
    const markup = renderToStaticMarkup(createElement(ManageScriptsModal, {
      endpoint: "/api/watermark/custom",
      initialScripts: CUSTOM_WATERMARK_SCRIPTS,
      onClose: () => {},
    }));
    expect(markup).toContain("Watermark scripts");
    expect(markup).toContain("Rename");
    expect(markup).toContain("server/src/modules/watermark/scripts/remove-google-flow-watermark.mjs");
  });

  it("replaces the override control with the updated script version after saving", () => {
    const item: WatermarkItemView = {
      id: "item-1",
      media: { name: "sample.png", kind: "image", mime: "image/png", bytes: 0, width: 1, height: 1, durationSec: null, sourceUrl: null },
      hasThumb: false, status: WatermarkItemStatus.COMPLETED, model: null, effort: null,
      started: null, finished: null, deadline: 0, phase: "Complete", progress: null,
      cancel: false, error: null, logCount: 0,
      result: { name: "sample-clean.png", kind: "image", mime: "image/png", bytes: 40 },
    };
    const override = { scriptId: "02", scriptName: "Veo", scriptFile: "remove-watermark-02-veo.mjs", ready: true };
    const render = (activeItem: WatermarkItemView) => renderToStaticMarkup(createElement(ActivityPanel, {
      endpoint: "/api/watermark", items: [activeItem], activeItem, allLogs: [],
      onSelectItem: () => {}, onPreview: () => {}, onOverrideScript: async () => {}, notify: () => {},
    }));

    expect(render({ ...item, overrideScript: { ...override, overridden: false } })).toContain("Override Veo script");
    const updated = render({ ...item, overrideScript: { ...override, overridden: true, version: 2 } });
    expect(updated).not.toContain("Override Veo script");
    expect(updated).toContain("Updated static script:");
    expect(updated).toContain("(v2)");
  });
});
