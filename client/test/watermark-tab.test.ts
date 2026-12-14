import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActivityPanel } from "@/features/watermark/components/activity-panel";
import { ManageScriptsModal } from "@/features/watermark/components/manage-scripts-modal";
import { CUSTOM_WATERMARK_SCRIPTS } from "@/features/watermark/utils/custom-scripts";
import { WatermarkItemStatus, type WatermarkItemView } from "@/features/watermark/types";
import { WatermarkTab } from "@/features/watermark/components/watermark-tab";
import type { Status } from "@/shared/types";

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
    const markup: string = renderToStaticMarkup(
      createElement(WatermarkTab, {
        status,
        active: true,
        counts: null,
        notify: () => {},
        go: () => {},
        refresh: () => {},
      }),
    );
    expect(markup).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Custom</);
    expect(markup).toContain("Watermark type");
    expect(markup).not.toContain("Time limit");
    expect(markup).toContain(">Version</label>");
    expect(markup).toContain('<option value="2" selected="">v2 (latest)</option>');
    expect(markup).toContain('<option value="1">v1</option>');
    expect(markup).not.toContain(">General</button>");
  });
});

describe("Watermark script controls", () => {
  it("renders the script registry and rename control", () => {
    const markup: string = renderToStaticMarkup(
      createElement(ManageScriptsModal, {
        endpoint: "/api/watermark/custom",
        initialScripts: CUSTOM_WATERMARK_SCRIPTS,
        onClose: () => {},
      }),
    );
    expect(markup).toContain("Watermark scripts");
    expect(markup).toContain("Rename");
    expect(markup).toContain("server/src/modules/watermark/scripts/01-gemini/v2.mjs");
  });

  it("shows the saved script version after updating", () => {
    const item: WatermarkItemView = {
      id: "item-1",
      media: {
        name: "sample.png",
        kind: "image",
        mime: "image/png",
        bytes: 0,
        width: 1,
        height: 1,
        durationSec: null,
        sourceUrl: null,
      },
      hasThumb: false,
      status: WatermarkItemStatus.COMPLETED,
      model: null,
      effort: null,
      started: null,
      finished: null,
      phase: "Complete",
      progress: null,
      cancel: false,
      error: null,
      logCount: 0,
      result: { name: "sample-clean.png", kind: "image", mime: "image/png", bytes: 40 },
    };
    const version: { scriptId: string; scriptName: string; scriptFile: string; ready: boolean } = {
      scriptId: "02",
      scriptName: "Veo",
      scriptFile: "02-veo/v2.mjs",
      ready: true,
    };
    const render: (activeItem: WatermarkItemView) => string = (activeItem: WatermarkItemView) =>
      renderToStaticMarkup(
        createElement(ActivityPanel, {
          endpoint: "/api/watermark",
          items: [activeItem],
          activeItem,
          allLogs: [],
          onSelectItem: () => {},
          onPreview: () => {},
          onUpdateVersion: async () => {},
          notify: () => {},
        }),
      );

    expect(render({ ...item, versionUpdate: { ...version, saved: false } })).toContain(">Update version</button>");
    const updated: string = render({ ...item, versionUpdate: { ...version, saved: true, version: 2 } });
    expect(updated).not.toContain(">Update version</button>");
    expect(updated).toContain("Saved new script version");
    expect(updated).toContain("(v2)");
  });
});
