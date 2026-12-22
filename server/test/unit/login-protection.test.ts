import { describe, expect, it } from "vitest";
import { checkPassword } from "@/modules/accounts/domain/service/password-policy";
import { clientNetwork } from "@/modules/accounts/domain/valueobject/client-network";
import { THROTTLE_POLICIES } from "@/modules/accounts/domain/valueobject/throttle-policy";
import { ThrottleRepoImpl } from "@/modules/accounts/infra/persistence/throttle-repo-impl";
import { base32, TotpCodes } from "@/modules/accounts/infra/security/totp-codes";
import { openNodeSql } from "@/modules/shared/infra/persistence/sqlite-provider";

describe("one-time codes", () => {
  const codes: TotpCodes = new TotpCodes();
  const secret: string = base32(new TextEncoder().encode("12345678901234567890"));

  it("match the test vectors of RFC 6238 (SHA-1, last 6 digits)", async () => {
    for (const [seconds, code] of [
      [59, "287082"],
      [1111111109, "081804"],
      [1234567890, "005924"],
      [20000000000, "353130"],
    ] as const)
      expect(await codes.stepOf(secret, code, seconds * 1000)).toBe(Math.floor(seconds / 30));
  });

  it("accept a clock that is one step off, no more", async () => {
    expect(await codes.stepOf(secret, "287082", 89_000)).toBe(1);
    expect(await codes.stepOf(secret, "287082", 29_000)).toBe(1);
    expect(await codes.stepOf(secret, "287082", 90_000)).toBeNull();
    expect(await codes.stepOf(secret, "28708", 59_000)).toBeNull();
  });
});

describe("attempt counts", () => {
  it("lock after the allowed attempts, longer each time up to the longest, and are forgotten", async () => {
    const repo: ThrottleRepoImpl = new ThrottleRepoImpl(await openNodeSql(":memory:"));
    const policy = THROTTLE_POLICIES.login;
    let now: number = 1_800_000_000_000;
    for (let i: number = 0; i < policy.maxAttempts; i++)
      expect((await repo.attempt("a", policy, now)).lockedUntil).toBeNull();
    const locks: number[] = [];
    for (let i: number = 0; i < 9; i++) {
      const until: number = (await repo.attempt("a", policy, now)).lockedUntil ?? 0;
      locks.push((until - now) / 60_000);
      now = until;
      expect((await repo.attempt("a", policy, now)).lockedUntil).toBeNull(); // one more try, then locked again
    }
    expect(locks).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60]);
    expect((await repo.attempt("b", policy, now)).lockedUntil).toBeNull();
    now += policy.forgetMs;
    expect(await repo.attempt("a", policy, now)).toEqual({ attempts: 1, lockedUntil: null });
  });
});

describe("client networks", () => {
  it("are the address, or the /64 of an IPv6 address; none for this computer", () => {
    expect(clientNetwork("203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(clientNetwork("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(clientNetwork("2001:0DB8:1:2::9")).toBe("2001:db8:1:2::/64");
    for (const none of [null, "", "127.0.0.1", "::1", "::ffff:127.0.0.1", "unknown"])
      expect(clientNetwork(none)).toBeNull();
  });
});

describe("password policy", () => {
  it("refuses short, common and repeated passwords and the email itself", () => {
    for (const bad of ["short", "password123", "PASSWORD123", "aaaaaaaaaa", "anna@example.com", "x".repeat(257)])
      expect(() => checkPassword(bad, "anna@example.com")).toThrow();
    expect(() => checkPassword("correct horse", "anna@example.com")).not.toThrow();
  });
});
