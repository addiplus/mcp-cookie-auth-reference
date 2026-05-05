import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "@hono/node-server";
import type { AddressInfo } from "node:net";
import { CookieJar } from "../src/cookie-jar.js";
import { FetchClient } from "../src/fetch-client.js";
import { buildMockTarget } from "../mock-target/server.js";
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

describe("integration: MCP tools <-> Hono mock target", () => {
  let baseUrl: string;
  let stop: () => void;
  let sessionCookie = "";

  beforeAll(async () => {
    const app = buildMockTarget();
    const server = serve({ fetch: app.fetch, port: 0 });
    await new Promise<void>((resolve) => server.on("listening", resolve));
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    stop = () => server.close();

    // Login flow — capture the session_id the mock issues.
    const loginRes = await fetch(`${baseUrl}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "demo", password: "demo" }),
    });
    expect(loginRes.status).toBe(200);
    const setCookie = loginRes.headers.get("set-cookie") ?? "";
    const match = /session_id=([^;]+)/.exec(setCookie);
    expect(match).not.toBeNull();
    sessionCookie = match![1]!;
  });

  afterAll(() => {
    stop?.();
  });

  it("registers six tools and lists fixture items end-to-end", async () => {
    const cookieJar = new CookieJar({
      cookie: sessionCookie,
      cookieSetAt: new Date().toISOString(),
    });
    const fetchClient = new FetchClient({ cookieJar, baseUrl });

    const stub = new StubServer();
    registerTools(stub, fetchClient, cookieJar);

    expect(stub.tools.size).toBe(6);

    const list = stub.tools.get("list_reading_list")!.handler;
    const result = await list({});
    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toMatch(/Found \d+ item\(s\)/);
  });

  it("can add an item, then mark it finished", async () => {
    const cookieJar = new CookieJar({
      cookie: sessionCookie,
      cookieSetAt: new Date().toISOString(),
    });
    const fetchClient = new FetchClient({ cookieJar, baseUrl });
    const stub = new StubServer();
    registerTools(stub, fetchClient, cookieJar);

    const add = stub.tools.get("add_to_list")!.handler;
    const addResult = await add({
      url: "https://example.invalid/integration-test",
      title: "Integration test item",
    });
    expect(addResult.isError).toBeUndefined();
    const idMatch = /id: (usr-\d+)/.exec(addResult.content[0]!.text);
    expect(idMatch).not.toBeNull();
    const newId = idMatch![1]!;

    const finish = stub.tools.get("mark_finished")!.handler;
    const finishResult = await finish({ id: newId });
    expect(finishResult.isError).toBeUndefined();
    expect(finishResult.content[0]!.text).toContain("finished");
  });

  it("rejects requests with a bad cookie via AuthError surface", async () => {
    const cookieJar = new CookieJar({
      cookie: "definitely-not-the-session",
      cookieSetAt: new Date().toISOString(),
    });
    const fetchClient = new FetchClient({ cookieJar, baseUrl });
    const stub = new StubServer();
    registerTools(stub, fetchClient, cookieJar);

    const list = stub.tools.get("list_reading_list")!.handler;
    const result = await list({});
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Authentication failed");
  });
});
