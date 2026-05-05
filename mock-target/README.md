# Mock target — fictional ReadShelf

A Hono app that pretends to be a session-cookie-authenticated reading-list
service called ReadShelf. Used by the integration test and as a local sandbox
for the MCP server.

## Endpoints

| Method | Path           | Notes                                              |
| ------ | -------------- | -------------------------------------------------- |
| POST   | `/login`       | Body `{ username, password }`. Sets `session_id`.  |
| GET    | `/list`        | Optional `?status=unread\|reading\|finished`.      |
| POST   | `/add`         | Body `{ url, title? }`.                            |
| POST   | `/finish/:id`  | Marks item finished.                               |
| GET    | `/search`      | `?q=...&limit=10`.                                 |
| GET    | `/items/:id`   | Full item detail.                                  |

`GET /list` falls back to an HTML table when the request sends `Accept: text/html`,
demonstrating the "no JSON API, scrape the HTML" pattern that motivates the
upstream cookie-auth design.

## Run standalone

```bash
npm install
npm run mock-target
# Mock ReadShelf target listening on http://localhost:4178
```

Override the port with `PORT=5000 npm run mock-target`.

## Default credentials

Username `demo`, password `demo`. Override by passing options to `buildMockTarget`.

## Fixtures

10 items in `fixtures.ts`:

- 5 articles
- 3 books
- 2 papers

All titles, authors, and URLs are fictional.
