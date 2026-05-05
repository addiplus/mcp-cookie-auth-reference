/**
 * Resilient fetch client for cookie-authenticated endpoints.
 *
 * Layered retry policies on one `request()` entry point:
 *   1. 5xx → up to 3 retries with exponential backoff (1s / 2s / 4s).
 *   2. 401 → one re-auth attempt (via optional hook) + one retry; repeated 401 → AuthError.
 *   3. 429 → honors `Retry-After` (clamped to 30s).
 *
 * Schema validation runs after 2xx parse; mismatch throws SchemaDriftError
 * with a field-level diff.
 */

import type { z } from "zod";
import type { CookieJar } from "./cookie-jar.js";
import {
  AuthError,
  NetworkError,
  RateLimitError,
  SchemaDriftError,
  TargetUnreachableError,
} from "./errors.js";
import { formatZodIssues } from "./schemas.js";
import type { Logger } from "./types.js";

/** Hook invoked when the upstream returns 401. Returns true if re-auth succeeded. */
export type ReauthHook = () => Promise<boolean>;

/** Inject a fetch implementation (real `fetch` in prod, mock in tests). */
export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

export interface FetchClientOptions {
  /** Cookie jar — provides the session cookie on every request. */
  cookieJar: CookieJar;
  /** Base URL prefix for all requests (e.g. `https://readshelf.example.com`). */
  baseUrl: string;
  /** Optional re-auth hook. If absent, 401 always surfaces as `AuthError`. */
  reauth?: ReauthHook;
  /** Optional injected fetch (defaults to global `fetch`). Useful for tests. */
  fetchImpl?: FetchImpl;
  /** Optional logger. */
  logger?: Logger;
  /** Override base backoff (ms). Default: 1000. */
  backoffBaseMs?: number;
  /** Override max retries on 5xx. Default: 3. */
  maxRetries5xx?: number;
  /** Cap for `Retry-After` honoring (seconds). Default: 30. */
  retryAfterCapSeconds?: number;
}

export interface RequestOptions {
  /** HTTP method. Defaults to `GET`. */
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  /** Path appended to the base URL (e.g. `/list`). */
  path: string;
  /** Optional JSON body — will be stringified and Content-Type set. */
  body?: unknown;
  /** Optional query params. */
  query?: Record<string, string | number | undefined>;
  /** Extra headers (merged with cookie + Accept). */
  headers?: Record<string, string>;
}

export class FetchClient {
  private readonly _opts: Required<
    Omit<FetchClientOptions, "reauth" | "logger" | "fetchImpl">
  > & {
    reauth: ReauthHook | undefined;
    logger: Logger | undefined;
    fetchImpl: FetchImpl;
  };

  constructor(options: FetchClientOptions) {
    this._opts = {
      cookieJar: options.cookieJar,
      baseUrl: options.baseUrl.replace(/\/+$/, ""),
      reauth: options.reauth,
      fetchImpl: options.fetchImpl ?? ((input, init) => fetch(input, init)),
      logger: options.logger,
      backoffBaseMs: options.backoffBaseMs ?? 1_000,
      maxRetries5xx: options.maxRetries5xx ?? 3,
      retryAfterCapSeconds: options.retryAfterCapSeconds ?? 30,
    };
  }

  /**
   * Perform a request and validate the JSON response shape with zod.
   *
   * @param opts - Request shape (method/path/body/query/headers).
   * @param schema - Zod schema for the expected 2xx body.
   * @returns Parsed, validated body.
   * @throws AuthError | RateLimitError | SchemaDriftError | NetworkError | TargetUnreachableError
   */
  async request<T>(opts: RequestOptions, schema: z.ZodType<T>): Promise<T> {
    const url = this._buildUrl(opts.path, opts.query);
    const operation = `${opts.method ?? "GET"} ${opts.path}`;
    const response = await this._fetchWithRetries(url, operation, opts);

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (err) {
      throw new NetworkError(
        `Response was not valid JSON for ${operation}: ${(err as Error).message}`,
        operation,
        url,
        response.status,
      );
    }

    const result = schema.safeParse(parsed);
    if (!result.success) {
      const issues = formatZodIssues(result.error);
      this._opts.logger?.error(
        { operation, url, issues },
        "schema drift detected",
      );
      throw new SchemaDriftError(
        `Response shape changed for ${operation} — ${issues.length} field issue(s).`,
        operation,
        url,
        issues,
      );
    }

    return result.data;
  }

  /** Build a full URL with optional query string. */
  private _buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const base = this._opts.baseUrl + (path.startsWith("/") ? path : "/" + path);
    if (!query) return base;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined) params.set(k, String(v));
    }
    const qs = params.toString();
    return qs.length > 0 ? `${base}?${qs}` : base;
  }

  /**
   * Core retry loop. Returns the first acceptable response (2xx or thrown error).
   * Cookie is attached on every attempt so a re-auth can rotate it mid-loop.
   */
  private async _fetchWithRetries(
    url: string,
    operation: string,
    opts: RequestOptions,
  ): Promise<Response> {
    const max5xx = this._opts.maxRetries5xx;
    let attempt = 0;
    let triedReauth = false;

    while (true) {
      const init = this._buildInit(opts);
      const start = Date.now();
      let response: Response;
      try {
        response = await this._opts.fetchImpl(url, init);
      } catch (err) {
        const cause = (err as Error).message;
        this._opts.logger?.error({ operation, url, cause }, "target unreachable");
        throw new TargetUnreachableError(
          `Could not reach upstream for ${operation}: ${cause}`,
          operation,
          url,
          cause,
        );
      }

      const latencyMs = Date.now() - start;
      this._opts.logger?.debug(
        { operation, url, status: response.status, latencyMs, attempt },
        "request complete",
      );

      // Happy path
      if (response.ok) return response;

      // 401 → optional re-auth + one retry; otherwise AuthError
      if (response.status === 401) {
        if (!triedReauth && this._opts.reauth) {
          triedReauth = true;
          this._opts.logger?.info({ operation, url }, "attempting re-auth on 401");
          const ok = await this._opts.reauth().catch(() => false);
          if (ok) continue;
        }
        const s = this._opts.cookieJar.getStatus();
        throw new AuthError(
          `Authentication rejected for ${operation}. Cookie is ${s.ageMinutes} minutes old; refresh may be required.`,
          operation, url, s.ageMinutes,
        );
      }

      // 429 → honor Retry-After (capped)
      if (response.status === 429) {
        const retryAfter = parseRetryAfter(
          response.headers.get("Retry-After"),
          this._opts.retryAfterCapSeconds,
        );
        if (retryAfter !== null) {
          this._opts.logger?.warn({ operation, url, retryAfter }, "rate limited, sleeping");
          await sleep(retryAfter * 1000);
          continue;
        }
        throw new RateLimitError(
          `Rate limited on ${operation} and no Retry-After provided.`,
          operation, url, null,
        );
      }

      // 5xx → exponential backoff
      if (response.status >= 500 && response.status < 600) {
        if (attempt >= max5xx) {
          throw new NetworkError(
            `Upstream failed (${response.status}) for ${operation} after ${max5xx} retries.`,
            operation, url, response.status,
          );
        }
        const backoff = this._opts.backoffBaseMs * Math.pow(2, attempt);
        this._opts.logger?.warn(
          { operation, url, status: response.status, attempt, backoff },
          "5xx, retrying",
        );
        await sleep(backoff);
        attempt += 1;
        continue;
      }

      // Other 4xx → fail fast
      throw new NetworkError(
        `Unexpected status ${response.status} for ${operation}.`,
        operation, url, response.status,
      );
    }
  }

  private _buildInit(opts: RequestOptions): RequestInit {
    const headers: Record<string, string> = {
      Accept: "application/json",
      Cookie: `session_id=${this._opts.cookieJar.getCookie()}`,
      ...(opts.headers ?? {}),
    };
    const init: RequestInit = {
      method: opts.method ?? "GET",
      headers,
    };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }
    return init;
  }
}

/** Parse a `Retry-After` header (seconds or HTTP date) into a clamped seconds value. */
export function parseRetryAfter(raw: string | null, capSeconds: number): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const asNumber = Number(trimmed);
  if (!Number.isNaN(asNumber)) return Math.max(0, Math.min(capSeconds, Math.floor(asNumber)));
  const asDate = new Date(trimmed);
  if (!Number.isNaN(asDate.getTime())) {
    return Math.max(0, Math.min(capSeconds, Math.floor((asDate.getTime() - Date.now()) / 1000)));
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
