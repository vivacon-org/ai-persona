import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
