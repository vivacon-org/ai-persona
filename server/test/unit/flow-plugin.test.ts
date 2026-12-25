import { describe, expect, it } from "vitest";
import type { BrowserJobs, BrowserMedia, BrowserOrder } from "@/modules/browser";
import type { PluginInstance } from "@/plugins/model/plugin-instance";
import { flowPlugin } from "@/plugins/flow/flow-plugin";
import { emptyPluginContext } from "../support/plugin-contract";

const PICTURE = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png", name: "a.png" };
const VIDEO: BrowserMedia = { bytes: new Uint8Array([9]), mimeType: "video/mp4", width: 1080, height: 1920 };

function flowWith(media: BrowserMedia): { flow: PluginInstance; orders: BrowserOrder[] } {
  const orders: BrowserOrder[] = [];
  const browserJobs: BrowserJobs = {
    connected: async () => true,
    check: async (service) => `${service} tab connected`,
    make: async (order) => {
      orders.push(order);
      return media;
    },
  };
  return { flow: flowPlugin.create({ ...emptyPluginContext(), browserJobs }), orders };
}

describe("Google Flow in the user's browser", () => {
  it("orders a video from the first picture and reports its real size", async () => {
    const { flow, orders } = flowWith(VIDEO);
    expect(await flow.adapters.videoAi?.generate({ prompt: "she waves", firstFrame: PICTURE, seconds: 8 })).toEqual(
      VIDEO,
    );
    expect(orders).toMatchObject([{ kind: "video", prompt: "she waves", pictures: [PICTURE], tall: false }]);
  });

  it("asks for a tall picture for a Story or the start of a Reel, not for a post", async () => {
    const { flow, orders } = flowWith({ ...VIDEO, mimeType: "image/jpeg" });
    const references = Array(6).fill(PICTURE) as (typeof PICTURE)[];
    await flow.adapters.imageAi?.generate({ prompt: "x", references, width: 1080, height: 1920 });
    await flow.adapters.imageAi?.generate({ prompt: "x", references, width: 1080, height: 1350 });
    expect(orders.map(({ tall, pictures }) => [tall, pictures.length])).toEqual([
      [true, 4],
      [false, 4],
    ]);
  });

  it("is connected through the browser only", async () => {
    const { flow } = flowWith(VIDEO);
    expect(await flow.connected()).toBe(true);
    expect(await flow.test()).toBe("Google Flow tab connected");
    const off: PluginInstance = flowPlugin.create(emptyPluginContext());
    expect(await off.connected()).toBe(false);
    await expect(off.test()).rejects.toThrow("Connect your browser first.");
  });
});
