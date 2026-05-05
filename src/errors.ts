/**
 * Typed error taxonomy.
 *
 * Each error carries enough context (URL, operation, cookie state) to make
 * upstream incidents debuggable from log lines alone. Cookies are NEVER
 * embedded in error messages — see `logger.ts` for the redaction policy.
 */

/** Base class — every error this package throws extends this. */
export class BaseUpstreamError extends Error {
  /** Human-readable operation that failed (e.g. `"GET /list"`). */
  readonly operation: string;
  /** Full URL the request was aimed at (cookies stripped). */
  readonly url: string | null;

  constructor(message: string, operation: string, url: string | null = null) {
    super(message);
    this.name = this.constructor.name;
    this.operation = operation;
    this.url = url;
  }
}

/** Thrown when the upstream session is rejected (401/403). */
export class AuthError extends BaseUpstreamError {
  readonly cookieAgeMinutes: number | null;
  constructor(message: string, operation: string, url: string | null, cookieAgeMinutes: number | null) {
    super(message, operation, url);
    this.cookieAgeMinutes = cookieAgeMinutes;
  }
}

/** Thrown on 429 after retry exhaustion; carries advertised `retryAfterSeconds`. */
export class RateLimitError extends BaseUpstreamError {
  readonly retryAfterSeconds: number | null;
  constructor(message: string, operation: string, url: string | null, retryAfterSeconds: number | null) {
    super(message, operation, url);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Thrown when a 2xx response parses as JSON but does not match the expected
 * zod schema. The `issues` array is the formatted zod issue list.
 */
export class SchemaDriftError extends BaseUpstreamError {
  readonly issues: string[];
  constructor(message: string, operation: string, url: string | null, issues: string[]) {
    super(message, operation, url);
    this.issues = issues;
  }
}

/** Thrown on 5xx after retries, or on JSON parse failure of a 2xx body. */
export class NetworkError extends BaseUpstreamError {
  readonly status: number | null;
  constructor(message: string, operation: string, url: string | null, status: number | null) {
    super(message, operation, url);
    this.status = status;
  }
}

/** Thrown when the upstream cannot be reached (DNS / ECONNREFUSED / timeout). */
export class TargetUnreachableError extends BaseUpstreamError {
  readonly reason: string;
  constructor(message: string, operation: string, url: string | null, reason: string) {
    super(message, operation, url);
    this.reason = reason;
  }
}
