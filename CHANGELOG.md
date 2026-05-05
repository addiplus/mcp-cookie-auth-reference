# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.1.0] - 2026-05-04

Initial public release.

### Added
- `CookieJar` for env- or file-based session cookie management with age tracking and expiry warnings.
- `FetchClient` with three retry policies:
  - Three retries with exponential backoff (1s, 2s, 4s) on 5xx responses.
  - One retry after a re-auth hook fires on 401.
  - `Retry-After` honoring on 429.
- Five MCP tools wrapping a fictional ReadShelf reading-list service:
  - `list_reading_list`, `add_to_list`, `mark_finished`, `search_library`, `get_item_details`.
- Sixth tool `get_cookie_status` exposing cookie age and source.
- Schema-drift detection at the response boundary using zod, surfacing a typed `SchemaDriftError` with field-level diffs.
- Typed error taxonomy: `AuthError`, `RateLimitError`, `SchemaDriftError`, `NetworkError`, `TargetUnreachableError`.
- Structured JSON logger with cookie redaction.
- Hono-based mock target with login plus six endpoints, fixtures for five articles, three books, two papers.
- Vitest suite covering the cookie jar, fetch client retry paths, each tool happy path, and one end-to-end integration test against the mock target.
