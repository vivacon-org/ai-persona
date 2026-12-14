// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { prepareUpload } from "@/shared/utils";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("loads metadata from a generated blob URL and revokes it afterward", async () => {
  const url: string = "blob:https://example.invalid/test-video";
  const revokeObjectURL: (url: string) => void = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => url, revokeObjectURL }));
  const setSource: ReturnType<typeof vi.spyOn> = vi
    .spyOn(HTMLMediaElement.prototype, "src", "set")
    .mockImplementation(function (this: HTMLMediaElement) {
      Object.defineProperties(this, { videoWidth: { value: 640 }, videoHeight: { value: 360 } });
      this.dispatchEvent(new Event("loadedmetadata"));
    });
  const file: File = new File(["video"], "sample.mp4", { type: "video/mp4" });

  expect(await prepareUpload(file)).toEqual({ file, width: 640, height: 360 });
  expect(setSource).toHaveBeenCalledWith(url);
  expect(revokeObjectURL).toHaveBeenCalledWith(url);
});

it("does not attach a non-blob URL to the video element", async () => {
  const url: string = "https://example.invalid/sample.mp4";
  const revokeObjectURL: (url: string) => void = vi.fn();
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => url, revokeObjectURL }));
  const setSource: ReturnType<typeof vi.spyOn> = vi.spyOn(HTMLMediaElement.prototype, "src", "set");
  const file: File = new File(["video"], "sample.mp4", { type: "video/mp4" });

  expect(await prepareUpload(file)).toEqual({ file, width: 0, height: 0 });
  expect(setSource).not.toHaveBeenCalled();
  expect(revokeObjectURL).toHaveBeenCalledWith(url);
});
