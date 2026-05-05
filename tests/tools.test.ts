import { describe, expect, it, beforeEach } from "vitest";
import { CookieJar } from "../src/cookie-jar.js";
import { FetchClient } from "../src/fetch-client.js";
import { registerTools } from "../src/tools.js";

interface RegisteredTool {
  handler: (args: Record<string, unknown>) => Promise<{
    content: Array<{ type: "text"; text: string }>;
    isError?: true;
  }>;
}

class StubServer {
  readonly tools = new Map<string, RegisteredTool>();
  tool(name: string, _description: string, schemaOrHandler: unknown, handler?: unknown): void {
    const h = (typeof handler === "function" ? handler : schemaOrHandler) as RegisteredTool["handler"];
    this.tools.set(name, { handler: h });
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("MCP tool registration", () => {
  let server: StubServer;
  let cookieJar: CookieJar;
  let fetchClient: FetchClient;
  let lastUrl = "";
  let lastInit: RequestInit | undefined;
  let nextResponse: () => Response;

  beforeEach(() => {
    cookieJar = new CookieJar({
      cookie: "test-token",
      cookieSetAt: new Date().toISOString(),
    });
    fetchClient = new FetchClient({
      cookieJar,
      baseUrl: "https://readshelf.example.com",
      fetchImpl: async (url, init) => {
        lastUrl = url;
        lastInit = init;
        return nextResponse();
      },
    });
    server = new StubServer();
    registerTools(server, fetchClient, cookieJar);
  });

  it("registers all six expected tools", () => {
    const expected = [
      "get_cookie_status",
      "list_reading_list",
      "add_to_list",
      "mark_finished",
      "search_library",
      "get_item_details",
    ];
    for (const name of expected) {
      expect(server.tools.has(name)).toBe(true);
    }
  });

  it("get_cookie_status returns age and source without contacting upstream", async () => {
    nextResponse = () => {
      throw new Error("upstream should not be called");
    };
    const handler = server.tools.get("get_cookie_status")!.handler;
    const result = await handler({});
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("source: env");
  });

  it("list_reading_list happy path returns formatted list", async () => {
    nextResponse = () =>
      jsonResponse(200, {
        items: [
          {
            id: "art-001",
            title: "Test article",
            author: "A. Tester",
            url: "https://example.invalid/x",
            kind: "article",
            status: "unread",
            addedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      });
    const handler = server.tools.get("list_reading_list")!.handler;
    const result = await handler({ status: "unread" });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("Test article");
    expect(lastUrl).toContain("status=unread");
  });

  it("add_to_list POSTs and returns confirmation", async () => {
    nextResponse = () =>
      jsonResponse(200, {
        added: {
          id: "usr-200",
          title: "Manually added",
          author: null,
          url: "https://example.invalid/z",
          kind: "article",
          status: "unread",
          addedAt: new Date().toISOString(),
        },
      });
    const handler = server.tools.get("add_to_list")!.handler;
    const result = await handler({ url: "https://example.invalid/z" });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("Added:");
    expect(lastInit?.method).toBe("POST");
    expect(lastInit?.body).toContain("https://example.invalid/z");
  });

  it("mark_finished encodes the id and confirms", async () => {
    nextResponse = () =>
      jsonResponse(200, {
        updated: {
          id: "art 003",
          title: "Has space",
          author: null,
          url: null,
          kind: "article",
          status: "finished",
          addedAt: "2026-01-01T00:00:00.000Z",
        },
      });
    const handler = server.tools.get("mark_finished")!.handler;
    const result = await handler({ id: "art 003" });
    expect(result.isError).toBeUndefined();
    expect(lastUrl).toContain("/finish/art%20003");
    expect(result.content[0]!.text).toContain("finished");
  });

  it("search_library encodes query and returns results", async () => {
    nextResponse = () =>
      jsonResponse(200, {
        results: [
          {
            id: "bk-001",
            title: "Tortoise Hunt",
            author: "F. Q.",
            url: null,
            kind: "book",
            status: "reading",
            addedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      });
    const handler = server.tools.get("search_library")!.handler;
    const result = await handler({ query: "tortoise" });
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("Tortoise Hunt");
    expect(lastUrl).toContain("q=tortoise");
  });

  it("get_item_details returns markdown detail", async () => {
    nextResponse = () =>
      jsonResponse(200, {
        item: {
          id: "pap-001",
          title: "A Paper",
          author: "Dr. P.",
          url: "https://example.invalid/p.pdf",
          kind: "paper",
          status: "unread",
          addedAt: "2026-01-01T00:00:00.000Z",
          notes: "Important",
          tags: ["theory"],
          estimatedMinutes: 40,
          finishedAt: null,
        },
      });
    const handler = server.tools.get("get_item_details")!.handler;
    const result = await handler({ id: "pap-001" });
    expect(result.isError).toBeUndefined();
    const text = result.content[0]!.text;
    expect(text).toContain("# A Paper");
    expect(text).toContain("**Author:** Dr. P.");
    expect(text).toContain("Important");
  });

});
