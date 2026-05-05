#!/usr/bin/env node
/**
 * Stdio entry point for the ReadShelf reference MCP server.
 *
 * Reads configuration from environment variables, builds the cookie jar,
 * fetch client, and MCP server, then connects the stdio transport. Logs
 * one JSON line on startup and shutdown.
 *
 * Required env:
 *   READSHELF_SESSION_COOKIE   - session_id cookie value from readshelf.example.com
 *
 * Optional env:
 *   READSHELF_BASE_URL         - upstream base URL (default: https://readshelf.example.com)
 *   READSHELF_COOKIE_SET_AT    - ISO-8601 timestamp the cookie was issued
 *   READSHELF_COOKIE_TIMESTAMP_FILE - file path for set-at tracking (long-running mode)
 *   LOG_LEVEL                  - debug | info | warn | error (default: info)
 */

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CookieJar } from "./cookie-jar.js";
import { FetchClient } from "./fetch-client.js";
import { createLogger } from "./logger.js";
import { createServer } from "./server.js";

const DEFAULT_BASE_URL = "https://readshelf.example.com";

async function main(): Promise<void> {
  const logger = createLogger(
    (process.env.LOG_LEVEL as "debug" | "info" | "warn" | "error" | undefined) ?? "info",
  );

  const cookie = process.env.READSHELF_SESSION_COOKIE;
  if (!cookie) {
    logger.error(
      { envVar: "READSHELF_SESSION_COOKIE" },
      "missing required environment variable",
    );
    process.exit(1);
  }

  const cookieJar = new CookieJar({
    cookie,
    timestampFile: process.env.READSHELF_COOKIE_TIMESTAMP_FILE,
    cookieSetAt: process.env.READSHELF_COOKIE_SET_AT,
    logger,
  });

  const fetchClient = new FetchClient({
    cookieJar,
    baseUrl: process.env.READSHELF_BASE_URL ?? DEFAULT_BASE_URL,
    logger,
  });

  const server = createServer({ cookieJar, fetchClient });
  const transport = new StdioServerTransport();
  await server.connect(transport);

  const status = cookieJar.getStatus();
  logger.info(
    {
      baseUrl: process.env.READSHELF_BASE_URL ?? DEFAULT_BASE_URL,
      cookieAgeMinutes: status.ageMinutes,
      cookieSource: status.source,
      tools: 6,
    },
    "stdio transport ready",
  );

  // Graceful shutdown
  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, "shutting down");
    try {
      await server.close();
    } catch {
      /* swallow */
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  process.stderr.write(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: "error",
      msg: "fatal startup error",
      error: (err as Error).message,
    }) + "\n",
  );
  process.exit(1);
});
