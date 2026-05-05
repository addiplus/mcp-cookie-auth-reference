/**
 * Shared types for the cookie-auth reference MCP server.
 *
 * The fictional ReadShelf service is a reading-list manager with no public API.
 * All interactions go through a session cookie.
 */

/** A single reading-list item (summary form returned by list/search). */
export interface ReadingItem {
  id: string;
  title: string;
  author: string | null;
  url: string | null;
  kind: "article" | "book" | "paper";
  status: "unread" | "reading" | "finished";
  addedAt: string;
}

/** Reading-list item with full detail (returned by get_item_details). */
export interface ReadingItemDetail extends ReadingItem {
  notes: string | null;
  tags: string[];
  estimatedMinutes: number | null;
  finishedAt: string | null;
}

/** Status snapshot of the session cookie. */
export interface CookieStatus {
  /** How old the cookie is in minutes (rounded down). */
  ageMinutes: number;
  /** Minutes until expiry, or null if no max-age is configured. */
  expiresInMinutes: number | null;
  /** Where the cookie was loaded from. */
  source: "env" | "file" | "unknown";
  /** True if past the warning threshold. */
  needsRefresh: boolean;
  /** True if past the max-age threshold. */
  isExpired: boolean;
  /** Human-readable warning if any threshold tripped, else null. */
  warning: string | null;
}

/** Options accepted by the public `createServer` factory. */
export interface CreateServerOptions {
  /** Loaded session jar (already populated). */
  cookieJar: import("./cookie-jar.js").CookieJar;
  /** Configured fetch client (already wired to the cookie jar). */
  fetchClient: import("./fetch-client.js").FetchClient;
  /** Base URL for the upstream target (e.g. `https://readshelf.example.com`). */
  baseUrl: string;
}

/** Logger contract — minimal subset of pino we depend on. */
export interface Logger {
  info(obj: Record<string, unknown>, msg?: string): void;
  warn(obj: Record<string, unknown>, msg?: string): void;
  error(obj: Record<string, unknown>, msg?: string): void;
  debug(obj: Record<string, unknown>, msg?: string): void;
}
