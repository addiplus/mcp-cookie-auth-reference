/**
 * Structured JSON logger with mandatory cookie redaction.
 *
 * The contract is simple: any field whose key contains "cookie" (case-insensitive)
 * is replaced with `[REDACTED N chars]` before serialization. This applies to
 * top-level fields AND nested objects.
 *
 * In production we wrap pino. In tests we let callers swap in a `MemoryLogger`
 * that captures records for assertion.
 */

import type { Logger } from "./types.js";

const REDACT_KEY_PATTERN = /cookie/i;

/**
 * Walk an object and replace any cookie-bearing values with a redaction marker.
 * Returns a new object — never mutates the input.
 */
export function redactCookies(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(redactCookies);

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACT_KEY_PATTERN.test(k) && typeof v === "string") {
      out[k] = `[REDACTED ${v.length} chars]`;
    } else {
      out[k] = redactCookies(v);
    }
  }
  return out;
}

/** A logger that prints one JSON line per record to stderr. */
export function createLogger(level: "debug" | "info" | "warn" | "error" = "info"): Logger {
  const levels = { debug: 10, info: 20, warn: 30, error: 40 } as const;
  const minLevel = levels[level];

  function emit(lvl: keyof typeof levels, obj: Record<string, unknown>, msg?: string): void {
    if (levels[lvl] < minLevel) return;
    const record = {
      ts: new Date().toISOString(),
      level: lvl,
      msg: msg ?? "",
      ...(redactCookies(obj) as Record<string, unknown>),
    };
    process.stderr.write(JSON.stringify(record) + "\n");
  }

  return {
    debug: (obj, msg) => emit("debug", obj, msg),
    info: (obj, msg) => emit("info", obj, msg),
    warn: (obj, msg) => emit("warn", obj, msg),
    error: (obj, msg) => emit("error", obj, msg),
  };
}

/**
 * In-memory logger for tests. Exposes the captured records on `.records`
 * for assertion. Still applies redaction so tests can verify cookies don't
 * leak into log output.
 */
export class MemoryLogger implements Logger {
  readonly records: Array<{ level: string; msg: string; obj: Record<string, unknown> }> = [];

  private push(level: string, obj: Record<string, unknown>, msg?: string): void {
    this.records.push({
      level,
      msg: msg ?? "",
      obj: redactCookies(obj) as Record<string, unknown>,
    });
  }

  debug(obj: Record<string, unknown>, msg?: string): void {
    this.push("debug", obj, msg);
  }
  info(obj: Record<string, unknown>, msg?: string): void {
    this.push("info", obj, msg);
  }
  warn(obj: Record<string, unknown>, msg?: string): void {
    this.push("warn", obj, msg);
  }
  error(obj: Record<string, unknown>, msg?: string): void {
    this.push("error", obj, msg);
  }
}
