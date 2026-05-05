import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CookieJar, cookieJarFromEnv } from "../src/cookie-jar.js";
import { MemoryLogger } from "../src/logger.js";

describe("CookieJar", () => {
  let tmp: string;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "cookie-jar-test-"));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("loads from env-driven set-at and reports source 'env'", () => {
    const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const jar = new CookieJar({ cookie: "abc", cookieSetAt: fiveMinAgo });
    const status = jar.getStatus();
    expect(status.source).toBe("env");
    expect(status.ageMinutes).toBeGreaterThanOrEqual(4);
    expect(status.ageMinutes).toBeLessThanOrEqual(6);
    expect(status.isExpired).toBe(false);
    expect(status.warning).toBeNull();
  });

  it("writes the timestamp file on first use and reports source 'file'", () => {
    const path = join(tmp, "set-at");
    expect(existsSync(path)).toBe(false);
    const jar = new CookieJar({ cookie: "xyz", timestampFile: path });
    const status = jar.getStatus();
    expect(existsSync(path)).toBe(true);
    expect(status.source).toBe("file");
    expect(status.ageMinutes).toBe(0);
    const stored = readFileSync(path, "utf-8").trim();
    expect(() => new Date(stored).toISOString()).not.toThrow();
  });

  it("fires the warning when age crosses warnDays threshold", () => {
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const logger = new MemoryLogger();
    const jar = new CookieJar({
      cookie: "abc",
      cookieSetAt: eightDaysAgo,
      warnDays: 7,
      maxAgeDays: 14,
      logger,
    });
    const status = jar.getStatus();
    expect(status.needsRefresh).toBe(true);
    expect(status.isExpired).toBe(false);
    expect(status.warning).toContain("expiring soon");
    expect(logger.records.some((r) => r.level === "warn")).toBe(true);
  });

  it("flips to isExpired once past maxAgeDays", () => {
    const fifteenDaysAgo = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
    const jar = new CookieJar({
      cookie: "abc",
      cookieSetAt: fifteenDaysAgo,
      warnDays: 7,
      maxAgeDays: 14,
    });
    const status = jar.getStatus();
    expect(status.isExpired).toBe(true);
    expect(status.warning).toContain("expired");
  });

  it("throws when constructed with an empty cookie", () => {
    expect(() => new CookieJar({ cookie: "" })).toThrow(/required/i);
  });

  it("cookieJarFromEnv reads READSHELF_SESSION_COOKIE or throws if missing", () => {
    const jar = cookieJarFromEnv({
      READSHELF_SESSION_COOKIE: "from-env",
      READSHELF_COOKIE_SET_AT: new Date().toISOString(),
    });
    expect(jar.getCookie()).toBe("from-env");
    expect(jar.getStatus().source).toBe("env");
    expect(() => cookieJarFromEnv({})).toThrow(/READSHELF_SESSION_COOKIE/);
  });
});
