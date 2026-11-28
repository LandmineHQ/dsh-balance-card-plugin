# dsh-balance-card

A DSH bundle that shows model-provider balances as small cards in the left
column, each computed by a query script the user writes for that provider — the
same shape cc-switch uses: a function that receives a `request` helper and a
`done` callback.

## Install

Open **Plugins → Add plugin** and give it the repository address, pinned to a
tag:

```
github:LandmineHQ/dsh-balance-card-plugin#v1.1.1
```

The plugin manager records the dependency *and* adds the bundle to
`dsh.profile.bundles`; `dsh plugin add` only forwards the dependency to pnpm and
leaves the bundle unregistered. A git install materializes the package's own
directory in the profile, so the plugin does not depend on this working copy.

The plugin declares no runtime dependencies: its Host half is plain ESM, and its
browser half uses the React instance the Web bundle already provides.

## Where it appears

- **Sidebar card** — `sidebar.footer.action`, above the account row. One row per
  provider in the display area; each row puts its name at the left, amount and a
  refresh button at the right. A collapsed sidebar hides the rows. Each button
  immediately queries only that provider and announces success with the updated
  amount, or explains failure. Cards also query on mount when no result is stored,
  then on the configured interval.
- **Plugin row configuration** — `plugins.row.config`, keyed
  `@local/dsh-balance-card#balance-card`. On the **Plugins** page, this bundle's
  own row carries a **Configure** control that opens the blueprint page, headed by
  this bundle's display title and description. Every configured provider is a list
  item with its own edit button and status. A provider with a verified script can
  be dragged into the display area, or added with the same row's **Add** button.
  Display-area previews also have a right-side per-provider refresh button.
  Nothing is added to the Settings navigation.

This bundle registers the row's page only, not `plugins.bundle.config`: the
bundle page keeps the description and the row list, and configuration opens from
the row it belongs to.

Every action has a non-drag equivalent, so HTML5 drag-and-drop is never the only
route: **Add** for entry, `↑`/`↓` for order, `×` for removal, each row's right-
side refresh button for one balance, and **Refresh all** for the column.

## The script contract

The editor accepts a function expression, an arrow function, or a bare statement
body (wrapped as `async function (request, done, ctx)`).

```js
async (request, done, ctx) => {
  const res = await request({ url: '/user/balance' })   // relative to the provider base URL
  if (!res.ok) return done({ error: `HTTP ${res.status}` })
  const wallet = (res.json?.balance_infos ?? [])[0]
  done({ amount: wallet?.total_balance, currency: wallet?.currency ?? 'CNY' })
}
```

- `request(options[, callback])` — also `request(url, options[, callback])`.
  `options`: `url`, `method`, `headers`, `body` (an object is sent as JSON),
  `timeoutMs`, `auth: false` to suppress the default `Authorization` header.
  Resolves `{ ok, status, statusText, headers, text, json, data, url }`. An HTTP
  error status is a resolved reply; a transport failure throws, and the callback
  form receives `{ ok: false, error }` instead. Relative URLs join the provider's
  `baseURL`. The provider's own configured headers always apply.
- `done(result)` — a number or string, or
  `{ amount | balance | total | remaining | value, currency, label, detail }`.
  `{ error }` reports a failure. Returning a value works too.
- `ctx` — `{ provider: { id, displayName, baseURL, protocol, apiKey, headers },
  vars, log, now }`. `vars` are the `KEY=value` lines from the editor.

A card prints a currency sign for the codes it knows (`CNY`, `USD`, `EUR`, …) and
the code itself for anything else, so a vendor credit unit such as `PHOTON`
still reads correctly.

Credentials: the script runs in the Host, and `request` adds a `Bearer` token
from the provider's own credential — the literal `apiKey` in its settings, the
credential reference it names (`apiKeyEnv`), the ambient environment, or the
signed-in account session. The browser never receives the secret: the page only
reports whether one resolved and from which layer.

## Verification, storage, and limits

A provider may enter the display area only while its stored script matches a
successful run. Editing a script — source, variables, or currency — ends that
match, so the provider leaves the display area until it is verified again;
verifying it again returns it to the column it was in. **Save** stores a draft
without claiming it is verified, and says so when the provider was in the
display area.

The blueprint (scripts, variables, display order, refresh interval) is one JSON
KV unit under `~/.dsh/storages` through `ctx.storage`. Without a JSON backend the
blueprint stays in memory for the process and the page says so instead of
implying it was saved. Opening the unit retries for a few seconds, because this
plugin can activate before the storage backend registers.

One run is capped at 20 seconds and one response body at 512 KiB; the refresh
interval is 1–1440 minutes. A script is trusted local code: it runs with the
Host's own privileges and its requests leave this machine, so only paste scripts
you understand.

## Routes

All browser traffic uses authenticated exact routes on the shared `/api`
channel: `balance-card/state` (GET), and `balance-card/script`,
`balance-card/verify`, `balance-card/layout`, `balance-card/refresh` (POST).

## Development

[`verification/`](verification/) holds the throwaway harnesses used to exercise
both halves: `host-harness.mjs` drives every route against fake services plus a
local echo server, and `dom-harness.mjs` mounts the real components in jsdom and
walks the provider → script → verify → display flow. They install their own
dev dependencies and are excluded from the published package.

## Layout

| Path | Purpose |
|---|---|
| `index.js` | Host half: provider directory, script runner, blueprint persistence, five `/api/balance-card/*` routes |
| `client.js` | Browser half: `sidebar.footer.action` card and the `plugins.row.config` blueprint page |
| `cordis.patch.yml` | Inserts the `balance-card` row |
| `locale/en.json`, `locale/zh.json` | Display metadata (`meta.title`, `meta.description`, `meta.detail`) |
| `docs/` | Detail image referenced by `meta.detail` |
| `icon.svg` | Bundle icon exported as `./icon` |
