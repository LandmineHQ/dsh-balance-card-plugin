/**
 * Host half of the balance-card bundle.
 *
 * The plugin shows a small balance card in the left column. Whose balance it
 * shows, and how that number is obtained, belongs to the user: every configured
 * model provider can carry one custom query script, written in the same shape
 * cc-switch uses — a function that receives a `request` helper and a `done`
 * callback. Scripts run here, in the Host, so provider credentials never reach
 * the browser and no CORS policy can block the call.
 *
 * Persistence is one JSON KV unit through `ctx.storage` (the `json` backend the
 * base composition mounts). A deployment without that backend keeps the
 * blueprint in memory for the life of the process and reports
 * `durable: false`, instead of failing to load.
 *
 * All browser traffic goes through `ctx.connection.fetch` exact routes, so the
 * carrier's trust and authentication fence applies to every request.
 */

/** Route base: each endpoint below is one exact route on the shared `/api` channel. */
const ROUTE_BASE = '/api/balance-card'
/** KV unit name; also the storage file name, so it must match the backend's name grammar. */
const UNIT_NAME = 'balance_card'
/** Persisted document version; bump when the stored shape changes meaning. */
const DOC_VERSION = 1
/** Wall clock for one script run, covering every request that script issues. */
const DEFAULT_TIMEOUT_MS = 20_000
/** Ceiling for one response body a script may read. */
const MAX_RESPONSE_BYTES = 512 * 1024
/** Automatic refresh bounds, and the interval a fresh blueprint starts with, in minutes. */
const MIN_REFRESH_MINUTES = 1
const MAX_REFRESH_MINUTES = 1440
const DEFAULT_REFRESH_MINUTES = 15
/** Attempts at opening the KV unit: the backend may not be mounted yet, and a leftover HMR generation may still hold the unit name. */
const OPEN_ATTEMPTS = 40
const OPEN_RETRY_MS = 150

/**
 * An empty blueprint document.
 * @returns {{v: number, scripts: Record<string, object>, cards: string[], refreshMinutes: number}} the fresh document.
 */
function emptyDoc() {
  return { v: DOC_VERSION, scripts: {}, cards: [], refreshMinutes: DEFAULT_REFRESH_MINUTES }
}

/** @param {unknown} value @returns {value is Record<string, unknown>} whether the value is a plain object. */
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** @param {unknown} value @returns {string | undefined} the value when it is a non-empty string. */
function textOf(value) {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** @param {unknown} value @returns {boolean} whether the object carries at least one own enumerable key. */
function hasOwnValue(value) {
  return isRecord(value) && Object.keys(value).length > 0
}

/** @param {unknown} error @returns {string} a printable message for any thrown value. */
function messageOf(error) {
  if (error instanceof Error && error.message !== '') return error.message
  if (typeof error === 'string' && error !== '') return error
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    return String(error)
  }
}

/**
 * Coerce a header bag from configuration into plain string pairs.
 * @param {unknown} value - a configured `headers` dict.
 * @returns {Record<string, string>} the accepted headers, lower-cased names.
 */
function headerRecord(value) {
  if (!isRecord(value)) return {}
  const headers = {}
  for (const [name, text] of Object.entries(value)) {
    if (typeof text === 'string') headers[name.toLowerCase()] = text
  }
  return headers
}

/**
 * Whether a header bag already carries one field, case-insensitively.
 * @param {Record<string, string>} headers - the bag to inspect.
 * @param {string} name - lower-cased field name.
 * @returns {boolean} true when the field is present.
 */
function hasHeader(headers, name) {
  return Object.keys(headers).some(key => key.toLowerCase() === name)
}

/**
 * Normalize user variables into a stable string map.
 * @param {unknown} value - the editor's `vars` payload.
 * @returns {Record<string, string>} accepted variables, sorted by name.
 */
function normaliseVars(value) {
  if (!isRecord(value)) return {}
  const vars = {}
  for (const key of Object.keys(value).sort()) {
    const text = value[key]
    if (typeof text === 'string' && key !== '') vars[key] = text
  }
  return vars
}

/**
 * Fingerprint one script definition. A stored verification covers exactly the
 * source and variables it ran with, so editing either one asks for a fresh run
 * before the provider may enter the display area again.
 * @param {unknown} source - the script source text.
 * @param {unknown} vars - the script variables.
 * @returns {string} a short stable digest.
 */
function signatureOf(source, vars) {
  const text = JSON.stringify([typeof source === 'string' ? source : '', normaliseVars(vars)])
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/**
 * Read one stored document, repairing anything a previous version wrote.
 * @param {unknown} stored - the raw record read back from the unit.
 * @returns {{v: number, scripts: Record<string, object>, cards: string[], refreshMinutes: number}} a usable document.
 */
function migrate(stored) {
  const doc = emptyDoc()
  if (!isRecord(stored)) return doc
  const scripts = isRecord(stored.scripts) ? stored.scripts : {}
  for (const [id, entry] of Object.entries(scripts)) {
    if (!isRecord(entry) || typeof entry.source !== 'string') continue
    doc.scripts[id] = {
      source: entry.source,
      vars: normaliseVars(entry.vars),
      currency: textOf(entry.currency) ?? '',
      ...isRecord(entry.verified) && typeof entry.verified.signature === 'string'
        ? { verified: { signature: entry.verified.signature, at: Number(entry.verified.at) || 0 } }
        : {},
    }
  }
  if (Array.isArray(stored.cards)) {
    doc.cards = stored.cards.filter(id => typeof id === 'string' && doc.scripts[id] !== undefined)
  }
  const minutes = Number(stored.refreshMinutes)
  if (Number.isFinite(minutes)) doc.refreshMinutes = clampMinutes(minutes)
  return doc
}

/**
 * Clamp a refresh interval into the supported range.
 * @param {unknown} value - a requested interval in minutes.
 * @returns {number} a whole number of minutes within bounds.
 */
function clampMinutes(value) {
  const minutes = Math.round(Number(value))
  if (!Number.isFinite(minutes)) return DEFAULT_REFRESH_MINUTES
  return Math.min(MAX_REFRESH_MINUTES, Math.max(MIN_REFRESH_MINUTES, minutes))
}

/**
 * Resolve one path inside a settings namespace value.
 * @param {unknown} value - the namespace's live value.
 * @param {readonly string[]} path - settings path from the provider directory.
 * @returns {unknown} the addressed node, or undefined.
 */
function readPath(value, path) {
  let node = value
  for (const key of path) {
    if (!isRecord(node)) return undefined
    node = node[key]
  }
  return node
}

/**
 * Build the provider directory this profile can actually reach.
 *
 * `llm.listConfigurableProviders()` names every route an adapter package can
 * activate — for a catalog-backed adapter that is the whole shipped catalog, so
 * "configured" has to mean "the settings namespace carries a profile at the
 * directory's own path". Adapter-registered routes without a settings address
 * (the signed-in account, for example) count as configured: they are live now.
 * @param {object} ctx - the Host plugin context.
 * @returns {object[]} providers in directory order, then adapter-only routes.
 */
function describeProviders(ctx) {
  let described = []
  let directory = []
  let registered = []
  try {
    described = ctx.get('settings')?.describe?.() ?? []
  } catch {
    described = []
  }
  try {
    directory = ctx.get('llm')?.listConfigurableProviders?.() ?? []
  } catch {
    directory = []
  }
  try {
    registered = ctx.get('llm')?.listProviders?.() ?? []
  } catch {
    registered = []
  }
  const byNamespace = new Map()
  for (const descriptor of described) byNamespace.set(descriptor.ns, descriptor)

  const providers = new Map()
  for (const entry of directory) {
    const id = textOf(entry?.provider)
    if (id === undefined) continue
    const path = Array.isArray(entry.settingsPath) ? entry.settingsPath : []
    const descriptor = byNamespace.get(entry.settingsNs)
    const stored = path.length === 0 ? descriptor?.value : readPath(descriptor?.value, path)
    const profile = isRecord(stored) ? stored : undefined
    providers.set(id, {
      id,
      displayName: textOf(entry.displayName) ?? id,
      settingsNs: textOf(entry.settingsNs) ?? null,
      baseURL: textOf(profile?.baseURL) ?? textOf(entry.defaultBaseURL) ?? null,
      protocol: textOf(profile?.api) ?? null,
      apiKeyEnv: textOf(profile?.apiKeyEnv) ?? null,
      apiKeyField: textOf(profile?.apiKey) ?? null,
      headers: headerRecord(profile?.headers),
      configured: hasOwnValue(profile),
      live: false,
    })
  }
  for (const entry of registered) {
    const id = textOf(entry?.id)
    if (id === undefined) continue
    const existing = providers.get(id)
    if (existing !== undefined) {
      existing.live = true
      existing.configured = true
      if (typeof entry.name === 'string' && entry.name !== '') existing.displayName = entry.name
      continue
    }
    providers.set(id, {
      id,
      displayName: textOf(entry.name) ?? id,
      settingsNs: null,
      baseURL: null,
      protocol: null,
      apiKeyEnv: null,
      apiKeyField: null,
      headers: {},
      configured: true,
      live: true,
    })
  }
  return [...providers.values()].filter(provider => provider.configured)
}

/**
 * Resolve the credential a provider's own requests would use, mirroring the
 * adapter that owns the route: a literal key in settings, then the credential
 * reference the route names, then the ambient environment, then — for a
 * route whose owner is the signed-in account — the account token itself.
 * @param {object} ctx - the Host plugin context.
 * @param {object} provider - one provider directory entry.
 * @returns {Promise<{value: string, source: string} | undefined>} the secret and where it came from.
 */
async function resolveCredential(ctx, provider) {
  if (provider.apiKeyField !== null) return { value: provider.apiKeyField, source: 'settings' }
  if (provider.apiKeyEnv !== null) {
    try {
      const resolved = await ctx.get('credentials')?.resolve?.(provider.apiKeyEnv)
      if (resolved !== undefined && typeof resolved.value === 'string' && resolved.value !== '') {
        return { value: resolved.value, source: textOf(resolved.source) ?? 'credentials' }
      }
    } catch {
      // A malformed reference is simply unresolved; the ambient check below still applies.
    }
    const ambient = process.env[provider.apiKeyEnv]
    if (typeof ambient === 'string' && ambient !== '') return { value: ambient, source: 'env' }
  }
  if (provider.baseURL !== null) {
    try {
      const token = await ctx.get('deepseekAccount')?.resolveToken?.(provider.baseURL)
      if (typeof token === 'string' && token !== '') return { value: token, source: 'account' }
    } catch {
      // Signed out, or a platform session this route cannot use.
    }
  }
  return undefined
}

/**
 * Resolve a script URL against the provider's base URL.
 * @param {string | null} baseURL - the provider's configured endpoint.
 * @param {unknown} url - the script's requested URL, absolute or a path.
 * @returns {string | undefined} an absolute URL, or undefined when it cannot be resolved.
 */
function resolveUrl(baseURL, url) {
  const text = textOf(url)
  if (text === undefined) return undefined
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(text)) return text
  if (baseURL === null) return undefined
  const base = baseURL.replace(/\/+$/u, '')
  return text.startsWith('/') ? `${base}${text}` : `${base}/${text}`
}

/**
 * Compile the user's script source into a callable function.
 *
 * A source that parses as an expression is used as written — `(request, done) =>
 * {…}`, `function (request, done) {…}`, or `async (request, done) => {…}`. A
 * source that is a bare statement block is wrapped in an async function with the
 * same parameter names, so pasting only a body works too.
 * @param {unknown} source - the script source.
 * @returns {(request: Function, done: Function, context: object) => unknown} the compiled function.
 */
function compileScript(source) {
  const text = typeof source === 'string' ? source.trim() : ''
  if (text === '') throw new Error('脚本为空')
  let value
  let syntaxError
  try {
    value = new Function(`"use strict"; return (${text}\n);`)()
  } catch (error) {
    syntaxError = error
  }
  if (typeof value !== 'function') {
    try {
      value = new Function(`"use strict"; return (async function (request, done, ctx) {\n${text}\n});`)()
    } catch {
      throw new Error(`脚本无法解析：${messageOf(syntaxError ?? new Error('不是函数'))}`)
    }
  }
  if (typeof value !== 'function') throw new Error('脚本必须求值为一个函数，例如 (request, done) => { … }')
  return value
}

/**
 * Read a response body under a byte ceiling.
 * @param {Response} response - the provider's reply.
 * @returns {Promise<string>} the decoded text, truncated at the ceiling.
 */
async function readBody(response) {
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    throw new Error(`响应过大（${declared} 字节）`)
  }
  const text = await response.text()
  return text.length > MAX_RESPONSE_BYTES ? text.slice(0, MAX_RESPONSE_BYTES) : text
}

/**
 * Build the `request` helper one script run is given.
 *
 * Both calling styles work: `await request({ url })` and
 * `request({ url }, response => done(…))`. HTTP failures resolve with
 * `{ ok: false, status }` so a script can read them; transport failures throw
 * for the await form and reach the callback as `{ ok: false, error }`.
 * @param {object} provider - the provider the script runs for.
 * @param {string | undefined} apiKey - the resolved credential, when there is one.
 * @param {AbortSignal} signal - the run's cancellation.
 * @param {(error: unknown) => void} fail - settles the run as failed.
 * @returns {Function} the helper handed to the script.
 */
function makeRequest(provider, apiKey, signal, fail) {
  /**
   * Send one request and describe the reply.
   * @param {Record<string, unknown>} options - url, method, headers, body, timeoutMs, auth.
   * @returns {Promise<object>} the described reply.
   */
  const send = async (options) => {
    const url = resolveUrl(provider.baseURL, options.url)
    if (url === undefined) throw new Error('缺少 URL：请写绝对地址，或为该提供方配置 baseURL')
    const headers = { accept: 'application/json', ...provider.headers, ...headerRecord(options.headers) }
    let body
    if (options.body !== undefined && options.body !== null) {
      if (typeof options.body === 'string') body = options.body
      else if (options.body instanceof Uint8Array) body = options.body
      else {
        body = JSON.stringify(options.body)
        if (!hasHeader(headers, 'content-type')) headers['content-type'] = 'application/json'
      }
    }
    if (options.auth !== false && typeof apiKey === 'string' && apiKey !== '' && !hasHeader(headers, 'authorization')) {
      headers.authorization = `Bearer ${apiKey}`
    }
    const local = new AbortController()
    const requested = Number(options.timeoutMs)
    const timer = Number.isFinite(requested) && requested > 0
      ? setTimeout(() => { local.abort(new Error(`请求超时（${requested} ms）`)) }, Math.min(requested, DEFAULT_TIMEOUT_MS))
      : undefined
    const forwarded = options.signal instanceof AbortSignal ? [signal, local.signal, options.signal] : [signal, local.signal]
    try {
      const response = await fetch(url, {
        method: (textOf(options.method) ?? 'GET').toUpperCase(),
        headers,
        body,
        signal: AbortSignal.any(forwarded),
        redirect: 'follow',
      })
      const text = await readBody(response)
      let json = null
      try {
        json = JSON.parse(text)
      } catch {
        json = null
      }
      return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers),
        text,
        json,
        data: json,
        url: typeof response.url === 'string' && response.url !== '' ? response.url : url,
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /**
   * The helper itself: `request(options[, callback])` or `request(url, options[, callback])`.
   * @param {unknown} input - option object or URL string.
   * @param {unknown} init - option object, or the callback in the string form.
   * @param {unknown} third - the callback in the object form's three-argument spelling.
   * @returns {Promise<object>} the described reply.
   */
  const request = (input, init, third) => {
    const options = typeof input === 'string' ? { ...isRecord(init) ? init : {}, url: input } : { ...isRecord(input) ? input : {} }
    const callback = typeof init === 'function' ? init : typeof third === 'function' ? third : undefined
    const task = send(options)
    if (callback === undefined) return task
    return task.then((response) => {
      try {
        callback(response)
      } catch (error) {
        fail(error)
      }
      return response
    }, (error) => {
      const failure = {
        ok: false, status: 0, statusText: '', headers: {}, text: '', json: null, data: null, error: messageOf(error),
      }
      try {
        callback(failure)
      } catch (nested) {
        fail(nested)
      }
      return failure
    })
  }
  return request
}

/**
 * Turn whatever a script settled with into the result the card renders.
 * @param {unknown} value - `done`'s argument or the script's return value.
 * @param {{currency: string}} script - the stored script definition.
 * @param {number} started - run start in epoch milliseconds.
 * @returns {object} a successful result.
 */
function normalizeResult(value, script, started) {
  if (value === undefined || value === null) throw new Error('脚本没有给出余额：请调用 done(金额) 或返回余额')
  if (value instanceof Error) throw value
  let amount
  let currency
  let label = ''
  let detail = ''
  if (typeof value === 'number' || typeof value === 'string') {
    amount = value
  } else if (isRecord(value)) {
    const reported = ['amount', 'balance', 'total', 'remaining', 'value'].map(key => value[key]).find(item => item !== undefined && item !== null)
    if (reported === undefined && typeof value.error === 'string') throw new Error(value.error)
    amount = reported
    currency = textOf(value.currency)
    label = textOf(value.label) ?? ''
    detail = textOf(value.detail) ?? ''
  }
  if (amount === undefined || amount === null || amount === '') throw new Error('脚本结果里没有金额：请给出 amount 或 balance')
  const numeric = typeof amount === 'number' ? amount : Number(String(amount).replace(/[^0-9.+-]/gu, ''))
  const accepted = typeof amount === 'number' || Number.isFinite(numeric) ? numeric : null
  return {
    ok: true,
    amount: accepted,
    display: String(amount),
    currency: (currency ?? textOf(script.currency) ?? 'CNY').toUpperCase(),
    label,
    detail,
    at: Date.now(),
    ms: Date.now() - started,
  }
}

/**
 * Run one script to completion under a wall-clock ceiling.
 * @param {object} options - the run's inputs.
 * @param {object} options.provider - the provider being queried.
 * @param {{source: string, vars?: object, currency?: string}} options.script - the script source and variables.
 * @param {string | undefined} options.apiKey - the resolved credential.
 * @param {object} options.ctx - the Host plugin context, for logging.
 * @returns {Promise<object>} a successful or failed result.
 */
async function runScript({ provider, script, apiKey, ctx }) {
  const started = Date.now()
  const controller = new AbortController()
  return await new Promise((resolve) => {
    let settled = false
    /** Wall-clock ceiling; it outlives the script function so a callback-style
     * script that returns early is still bounded, and it is cleared only when
     * the run settles. */
    let timer
    /**
     * Settle the run once.
     * @param {object} result - the result to resolve with.
     */
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      resolve(result)
    }
    /**
     * Settle the run as failed.
     * @param {unknown} error - the failure.
     */
    const fail = (error) => finish({ ok: false, error: messageOf(error), at: Date.now(), ms: Date.now() - started })
    let fn
    try {
      fn = compileScript(script.source)
    } catch (error) {
      fail(error)
      return
    }
    timer = setTimeout(() => {
      const error = new Error(`查询超时（${Math.round(DEFAULT_TIMEOUT_MS / 1000)} 秒）`)
      controller.abort(error)
      fail(error)
    }, DEFAULT_TIMEOUT_MS)
    const done = (value) => {
      if (settled) return
      try {
        finish(normalizeResult(value, script, started))
      } catch (error) {
        fail(error)
      }
    }
    const context = {
      provider: {
        id: provider.id,
        displayName: provider.displayName,
        baseURL: provider.baseURL,
        protocol: provider.protocol,
        apiKey,
        headers: { ...provider.headers },
      },
      vars: { ...normaliseVars(script.vars) },
      log: (...values) => { ctx.logger?.info?.(`balance-card: ${values.map(value => typeof value === 'string' ? value : messageOf(value)).join(' ')}`) },
      now: () => Date.now(),
    }
    Promise.resolve()
      .then(() => fn(makeRequest(provider, apiKey, controller.signal, fail), done, context))
      .then((returned) => {
        if (!settled && returned !== undefined) done(returned)
      }, (error) => {
        fail(error)
      })
  })
}

/**
 * Whether one stored script still matches the verification recorded with it.
 * @param {object | undefined} script - the stored script definition.
 * @returns {boolean} true when the last successful run covered this exact source and variables.
 */
function isVerified(script) {
  if (script === undefined) return false
  return isRecord(script.verified) && script.verified.signature === signatureOf(script.source, script.vars)
}

/** Starting point offered in the editor: an OpenAI-compatible wallet endpoint. */
const TEMPLATE_SOURCE = `async (request, done, ctx) => {
  // request() resolves relative paths against the provider base URL.
  const res = await request({ url: '/user/balance' })
  if (!res.ok) return done({ error: \`HTTP \${res.status}\` })
  const wallet = (res.json?.balance_infos ?? [])[0]
  done({
    amount: wallet?.total_balance ?? res.json?.balance ?? res.json?.total_balance,
    currency: wallet?.currency ?? 'CNY',
  })
}`

/**
 * Project the whole blueprint for the browser. Secrets never cross: a provider
 * reports whether a credential resolved and from which layer, never its value.
 * @param {object} ctx - the Host plugin context.
 * @param {object} runtime - the plugin's live state.
 * @returns {Promise<object>} the browser's view of the blueprint.
 */
async function snapshot(ctx, runtime) {
  await runtime.ready
  const derived = describeProviders(ctx)
  const providers = []
  for (const provider of derived) {
    const script = runtime.doc.scripts[provider.id]
    let credential
    try {
      credential = await resolveCredential(ctx, provider)
    } catch {
      credential = undefined
    }
    providers.push({
      id: provider.id,
      displayName: provider.displayName,
      settingsNs: provider.settingsNs,
      baseURL: provider.baseURL,
      protocol: provider.protocol,
      live: provider.live,
      credential: { configured: credential !== undefined, source: credential?.source ?? null },
      script: script === undefined ? null : {
        source: script.source,
        vars: normaliseVars(script.vars),
        currency: textOf(script.currency) ?? '',
      },
      verified: isVerified(script),
      verifiedAt: isRecord(script?.verified) ? Number(script.verified.at) || null : null,
      result: runtime.results.get(provider.id) ?? null,
    })
  }
  const known = new Set(providers.map(provider => provider.id))
  return {
    durable: runtime.durable,
    refreshMinutes: runtime.doc.refreshMinutes,
    cards: runtime.doc.cards.filter(id => known.has(id)),
    providers,
    defaults: { template: TEMPLATE_SOURCE },
  }
}

/**
 * Persist the current document, reporting whether it reached durable storage.
 * @param {object} runtime - the plugin's live state.
 * @param {Function} ensureUnit - opens the unit on demand.
 * @returns {Promise<boolean>} true when the document is on disk.
 */
async function persist(runtime, ensureUnit) {
  const unit = await ensureUnit()
  if (unit === undefined) return false
  await unit.putRecord('docs', 'state', runtime.doc)
  return true
}

/**
 * Read a JSON request body, refusing anything that is not an object.
 * @param {Request} request - the incoming request.
 * @returns {Promise<Record<string, unknown>>} the parsed body.
 */
async function readJson(request) {
  const body = await request.json().catch(() => undefined)
  if (!isRecord(body)) throw new Error('请求体必须是 JSON 对象')
  return body
}

/**
 * Answer one call with a JSON body and no-store caching.
 * @param {unknown} value - the response value.
 * @param {number} status - the HTTP status.
 * @returns {Response} the response.
 */
function json(value, status = 200) {
  return Response.json(value, { status, headers: { 'cache-control': 'no-store' } })
}

/**
 * Wrap one handler so a thrown error becomes a described 400 or 500 reply
 * instead of an opaque carrier failure.
 * @param {(request: Request) => Promise<Response>} handler - the route handler.
 * @returns {(request: Request) => Promise<Response>} the guarded handler.
 */
function guarded(handler) {
  return async (request) => {
    try {
      return await handler(request)
    } catch (error) {
      const status = /^(请求体|未知的|缺少)/u.test(messageOf(error)) ? 400 : 500
      return json({ ok: false, error: messageOf(error) }, status)
    }
  }
}

/**
 * Mount the plugin: load the blueprint, then expose the five routes the card and
 * the configuration page use.
 * @param {object} ctx - the Host plugin context.
 */
export function apply(ctx) {
  const runtime = {
    doc: emptyDoc(),
    durable: false,
    unit: undefined,
    closed: false,
    results: new Map(),
    running: new Map(),
    ready: Promise.resolve(),
  }

  /**
   * The tail of the one-run-at-a-time chain.
   *
   * A card is an independent endpoint, so the browser times each one on its own;
   * the Host still refuses to run two scripts at the same moment, which keeps a
   * second window, a cold start, and a verification from putting two providers'
   * queries in flight together.
   */
  let queryTail = Promise.resolve()

  /**
   * Run one query after the previous one settled.
   * @param {() => Promise<object>} task - the run to serialise.
   * @returns {Promise<object>} that run's result.
   */
  const serial = (task) => {
    const run = queryTail.then(task, task)
    queryTail = run.then(() => {}, () => {})
    return run
  }

  /**
   * Resolve the KV facet of the JSON backend, if that backend is mounted yet.
   * @returns {object | undefined} the facet, or undefined while it is absent.
   */
  const kvFacet = () => {
    try {
      return ctx.get('storage')?.backend?.get?.('json')?.kv
    } catch {
      return undefined
    }
  }

  /**
   * Open the KV unit, retrying the two races that are expected here: this plugin
   * can activate before the `json` backend registers its name, and a leftover
   * generation can still hold the unit. Both clear on their own, so a transient
   * absence must not be reported as a deployment without storage.
   * @returns {Promise<object | undefined>} the opened unit, or undefined when the backend never appeared.
   */
  const openUnit = async () => {
    let lastError
    for (let attempt = 0; attempt < OPEN_ATTEMPTS; attempt += 1) {
      if (runtime.closed) return undefined
      const kv = kvFacet()
      if (kv !== undefined) {
        try {
          return await kv.open({ name: UNIT_NAME, version: DOC_VERSION, tables: ['docs'], hasGlobal: false })
        } catch (error) {
          lastError = error
        }
      }
      await new Promise(resolve => setTimeout(resolve, OPEN_RETRY_MS))
    }
    if (lastError !== undefined) {
      ctx.logger?.warn?.(`balance-card: storage unit unavailable: ${messageOf(lastError)}`)
    } else {
      ctx.logger?.warn?.('balance-card: no JSON storage backend; the blueprint lives in memory for this process only')
    }
    return undefined
  }

  /**
   * The unit for this call, opening it on demand if the startup open gave up.
   * @returns {Promise<object | undefined>} the open unit, when one is reachable.
   */
  const ensureUnit = async () => {
    if (runtime.unit !== undefined) return runtime.unit
    if (runtime.closed) return undefined
    const kv = kvFacet()
    if (kv === undefined) return undefined
    try {
      runtime.unit = await kv.open({ name: UNIT_NAME, version: DOC_VERSION, tables: ['docs'], hasGlobal: false })
      runtime.durable = true
      return runtime.unit
    } catch {
      return undefined
    }
  }

  /** Load the stored document into memory, or keep the in-memory default. */
  const load = async () => {
    const unit = await openUnit()
    if (runtime.closed) {
      await unit?.close?.()
      return
    }
    if (unit === undefined) return
    runtime.unit = unit
    runtime.durable = true
    try {
      const all = await unit.loadAll()
      runtime.doc = migrate(all?.tables?.docs?.state)
    } catch (error) {
      ctx.logger?.warn?.(`balance-card: stored blueprint unreadable: ${messageOf(error)}`)
    }
  }

  runtime.ready = load().catch((error) => {
    ctx.logger?.warn?.(`balance-card: initialisation failed: ${messageOf(error)}`)
  })

  /**
   * Run one provider's script, sharing an in-flight run between the card's
   * refresh and the page's verification.
   *
   * A run against an unsaved draft does not replace the card's number: the
   * display area reports what the stored script last returned, so testing a
   * half-finished edit cannot leave a saved card showing an error nobody stored.
   * @param {string} providerId - the provider route to query.
   * @param {{source?: unknown, vars?: unknown, currency?: unknown} | undefined} draft - an unsaved draft, when verifying.
   * @returns {Promise<object>} the run's result.
   */
  const query = async (providerId, draft) => {
    await runtime.ready
    const stored = runtime.doc.scripts[providerId]
    const source = typeof draft?.source === 'string' ? draft.source : stored?.source
    if (typeof source !== 'string' || source.trim() === '') throw new Error('该提供方还没有查询脚本')
    const script = {
      source,
      vars: draft === undefined ? stored?.vars : normaliseVars(draft.vars),
      currency: textOf(draft?.currency) ?? textOf(stored?.currency) ?? '',
    }
    const provider = describeProviders(ctx).find(candidate => candidate.id === providerId)
    if (provider === undefined) throw new Error(`未知的提供方 "${providerId}"`)
    const record = stored !== undefined && signatureOf(stored.source, stored.vars) === signatureOf(script.source, script.vars)
    const key = `${providerId}\u0000${signatureOf(script.source, script.vars)}`
    const running = runtime.running.get(key)
    if (running !== undefined) return await running
    const task = serial(async () => {
      const credential = await resolveCredential(ctx, provider)
      const result = await runScript({ provider, script, apiKey: credential?.value, ctx })
      if (record) runtime.results.set(providerId, result)
      if (!result.ok) ctx.logger?.warn?.(`balance-card: ${providerId} query failed: ${result.error}`)
      return result
    })
    runtime.running.set(key, task)
    try {
      return await task
    } finally {
      runtime.running.delete(key)
    }
  }

  ctx.effect(() => () => {
    runtime.closed = true
    const unit = runtime.unit
    runtime.unit = undefined
    return unit?.close?.()
  }, 'balance-card: storage')

  ctx.inject(['connection'], (scope) => {
    /**
     * Register one exact fetch route on the shared authenticated channel.
     * @param {string} name - the endpoint below the route base.
     * @param {readonly string[]} methods - the methods this route owns.
     * @param {(request: Request) => Promise<Response>} handler - the handler.
     */
    const route = (name, methods, handler) => {
      scope.effect(() => scope.connection.fetch.register({
        path: `${ROUTE_BASE}/${name}`,
        methods: [...methods],
        requestBody: 'buffered',
        fetch: guarded(handler),
      }), `balance-card: ${name} route`)
    }

    route('state', ['GET'], async () => json(await snapshot(ctx, runtime)))

    route('script', ['POST'], async (request) => {
      const body = await readJson(request)
      const providerId = textOf(body.providerId)
      if (providerId === undefined) throw new Error('请求体缺少 providerId')
      const provider = describeProviders(ctx).find(candidate => candidate.id === providerId)
      if (provider === undefined) throw new Error(`未知的提供方 "${providerId}"`)
      if (typeof body.source !== 'string') throw new Error('请求体缺少 source')
      const previous = runtime.doc.scripts[providerId]
      // The verification record survives an edit: it is what lets the page say
      // "re-verify needed" instead of pretending the provider was never
      // verified. What it covers is decided by its signature, so an edited
      // script is unverified without losing that history.
      const next = {
        source: body.source,
        vars: normaliseVars(body.vars),
        currency: textOf(body.currency) ?? '',
        ...isRecord(previous?.verified) ? { verified: previous.verified } : {},
      }
      runtime.doc.scripts[providerId] = next
      if (!isVerified(next)) runtime.doc.cards = runtime.doc.cards.filter(id => id !== providerId)
      const durable = await persist(runtime, ensureUnit)
      return json({ ok: true, durable, state: await snapshot(ctx, runtime) })
    })

    route('verify', ['POST'], async (request) => {
      const body = await readJson(request)
      const providerId = textOf(body.providerId)
      if (providerId === undefined) throw new Error('请求体缺少 providerId')
      const result = await query(providerId, {
        source: body.source,
        vars: body.vars,
        currency: body.currency,
      })
      if (result.ok && body.persist !== false) {
        const source = typeof body.source === 'string' ? body.source : runtime.doc.scripts[providerId]?.source
        const vars = body.source === undefined ? runtime.doc.scripts[providerId]?.vars : normaliseVars(body.vars)
        runtime.doc.scripts[providerId] = {
          source,
          vars: normaliseVars(vars),
          currency: textOf(body.currency) ?? '',
          verified: { signature: signatureOf(source, vars), at: Date.now() },
        }
        // The run just became the stored script's result, so the card shows it
        // without waiting for the next refresh — including the case where this
        // verification is what made the provider eligible for the display area.
        runtime.results.set(providerId, result)
      }
      const durable = body.persist === false ? runtime.durable : await persist(runtime, ensureUnit)
      return json({ ok: result.ok, result, durable, state: await snapshot(ctx, runtime) })
    })

    route('layout', ['POST'], async (request) => {
      const body = await readJson(request)
      if (body.cards !== undefined) {
        if (!Array.isArray(body.cards)) throw new Error('请求体 cards 必须是数组')
        const seen = new Set()
        const cards = []
        for (const id of body.cards) {
          if (typeof id !== 'string' || seen.has(id)) continue
          if (!isVerified(runtime.doc.scripts[id])) continue
          seen.add(id)
          cards.push(id)
        }
        runtime.doc.cards = cards
      }
      if (body.refreshMinutes !== undefined) runtime.doc.refreshMinutes = clampMinutes(body.refreshMinutes)
      const durable = await persist(runtime, ensureUnit)
      return json({ ok: true, durable, state: await snapshot(ctx, runtime) })
    })

    route('refresh', ['POST'], async (request) => {
      const body = await readJson(request).catch(() => ({}))
      const requested = Array.isArray(body?.providerIds) ? body.providerIds.filter(id => typeof id === 'string') : undefined
      const targets = (requested ?? runtime.doc.cards).filter(providerId => typeof runtime.doc.scripts[providerId]?.source === 'string')
      // One card at a time, in display order, so the Host never runs two scripts
      // together; each failure still lands in its own slot.
      const results = {}
      for (const providerId of targets) {
        try {
          results[providerId] = await query(providerId, undefined)
        } catch (error) {
          results[providerId] = { ok: false, error: messageOf(error), at: Date.now(), ms: 0 }
        }
      }
      return json({ ok: true, results, state: await snapshot(ctx, runtime) })
    })
  })
}
