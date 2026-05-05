/**
 * Fixture data for the ReadShelf mock target.
 *
 * 5 articles, 3 books, 2 papers — all titles, authors, and URLs are fictional
 * and exist only to give the mock something concrete to return.
 */

import type { ReadingItemDetail } from "../src/types.js";

const A = (
  id: string,
  title: string,
  author: string | null,
  url: string | null,
  status: ReadingItemDetail["status"],
  addedAt: string,
  notes: string | null,
  tags: string[],
  estimatedMinutes: number | null,
  finishedAt: string | null,
): ReadingItemDetail => ({
  id,
  title,
  author,
  url,
  kind: "article",
  status,
  addedAt,
  notes,
  tags,
  estimatedMinutes,
  finishedAt,
});

const B = (
  id: string,
  title: string,
  author: string,
  status: ReadingItemDetail["status"],
  addedAt: string,
  notes: string | null,
  tags: string[],
  estimatedMinutes: number,
  finishedAt: string | null,
): ReadingItemDetail => ({
  id,
  title,
  author,
  url: null,
  kind: "book",
  status,
  addedAt,
  notes,
  tags,
  estimatedMinutes,
  finishedAt,
});

const P = (
  id: string,
  title: string,
  author: string,
  url: string,
  status: ReadingItemDetail["status"],
  addedAt: string,
  notes: string | null,
  tags: string[],
  estimatedMinutes: number,
  finishedAt: string | null,
): ReadingItemDetail => ({
  id,
  title,
  author,
  url,
  kind: "paper",
  status,
  addedAt,
  notes,
  tags,
  estimatedMinutes,
  finishedAt,
});

export const FIXTURES: ReadingItemDetail[] = [
  A("art-001", "Designing for Recoverable State", "Mara Whitlock", "https://example.invalid/articles/recoverable-state", "unread", "2026-04-12T10:14:00.000Z", "Saved from a friend's recommendation.", ["systems", "reliability"], 18, null),
  A("art-002", "Backpressure Without Tears", "Inder Pal Singh", "https://example.invalid/articles/backpressure", "reading", "2026-04-15T08:02:00.000Z", null, ["systems", "queues"], 22, null),
  A("art-003", "What Actually Breaks at 3am", "Yvonne Castille", "https://example.invalid/articles/breaks-at-3am", "finished", "2026-03-30T18:55:00.000Z", "Reread — second pass surfaced the rate-limit anti-pattern.", ["incidents", "on-call"], 15, "2026-04-01T20:11:00.000Z"),
  A("art-004", "The Quiet Cost of Schemaless JSON", "Dimitri Sokolov", "https://example.invalid/articles/schemaless-cost", "unread", "2026-04-22T09:30:00.000Z", null, ["data", "validation"], 12, null),
  A("art-005", "Cookies Are Not Tokens", "Neela Ramirez", "https://example.invalid/articles/cookies-not-tokens", "unread", "2026-04-25T14:48:00.000Z", null, ["auth", "security"], 9, null),
  B("bk-001", "The Patient Tortoise", "Felix Quigley", "reading", "2026-02-10T00:00:00.000Z", "Borrowed from the library; due back end of May.", ["fiction", "novella"], 240, null),
  B("bk-002", "Notes on Deliberate Ambiguity", "Hester Aoki", "unread", "2026-04-01T00:00:00.000Z", null, ["essays"], 320, null),
  B("bk-003", "Architecture of Mistakes", "Owen Brindle", "finished", "2025-11-04T00:00:00.000Z", "Foundational. Re-reading chapters 3 and 7 every quarter.", ["architecture", "systems"], 410, "2026-01-19T00:00:00.000Z"),
  P("pap-001", "Survivable Sessions in Hostile Networks", "Petra Olawale et al.", "https://example.invalid/papers/survivable-sessions.pdf", "unread", "2026-04-19T11:00:00.000Z", null, ["security", "networking"], 55, null),
  P("pap-002", "On the Pragmatics of Fictional APIs", "Gunnar Tsouroupakis", "https://example.invalid/papers/fictional-apis.pdf", "reading", "2026-04-08T16:24:00.000Z", "Cited 3x in my current draft.", ["theory", "mcp"], 38, null),
];

/** Strip detail fields to produce the "list" shape (no notes, tags, estimatedMinutes). */
export function toSummary(item: ReadingItemDetail): {
  id: string;
  title: string;
  author: string | null;
  url: string | null;
  kind: ReadingItemDetail["kind"];
  status: ReadingItemDetail["status"];
  addedAt: string;
} {
  return {
    id: item.id,
    title: item.title,
    author: item.author,
    url: item.url,
    kind: item.kind,
    status: item.status,
    addedAt: item.addedAt,
  };
}
