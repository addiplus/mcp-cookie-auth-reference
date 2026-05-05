import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CookieJar } from "../src/cookie-jar.js";
import { AuthError, NetworkError, SchemaDriftError } from "../src/errors.js";
import { FetchClient, parseRetryAfter } from "../src/fetch-client.js";
import { MemoryLogger } from "../src/logger.js";

const ItemsSchema = z.object({ items: z.array(z.string()) }).passthrough();

function makeJar(): CookieJar {
  return new CookieJar({ cookie: "test-cookie", cookieSetAt: new Date().toISOString() });
}

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("FetchClient", () => {
  it("returns parsed body on a 200 happy path", async () => {
    const calls: string[] = [];
    const fetchImpl = async (url: string): Promise<Response> => {
      calls.push(url);
      return jsonResponse(200, { items: ["a", "b"] });
    };
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
    });
    const data = await client.request({ path: "/list" }, ItemsSchema);
    expect(data).toEqual({ items: ["a", "b"] });
    expect(calls).toEqual(["https://readshelf.example.com/list"]);
  });

  it("retries once after re-auth on 401 and succeeds", async () => {
    let n = 0;
    let reauthCalled = 0;
    const fetchImpl = async (): Promise<Response> => {
      n += 1;
      if (n === 1) return jsonResponse(401, { error: "unauthorized" });
      return jsonResponse(200, { items: ["ok"] });
    };
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
      reauth: async () => {
        reauthCalled += 1;
        return true;
      },
    });
    const data = await client.request({ path: "/list" }, ItemsSchema);
    expect(data.items).toEqual(["ok"]);
    expect(reauthCalled).toBe(1);
    expect(n).toBe(2);
  });

  it("throws AuthError on second 401 even after re-auth", async () => {
    const fetchImpl = async (): Promise<Response> => jsonResponse(401, { error: "nope" });
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
      reauth: async () => true,
    });
    await expect(client.request({ path: "/list" }, ItemsSchema)).rejects.toBeInstanceOf(
      AuthError,
    );
  });

  it("honors Retry-After on 429 and then succeeds", async () => {
    let n = 0;
    const fetchImpl = async (): Promise<Response> => {
      n += 1;
      if (n === 1) return jsonResponse(429, { error: "slow down" }, { "Retry-After": "0" });
      return jsonResponse(200, { items: ["ok"] });
    };
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
      retryAfterCapSeconds: 1,
    });
    const data = await client.request({ path: "/list" }, ItemsSchema);
    expect(data.items).toEqual(["ok"]);
    expect(n).toBe(2);
  });

  it("retries 5xx 3 times with exponential backoff then throws NetworkError", async () => {
    let n = 0;
    const fetchImpl = async (): Promise<Response> => {
      n += 1;
      return jsonResponse(503, { error: "down" });
    };
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
      backoffBaseMs: 1, // keep test fast
      maxRetries5xx: 3,
    });
    await expect(client.request({ path: "/list" }, ItemsSchema)).rejects.toBeInstanceOf(
      NetworkError,
    );
    expect(n).toBe(4); // initial + 3 retries
  });

  it("throws SchemaDriftError when the body shape mismatches", async () => {
    const fetchImpl = async (): Promise<Response> => jsonResponse(200, { wrong: "shape" });
    const client = new FetchClient({
      cookieJar: makeJar(),
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
    });
    await expect(client.request({ path: "/list" }, ItemsSchema)).rejects.toBeInstanceOf(
      SchemaDriftError,
    );
  });

  it("never embeds cookie value in log records", async () => {
    const logger = new MemoryLogger();
    const cookieJar = new CookieJar({
      cookie: "supersecret-12345",
      cookieSetAt: new Date().toISOString(),
      logger,
    });
    const fetchImpl = async (): Promise<Response> => jsonResponse(200, { items: [] });
    const client = new FetchClient({
      cookieJar,
      baseUrl: "https://readshelf.example.com",
      fetchImpl,
      logger,
    });
    await client.request({ path: "/list" }, ItemsSchema);
    const flattened = JSON.stringify(logger.records);
    expect(flattened).not.toContain("supersecret-12345");
  });

  it("parseRetryAfter clamps numeric seconds and rejects garbage", () => {
    expect(parseRetryAfter("5", 30)).toBe(5);
    expect(parseRetryAfter("9999", 30)).toBe(30);
    expect(parseRetryAfter("not-a-number", 30)).toBeNull();
  });
});
