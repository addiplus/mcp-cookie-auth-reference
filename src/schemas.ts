/**
 * Zod schemas for validating ReadShelf response shapes.
 *
 * Purpose: catch upstream schema changes at the boundary so they surface as
 * a typed `SchemaDriftError` (with a field-level diff) instead of a cryptic
 * `Cannot read property of undefined` deep inside a tool handler.
 *
 * All object schemas use `.passthrough()` because we want to detect MISSING required
 * fields, not reject NEW fields the upstream might add over time.
 */

import { z } from "zod";

// ─── Reading item primitives ──────────────────────────────────────────

export const ReadingItemKindSchema = z.enum(["article", "book", "paper"]);
export const ReadingItemStatusSchema = z.enum(["unread", "reading", "finished"]);

export const ReadingItemSchema = z
  .object({
    id: z.string().min(1),
    title: z.string(),
    author: z.string().nullable(),
    url: z.string().nullable(),
    kind: ReadingItemKindSchema,
    status: ReadingItemStatusSchema,
    addedAt: z.string(),
  })
  .passthrough();

export const ReadingItemDetailSchema = ReadingItemSchema.extend({
  notes: z.string().nullable(),
  tags: z.array(z.string()),
  estimatedMinutes: z.number().nullable(),
  finishedAt: z.string().nullable(),
}).passthrough();

// ─── Endpoint response envelopes ──────────────────────────────────────

export const ListResponseSchema = z
  .object({
    items: z.array(ReadingItemSchema),
  })
  .passthrough();

export const AddResponseSchema = z
  .object({
    added: ReadingItemSchema,
  })
  .passthrough();

export const FinishResponseSchema = z
  .object({
    updated: ReadingItemSchema,
  })
  .passthrough();

export const SearchResponseSchema = z
  .object({
    results: z.array(ReadingItemSchema),
  })
  .passthrough();

export const ItemDetailResponseSchema = z
  .object({
    item: ReadingItemDetailSchema,
  })
  .passthrough();

// ─── Helper: flatten a ZodError into a list of "path: message" strings ─

/**
 * Format a ZodError as a list of human-readable issue lines.
 * Used by SchemaDriftError to give operators a clear diff at a glance.
 */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${path}: ${issue.message}`;
  });
}
