// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { prepareUpload } from "@/shared/utils";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.style.removeProperty("--color-white");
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

it("fills transparent image areas with the shared white matte before drawing the image", async () => {
  document.documentElement.style.setProperty("--color-white", "#fff");
  vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue({ width: 2, height: 3, close: vi.fn() }));
  const drawImage: ReturnType<typeof vi.fn<() => void>> = vi.fn();
  const context: Pick<CanvasRenderingContext2D, "fillStyle" | "fillRect" | "drawImage"> = {
    fillStyle: "",
    fillRect: vi.fn(),
    drawImage,
  };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => {
    callback(new Blob(["jpeg"], { type: "image/jpeg" }));
  });
  const file: File = new File(["png"], "sample.png", { type: "image/png" });

  const result: Awaited<ReturnType<typeof prepareUpload>> = await prepareUpload(file);

  expect(result.file.type).toBe("image/jpeg");
  expect(context.fillStyle).toBe("#fff");
  expect(context.fillRect).toHaveBeenCalledWith(0, 0, 2, 3);
  expect(context.fillRect).toHaveBeenCalledBefore(drawImage);
});
