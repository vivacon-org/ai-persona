import { expect, it } from "vitest";
import { deviceName } from "@/modules/accounts/domain/valueobject/device-name";

it("names the browser and system, and never repeats the visitor's own text", () => {
  const mac =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
  expect(deviceName(mac)).toBe("Chrome on Mac");
  expect(deviceName(mac + " Edg/140.0")).toBe("Edge on Mac");
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Mobile Safari/604.1")).toBe(
    "Safari on iPhone",
  );
  expect(deviceName("Visit https://evil.example to keep your account")).toBe("Unknown browser");
  expect(deviceName(null)).toBe("Unknown browser");
});
