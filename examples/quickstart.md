# Quickstart

A 30-line walkthrough that boots the mock target, points the MCP server at it,
and exercises every tool over stdio.

```bash
# 1. Install
git clone https://github.com/addiplus/mcp-cookie-auth-reference
cd mcp-cookie-auth-reference
npm install

# 2. Run the mock ReadShelf in one terminal
npm run mock-target
# -> Mock ReadShelf target listening on http://localhost:4178

# 3. In a second terminal, log in once to grab the cookie
COOKIE=$(curl -s -i -X POST http://localhost:4178/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"demo","password":"demo"}' \
  | grep -i '^set-cookie:' | sed -E 's/.*session_id=([^;]+).*/\1/')

# 4. Boot the MCP server pointing at the mock
READSHELF_SESSION_COOKIE="$COOKIE" \
READSHELF_BASE_URL="http://localhost:4178" \
LOG_LEVEL=debug \
npm start
```

From an MCP client (Claude Desktop, mcp-cli, custom client) you should now see
six tools advertised:

- `get_cookie_status`
- `list_reading_list`
- `add_to_list`
- `mark_finished`
- `search_library`
- `get_item_details`

Try `list_reading_list` with `{ "status": "unread" }` — the mock target returns
five unread items by default. Then call `add_to_list` with a URL, then
`mark_finished` on the returned id. Every call should round-trip in under 50ms
locally.

## When something breaks

- `Authentication failed` → cookie is wrong or expired. Re-run step 3.
- `Upstream response shape changed` → fixture drift. Compare the live response
  to `mock-target/fixtures.ts` and update `src/schemas.ts`.
- `Upstream unreachable` → the mock target isn't running, or the port is wrong.
