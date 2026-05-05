/**
 * MCP tool registration for the ReadShelf reference server.
 *
 * Six tools — five wrap upstream operations, plus `get_cookie_status` for
 * diagnostics. Every handler validates inputs via zod, calls FetchClient
 * with the matching response schema, and rewrites typed errors into stable
 * MCP text content. Cookies never appear in returned text.
 */

import { z } from "zod";
import type { CookieJar } from "./cookie-jar.js";
import {
  AuthError,
  NetworkError,
  RateLimitError,
  SchemaDriftError,
  TargetUnreachableError,
} from "./errors.js";
import type { FetchClient } from "./fetch-client.js";
import {
  AddResponseSchema,
  FinishResponseSchema,
  ItemDetailResponseSchema,
  ListResponseSchema,
  SearchResponseSchema,
} from "./schemas.js";

// MCP server interface — typed loosely because the SDK's exact type lives in
// `@modelcontextprotocol/sdk/server/mcp.js`. The constraint is `.tool()` exists.
interface McpServerLike {
  tool: (
    name: string,
    description: string,
    schemaOrHandler: unknown,
    handler?: unknown,
  ) => void;
}

/** MCP content payload helpers. */
function textResult(text: string): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text }] };
}

function errorResult(text: string): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  return { content: [{ type: "text", text }], isError: true };
}

/** Translate a typed error into a stable user-facing string. */
function describeError(err: unknown, cookieJar: CookieJar): string {
  if (err instanceof AuthError) {
    const s = cookieJar.getStatus();
    return `Authentication failed (${err.operation}). Cookie age: ${s.ageMinutes} minutes (source: ${s.source}). Refresh READSHELF_SESSION_COOKIE.`;
  }
  if (err instanceof RateLimitError) {
    return `Rate limited on ${err.operation}. ${err.retryAfterSeconds !== null ? `Retry after ${err.retryAfterSeconds}s.` : "No Retry-After header was provided."}`;
  }
  if (err instanceof SchemaDriftError) {
    const head = err.issues.slice(0, 5).join("; ");
    const extra = err.issues.length > 5 ? ` … (+${err.issues.length - 5} more)` : "";
    return `Upstream response shape changed for ${err.operation}. ${err.issues.length} issue(s): ${head}${extra}`;
  }
  if (err instanceof NetworkError) {
    return `Network failure on ${err.operation} (status ${err.status ?? "unknown"}): ${err.message}`;
  }
  if (err instanceof TargetUnreachableError) {
    return `Upstream unreachable on ${err.operation}: ${err.reason}`;
  }
  if (err instanceof Error) return `Unexpected error: ${err.message}`;
  return `Unexpected error: ${String(err)}`;
}

/**
 * Register all six MCP tools on the provided server.
 *
 * @param server - The MCP server instance to register tools on.
 * @param fetchClient - Configured fetch client wired to the cookie jar and base URL.
 * @param cookieJar - Cookie jar (used for `get_cookie_status` and error context).
 */
export function registerTools(
  server: McpServerLike,
  fetchClient: FetchClient,
  cookieJar: CookieJar,
): void {
  // ── get_cookie_status ────────────────────────────────────────────
  server.tool(
    "get_cookie_status",
    "Inspect the local session cookie's age, source, and expiry warning state. Does not contact upstream.",
    {},
    async () => {
      try {
        const status = cookieJar.getStatus();
        const lines = [
          `Cookie source: ${status.source}`,
          `Age: ${status.ageMinutes} minute(s)`,
          status.expiresInMinutes !== null
            ? `Expires in: ${status.expiresInMinutes} minute(s)`
            : `Expiry: not configured`,
          `Status: ${status.isExpired ? "EXPIRED" : status.needsRefresh ? "REFRESH RECOMMENDED" : "OK"}`,
        ];
        if (status.warning) lines.push(`Warning: ${status.warning}`);
        return textResult(lines.join("\n"));
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );

  // ── list_reading_list ────────────────────────────────────────────
  server.tool(
    "list_reading_list",
    "List items in your ReadShelf reading list, optionally filtered by status.",
    {
      status: z
        .enum(["unread", "reading", "finished"])
        .optional()
        .describe("Filter by item status."),
    },
    async ({ status }: { status?: "unread" | "reading" | "finished" }) => {
      try {
        const data = await fetchClient.request(
          { path: "/list", query: { status } },
          ListResponseSchema,
        );
        if (data.items.length === 0) return textResult("Reading list is empty.");
        const lines = data.items.map(
          (i) =>
            `- [${i.status}] ${i.title}${i.author ? ` — ${i.author}` : ""} (${i.kind}, id: ${i.id})`,
        );
        return textResult(`Found ${data.items.length} item(s):\n\n${lines.join("\n")}`);
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );

  // ── add_to_list ──────────────────────────────────────────────────
  server.tool(
    "add_to_list",
    "Add a new item to your ReadShelf reading list by URL.",
    {
      url: z.string().min(1).describe("URL of the item to add."),
      title: z.string().optional().describe("Optional title override."),
    },
    async ({ url, title }: { url: string; title?: string }) => {
      try {
        const data = await fetchClient.request(
          { method: "POST", path: "/add", body: { url, title } },
          AddResponseSchema,
        );
        const a = data.added;
        return textResult(
          `Added: "${a.title}"${a.author ? ` — ${a.author}` : ""} (${a.kind}, id: ${a.id})`,
        );
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );

  // ── mark_finished ────────────────────────────────────────────────
  server.tool(
    "mark_finished",
    "Mark a reading-list item as finished.",
    {
      id: z.string().min(1).describe("ID of the item to mark finished."),
    },
    async ({ id }: { id: string }) => {
      try {
        const data = await fetchClient.request(
          { method: "POST", path: `/finish/${encodeURIComponent(id)}` },
          FinishResponseSchema,
        );
        return textResult(`Marked finished: "${data.updated.title}" (id: ${data.updated.id})`);
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );

  // ── search_library ──────────────────────────────────────────────
  server.tool(
    "search_library",
    "Search ReadShelf items by title, author, or tag.",
    {
      query: z.string().min(1).describe("Search query."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("Max results (1–50). Default 10."),
    },
    async ({ query, limit }: { query: string; limit?: number }) => {
      try {
        const data = await fetchClient.request(
          { path: "/search", query: { q: query, limit: limit ?? 10 } },
          SearchResponseSchema,
        );
        if (data.results.length === 0) {
          return textResult(`No results for "${query}".`);
        }
        const lines = data.results.map(
          (r) =>
            `- ${r.title}${r.author ? ` — ${r.author}` : ""} (${r.kind}, ${r.status}, id: ${r.id})`,
        );
        return textResult(
          `Found ${data.results.length} result(s) for "${query}":\n\n${lines.join("\n")}`,
        );
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );

  // ── get_item_details ────────────────────────────────────────────
  server.tool(
    "get_item_details",
    "Fetch full detail for a single ReadShelf item by id.",
    {
      id: z.string().min(1).describe("Item id."),
    },
    async ({ id }: { id: string }) => {
      try {
        const data = await fetchClient.request(
          { path: `/items/${encodeURIComponent(id)}` },
          ItemDetailResponseSchema,
        );
        const i = data.item;
        const parts = [
          `# ${i.title}`,
          i.author ? `**Author:** ${i.author}` : null,
          `**Kind:** ${i.kind}`,
          `**Status:** ${i.status}`,
          i.url ? `**URL:** ${i.url}` : null,
          i.estimatedMinutes !== null ? `**Estimated read:** ${i.estimatedMinutes} min` : null,
          i.tags.length > 0 ? `**Tags:** ${i.tags.join(", ")}` : null,
          i.notes ? `\n${i.notes}` : null,
        ].filter(Boolean);
        return textResult(parts.join("\n"));
      } catch (err) {
        return errorResult(describeError(err, cookieJar));
      }
    },
  );
}
