/**
 * Session cookie jar.
 *
 * Loads the cookie from `READSHELF_SESSION_COOKIE` (env, preferred for
 * serverless) or from a timestamp file on disk (long-running mode). Tracks
 * `READSHELF_COOKIE_SET_AT` and emits a warning past `warnDays` (default 7)
 * and `isExpired: true` past `maxAgeDays` (default 14).
 *
 * The jar never writes the cookie value to disk — only the set-at timestamp.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { CookieStatus, Logger } from "./types.js";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 24 * 60 * MS_PER_MINUTE;

export interface CookieJarOptions {
  /** Raw cookie value. Required. */
  cookie: string;
  /** Optional path to a file storing the ISO-8601 set-at timestamp. */
  timestampFile?: string;
  /** Override the set-at timestamp (env-driven). Takes precedence over the file. */
  cookieSetAt?: string;
  /** Days at which the warning fires. Default: 7. */
  warnDays?: number;
  /** Days at which `isExpired` flips to true. Default: 14. */
  maxAgeDays?: number;
  /** Logger for warning emission. Optional. */
  logger?: Logger;
}

export class CookieJar {
  private readonly _cookie: string;
  private readonly _timestampFile: string | undefined;
  private readonly _explicitSetAt: string | undefined;
  private readonly _warnDays: number;
  private readonly _maxAgeDays: number;
  private readonly _logger: Logger | undefined;
  private readonly _source: "env" | "file" | "unknown";

  /** @param options - `cookie` is required; everything else is optional. */
  constructor(options: CookieJarOptions) {
    if (!options.cookie || options.cookie.length === 0) {
      throw new Error(
        "READSHELF_SESSION_COOKIE is required. Set it to your session_id cookie value from readshelf.example.com.",
      );
    }

    this._cookie = options.cookie;
    this._timestampFile = options.timestampFile;
    this._explicitSetAt = options.cookieSetAt;
    this._warnDays = options.warnDays ?? 7;
    this._maxAgeDays = options.maxAgeDays ?? 14;
    this._logger = options.logger;

    if (this._explicitSetAt !== undefined) {
      this._source = "env";
    } else if (this._timestampFile !== undefined) {
      this._source = "file";
    } else {
      this._source = "unknown";
    }
  }

  /** @returns The raw cookie value. Caller is trusted to redact in logs. */
  getCookie(): string {
    return this._cookie;
  }

  /**
   * Compute current cookie status: age, source, and warning state.
   * In file mode, the first call writes the current time to the timestamp file.
   * @returns A `CookieStatus` snapshot — safe to log (no cookie value inside).
   */
  getStatus(): CookieStatus {
    const setAtDate = this._resolveSetAtDate();
    const ageMs = Math.max(0, Date.now() - setAtDate.getTime());
    const ageMinutes = Math.floor(ageMs / MS_PER_MINUTE);
    const ageDays = ageMs / MS_PER_DAY;

    const remainingDays = this._maxAgeDays - ageDays;
    const expiresInMinutes = Math.max(0, Math.floor(remainingDays * 24 * 60));

    const isExpired = ageDays >= this._maxAgeDays;
    const needsRefresh = !isExpired && ageDays >= this._warnDays;

    let warning: string | null = null;
    if (isExpired) {
      warning = `Cookie expired — ${Math.floor(ageDays)} days old (max ${this._maxAgeDays}).`;
      this._logger?.warn(
        { ageDays: Math.floor(ageDays), maxAgeDays: this._maxAgeDays },
        "cookie expired",
      );
    } else if (needsRefresh) {
      warning = `Cookie expiring soon — ${Math.floor(remainingDays)} days remaining.`;
      this._logger?.warn(
        { ageDays: Math.floor(ageDays), remainingDays: Math.floor(remainingDays) },
        "cookie nearing expiry",
      );
    }

    return {
      ageMinutes,
      expiresInMinutes,
      source: this._source,
      needsRefresh,
      isExpired,
      warning,
    };
  }

  /**
   * Resolve the effective set-at date from the configured source.
   * Side-effect: in file mode, writes a fresh timestamp on first use.
   */
  private _resolveSetAtDate(): Date {
    if (this._explicitSetAt !== undefined) {
      const d = new Date(this._explicitSetAt);
      if (Number.isNaN(d.getTime())) return new Date();
      return d;
    }

    if (this._timestampFile !== undefined) {
      if (existsSync(this._timestampFile)) {
        const raw = readFileSync(this._timestampFile, "utf-8").trim();
        const d = new Date(raw);
        if (!Number.isNaN(d.getTime())) return d;
        // Corrupt content — overwrite with current time and treat as fresh.
        const now = new Date();
        writeFileSync(this._timestampFile, now.toISOString());
        return now;
      }
      // First run — record now.
      const now = new Date();
      writeFileSync(this._timestampFile, now.toISOString());
      return now;
    }

    // No source available — assume the cookie was just set.
    return new Date();
  }
}

/**
 * Build a CookieJar from process env. Reads `READSHELF_SESSION_COOKIE` (required)
 * and `READSHELF_COOKIE_SET_AT` (optional ISO-8601 timestamp).
 * @throws Error if `READSHELF_SESSION_COOKIE` is unset.
 */
export function cookieJarFromEnv(env: NodeJS.ProcessEnv = process.env): CookieJar {
  const cookie = env.READSHELF_SESSION_COOKIE;
  if (!cookie) {
    throw new Error(
      "READSHELF_SESSION_COOKIE environment variable is not set. " +
        "Set it to your session_id cookie value from readshelf.example.com.",
    );
  }
  return new CookieJar({
    cookie,
    cookieSetAt: env.READSHELF_COOKIE_SET_AT,
  });
}
