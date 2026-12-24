// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PromptParts } from "@/features/studio/components/prompt-parts";
import type { Brief } from "@/features/studio/types";
import { joinPrompt, splitPrompt } from "@/features/studio/utils/prompt-parts";

afterEach(cleanup);
const saved = "=== PART 1 OF 2 ===\nfirst\nline\n\n=== PART 2 OF 2 ===\nsecond"; // as the server writes it
const brief: Brief = { pose: "", outfit: "", setting: "", lighting: "", camera: "", mood: "", music: "fast drums" };

describe("a video prompt in parts", () => {
  it("splits and joins without a change; a single prompt stays as it is", () => {
    expect(splitPrompt(saved)).toEqual(["first\nline", "second"]);
    expect(joinPrompt(splitPrompt(saved))).toBe(saved);
    expect(splitPrompt("only one ")).toEqual(["only one "]);
    expect(joinPrompt(["only one "])).toBe("only one ");
  });

  it("alerts the user, copies one part at a time and edits only that part", () => {
    const onChange = vi.fn();
    const onCopy = vi.fn();
    const parts = [{ seconds: 10, onScreenText: "wait for it" }, { seconds: 8 }];
    render(
      createElement(PromptParts, { prompt: saved, brief: { ...brief, parts }, onChange, onSave: vi.fn(), onCopy }),
    );
    expect(screen.getByRole("status").textContent).toMatch(/18 s.*2 parts.*fast drums/s);
    expect(document.body.textContent).toContain("wait for it");
    fireEvent.click(screen.getAllByRole("button", { name: "Copy prompt" })[1]!);
    expect(onCopy).toHaveBeenCalledWith("second", false);
    fireEvent.change(screen.getAllByRole("textbox")[1]!, { target: { value: "new" } });
    expect(onChange).toHaveBeenCalledWith(saved.replace("second", "new"));
  });

  it("shows no alert for a video that fits one clip", () => {
    render(
      createElement(PromptParts, {
        prompt: "one",
        brief: { ...brief, parts: [{ seconds: 8 }] },
        onChange: vi.fn(),
        onSave: vi.fn(),
        onCopy: vi.fn(),
      }),
    );
    expect(screen.queryByRole("status")).toBeNull();
  });
});
