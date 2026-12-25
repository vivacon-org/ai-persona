import { describe, expect, it } from "vitest";
import { freeSlots, nextFreeSlot, slotsBetween } from "@/modules/autopilot";
import { settingsFrom } from "@/modules/autopilot/domain/service/autopilot-settings-service";
import { DAY } from "@/modules/shared/domain/port/clock";

const iso = (slots: number[]): string[] => slots.map((slot) => new Date(slot).toISOString().slice(0, 16));

describe("Autopilot times", () => {
  it("are times on the wall in the user's zone, in order, from now on", () => {
    const from: number = Date.UTC(2026, 11, 25, 6); // 13:00 in Vietnam
    expect(iso(slotsBetween(["19:30", "11:00"], "Asia/Ho_Chi_Minh", from, from + 2 * DAY))).toEqual([
      "2026-12-25T12:30",
      "2026-12-26T04:00",
      "2026-12-26T12:30",
      "2026-12-27T04:00",
    ]);
  });

  it("keep their time on the wall when summer time starts", () => {
    const from: number = Date.UTC(2027, 2, 27, 0); // Berlin changes in the night to 28 March 2027
    expect(iso(slotsBetween(["09:00"], "Europe/Berlin", from, from + 2 * DAY))).toEqual([
      "2027-03-27T08:00",
      "2027-03-28T07:00",
    ]);
  });

  it("start on the user's day, which can be another one than in UTC", () => {
    const from: number = Date.UTC(2026, 11, 25, 3); // still the 24th in Los Angeles
    expect(iso(slotsBetween(["20:00"], "America/Los_Angeles", from, from + DAY))).toEqual(["2026-12-25T04:00"]);
  });

  it("the next free one skips those that other posts have", () => {
    const from: number = Date.UTC(2026, 11, 25, 6);
    const [first = 0, second = 0]: number[] = slotsBetween(["10:00"], "UTC", from, from + 3 * DAY);
    expect(nextFreeSlot(["10:00"], "UTC", from, [])).toBe(first);
    expect(nextFreeSlot(["10:00"], "UTC", from, [first, second])).toBe(second + DAY);
  });
});

describe("Days for posts", () => {
  const from: number = Date.UTC(2026, 11, 26, 6); // Saturday
  const plan = (times: string[], count: number, taken: number[] = []): string[] => {
    const planned: number[] = [];
    for (let i: number = 0; i < count; i++) planned.push(nextFreeSlot(times, "UTC", from, [...taken, ...planned]));
    return iso(planned).map((slot) => slot.slice(8));
  };

  it("every day of the week gets a post before a day gets its second one", () => {
    expect(plan(["12:00", "19:00"], 9)).toEqual([
      ...["26T12:00", "27T12:00", "28T12:00", "29T12:00", "30T12:00", "31T12:00", "01T12:00"],
      ...["26T19:00", "27T19:00"],
    ]);
  });

  it("a full week goes on in the next one", () => {
    expect(plan(["12:00"], 9).slice(-2)).toEqual(["02T12:00", "03T12:00"]);
    expect(plan(["12:00", "19:00"], 15).at(-1)).toBe("02T12:00");
  });

  it("a post at any other time counts for its day", () => {
    const sunday: number = Date.UTC(2026, 11, 27, 18, 30);
    expect(plan(["12:00", "19:00"], 2, [sunday])).toEqual(["26T12:00", "28T12:00"]);
    expect(iso(freeSlots(["12:00", "19:00"], "UTC", from, from + 2 * DAY, [sunday]))).toEqual([
      "2026-12-26T12:00",
      "2026-12-26T19:00",
      "2026-12-27T12:00",
    ]);
    // Two posts at almost the same time use up both times of the day.
    expect(freeSlots(["12:00", "19:00"], "UTC", from, from + DAY / 2, [from, from + 1])).toEqual([]);
  });

  it("days are the user's: a late evening in Vietnam is still the same day", () => {
    const zone: string = "Asia/Ho_Chi_Minh";
    const evening: number = Date.UTC(2026, 11, 26, 16, 30); // 23:30
    expect(iso([nextFreeSlot(["12:00", "23:00"], zone, from - DAY, [evening])])).toEqual(["2026-12-25T16:00"]);
  });
});

describe("Autopilot settings", () => {
  it("are off and ask first unless told otherwise", () => {
    expect(settingsFrom({})).toMatchObject({ enabled: false, approval: "ask", media: "photos", offerEvery: 0 });
    expect(settingsFrom({ approval: "yes", enabled: "true" })).toMatchObject({ enabled: false, approval: "ask" });
  });

  it("refuse more than 3 posts a day, wrong times and unknown zones", () => {
    expect(() => settingsFrom({ times: ["08:00", "12:00", "16:00", "20:00"] })).toThrow("1 to 3 times");
    expect(() => settingsFrom({ times: ["25:00"] })).toThrow("1 to 3 times");
    expect(() => settingsFrom({ times: [] })).toThrow("1 to 3 times");
    expect(() => settingsFrom({ timeZone: "Moon/Base" })).toThrow("time zone");
    expect(() => settingsFrom({ offerEvery: 2 })).toThrow("offerEvery");
    expect(settingsFrom({ times: ["20:00", "08:00", "20:00"] }).times).toEqual(["08:00", "20:00"]);
  });
});
