# Verification harnesses

Throwaway harnesses that exercise both halves of `@local/dsh-balance-card`. They
are development tooling: they are not part of the published package (`files`
omits this directory), and the plugin itself has no runtime dependencies.

```powershell
cd verification
npm install            # react, react-dom, jsdom — only for dom-harness.mjs
node host-harness.mjs  # Host routes, scripts, credentials, storage, limits
node dom-harness.mjs   # real components in jsdom: provider → script → verify → display area
```

- `host-harness.mjs` mounts `apply()` against fake `storage`, `llm`, `settings`,
  and `credentials` services plus a loopback echo endpoint. It deliberately
  mounts the JSON backend 300 ms late, which is the startup race the plugin
  retries, and asserts that no secret reaches a browser-shaped payload. Its last
  check names both cards in one `refresh` call and counts overlapping `/slow`
  requests, so the Host's one-run-at-a-time chain is what the assertion measures.
- `dom-harness.mjs` loads `client.js` through a stub `window.__ModuleLoader__`,
  renders the sidebar card and the bundle's configuration page with React 18, and
  stubs `fetch` with an in-memory blueprint that mirrors the Host's rules (a run
  of an *unsaved* draft never replaces a stored card's number). It then times two
  cards on separate clocks — one past its deadline, one fresh, and one that fires
  while the other still waits — holds each refresh reply to watch a cold start
  fill the column one card at a time, and makes one card's request fail to check
  that the queue moves on. Its last check re-runs the factory so the 404 a
  stopped component returns can be exercised against a store that has no cached
  state.
- `echo-server.mjs` is a manual aid for live checks against a running instance.

Both harnesses exit non-zero on failure and print one `PASS`/`FAIL` line per
assertion. Last run against this revision: host 32/32, DOM 70/70.
