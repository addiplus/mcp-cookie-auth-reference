/**
 * Hono mock target — pretends to be ReadShelf.
 *
 * Six endpoints: POST /login (sets session_id), GET /list, POST /add,
 * POST /finish/:id, GET /search, GET /items/:id. Default response format
 * is JSON; /list falls back to HTML on `Accept: text/html` to illustrate
 * the "no JSON API, scrape the HTML" pattern.
 *
 * Standalone runner: `npm run mock-target`.
 */

import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { FIXTURES, toSummary } from "./fixtures.js";
import type { ReadingItemDetail } from "../src/types.js";

const VALID_SESSION = "mock-session-token";

export interface MockTargetOptions {
  /** Username/password expected on /login. Defaults to demo/demo. */
  username?: string;
  password?: string;
}

/** Build a Hono app representing the mock ReadShelf target. */
export function buildMockTarget(options: MockTargetOptions = {}): Hono {
  const app = new Hono();
  const expectedUser = options.username ?? "demo";
  const expectedPass = options.password ?? "demo";

  // Local mutable copy of the fixture set so /add and /finish can mutate.
  const items: ReadingItemDetail[] = FIXTURES.map((i) => ({ ...i, tags: [...i.tags] }));
  let nextId = 100;

  // ── auth gate (every route except /login) ────────────────────
  app.use("*", async (c, next) => {
    if (c.req.path === "/login") return next();
    const cookieHeader = c.req.header("cookie") ?? "";
    if (!cookieHeader.includes(`session_id=${VALID_SESSION}`)) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    return next();
  });

  // ── POST /login ──────────────────────────────────────────────
  app.post("/login", async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { username?: string; password?: string }
      | null;
    if (!body || body.username !== expectedUser || body.password !== expectedPass) {
      return c.json({ error: "Invalid credentials" }, 401);
    }
    setCookie(c, "session_id", VALID_SESSION, {
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    });
    return c.json({ ok: true });
  });

  // ── GET /list ────────────────────────────────────────────────
  app.get("/list", (c) => {
    const status = c.req.query("status");
    const filtered = status
      ? items.filter((i) => i.status === status)
      : items;
    const summaries = filtered.map(toSummary);

    // Demonstrate HTML fallback for the "no JSON API" pattern.
    if ((c.req.header("accept") ?? "").includes("text/html")) {
      const rows = summaries
        .map(
          (s) =>
            `<tr><td>${s.id}</td><td>${s.title}</td><td>${s.kind}</td><td>${s.status}</td></tr>`,
        )
        .join("");
      return c.html(
        `<!doctype html><html><body><table data-readshelf="list">${rows}</table></body></html>`,
      );
    }

    return c.json({ items: summaries });
  });

  // ── POST /add ────────────────────────────────────────────────
  app.post("/add", async (c) => {
    const body = (await c.req.json().catch(() => null)) as
      | { url?: string; title?: string }
      | null;
    if (!body?.url) return c.json({ error: "url is required" }, 400);

    const item: ReadingItemDetail = {
      id: `usr-${nextId++}`,
      title: body.title ?? body.url,
      author: null,
      url: body.url,
      kind: "article",
      status: "unread",
      addedAt: new Date().toISOString(),
      notes: null,
      tags: [],
      estimatedMinutes: null,
      finishedAt: null,
    };
    items.push(item);
    return c.json({ added: toSummary(item) });
  });

  // ── POST /finish/:id ─────────────────────────────────────────
  app.post("/finish/:id", (c) => {
    const id = c.req.param("id");
    const item = items.find((i) => i.id === id);
    if (!item) return c.json({ error: "Not found" }, 404);
    item.status = "finished";
    item.finishedAt = new Date().toISOString();
    return c.json({ updated: toSummary(item) });
  });

  // ── GET /search ──────────────────────────────────────────────
  app.get("/search", (c) => {
    const q = (c.req.query("q") ?? "").toLowerCase().trim();
    const limit = Math.max(1, Math.min(50, Number(c.req.query("limit") ?? 10)));
    const results = items
      .filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          (i.author?.toLowerCase().includes(q) ?? false) ||
          i.tags.some((t) => t.toLowerCase().includes(q)),
      )
      .slice(0, limit)
      .map(toSummary);
    return c.json({ results });
  });

  // ── GET /items/:id ───────────────────────────────────────────
  app.get("/items/:id", (c) => {
    const id = c.req.param("id");
    const item = items.find((i) => i.id === id);
    if (!item) return c.json({ error: "Not found" }, 404);
    return c.json({ item });
  });

  return app;
}

// Standalone runner — only fires when invoked directly via tsx/bun.
const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  /server\.(ts|js)$/.test(process.argv[1].replace(/\\/g, "/"));

if (isDirectRun) {
  // Dynamic import keeps `@hono/node-server` out of the build path for
  // consumers who only need the Hono app shape.
  void (async () => {
    const { serve } = await import("@hono/node-server");
    const port = Number(process.env.PORT ?? 4178);
    const app = buildMockTarget();
    serve({ fetch: app.fetch, port }, (info) => {
      // eslint-disable-next-line no-console
      console.log(`Mock ReadShelf target listening on http://localhost:${info.port}`);
    });
  })();
}
