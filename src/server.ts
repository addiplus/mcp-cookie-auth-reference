/**
 * MCP server factory.
 *
 * Each call to `createServer` returns a fresh, fully-wired McpServer ready to
 * accept a transport (stdio in `index.ts`, or HTTP if you fork this for that).
 * No singletons — supports stateless HTTP where every request needs its own
 * server instance.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CookieJar } from "./cookie-jar.js";
import type { FetchClient } from "./fetch-client.js";
import { registerTools } from "./tools.js";

export interface CreateServerArgs {
  /** Pre-built cookie jar. */
  cookieJar: CookieJar;
  /** Pre-built fetch client (already wired to `cookieJar`). */
  fetchClient: FetchClient;
  /** Optional override for the server name advertised over MCP. */
  name?: string;
  /** Optional override for the server version advertised over MCP. */
  version?: string;
}

/**
 * Build a configured MCP server. Caller is responsible for connecting a transport.
 *
 * @param args - The server's runtime dependencies.
 * @returns The McpServer instance with all six tools registered.
 */
export function createServer(args: CreateServerArgs): McpServer {
  const server = new McpServer({
    name: args.name ?? "mcp-cookie-auth-reference",
    version: args.version ?? "0.1.0",
  });

  // The SDK's McpServer doesn't widen its `tool` signature in a way our
  // local helper type can match precisely without copying SDK internals.
  // We pass it through — the SDK validates the schema at registration.
  registerTools(server as unknown as Parameters<typeof registerTools>[0], args.fetchClient, args.cookieJar);

  return server;
}
