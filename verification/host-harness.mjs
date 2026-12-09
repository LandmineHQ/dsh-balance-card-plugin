/**
 * Host-half harness: mounts the bundle's Host code against fake services and a
 * local echo server, then drives every route it registers.
 *
 * Run: node host-harness.mjs
 */
import { createServer } from 'node:http'
import { apply } from '../index.js'

/** How many `/slow` runs overlapped; the Host must never let that pass 1. */
let overlap = 0
let peakOverlap = 0

const echo = createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => { body += chunk })
  req.on('end', () => {
    if (req.url === '/hang') return
    if (req.url === '/slow') {
      overlap += 1
      peakOverlap = Math.max(peakOverlap, overlap)
      setTimeout(() => {
        overlap -= 1
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ path: req.url, wallet: { total_balance: '7.50', currency: 'USD' } }))
      }, 60)
      return
    }
    if (req.url === '/missing') {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: 'nope' }))
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      path: req.url,
      method: req.method,
      authorization: req.headers.authorization ?? null,
      suite: req.headers['x-suite'] ?? null,
      contentType: req.headers['content-type'] ?? null,
      body,
      wallet: { total_balance: '12.34', currency: 'CNY' },
    }))
  })
})
await new Promise((resolve) => echo.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${echo.address().port}`

/** Services the plugin reads, with the JSON backend appearing only after a delay. */
const stored = { tables: { docs: {} }, global: null }
const unit = {
  loadAll: async () => stored,
  putRecord: async (table, key, value) => { stored.tables[table][key] = JSON.parse(JSON.stringify(value)) },
  deleteRecord: async () => {},
  deleteRecords: async () => {},
  setGlobal: async (value) => { stored.global = value },
  close: async () => {},
}
let backendMounted = false
setTimeout(() => { backendMounted = true }, 300)
const services = {
  storage: {
    backend: {
      get: (name) => {
        if (!backendMounted || name !== 'json') throw new Error(`storage backend '${name}' is not registered`)
        return { kv: { open: async () => unit } }
      },
    },
  },
  llm: {
    listConfigurableProviders: () => [
      { provider: 'bohrium-club-auto', displayName: 'Bohrium 波尔·科学空间', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'bohrium-club-auto'] },
      { provider: 'second-wallet', displayName: 'Second wallet', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'second-wallet'] },
      { provider: 'unused-catalog-route', displayName: 'Catalog route', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'unused-catalog-route'] },
      { provider: 'no-settings-route', displayName: 'No settings', settingsNs: 'other-row', settingsPath: [] },
    ],
    listProviders: () => [
      { id: 'bohrium-club-auto', name: 'Bohrium 波尔·科学空间' },
      { id: 'second-wallet', name: 'Second wallet' },
    ],
  },
  settings: {
    describe: () => [
      {
        ns: 'llm-pi-ai',
        value: {
          providers: {
            'bohrium-club-auto': { baseURL: origin, apiKeyEnv: 'BC_TEST_KEY', headers: { 'x-suite': 'balance' } },
            'second-wallet': { baseURL: origin, apiKeyEnv: 'BC_TEST_KEY' },
          },
        },
      },
      { ns: 'other-row', value: {} },
    ],
  },
  credentials: { resolve: async (ref) => (ref === 'BC_TEST_KEY' ? { value: 'secret-value', source: 'env' } : undefined) },
}

const routes = new Map()
const logs = []
const ctx = {
  logger: { info: (m) => logs.push(['info', m]), warn: (m) => logs.push(['warn', m]) },
  get: (name) => services[name],
  effect: (callback) => { const disposer = callback(); return typeof disposer === 'function' ? disposer : () => {} },
  inject: (_deps, callback) => {
    callback({
      effect: (callback2) => { const disposer = callback2(); return typeof disposer === 'function' ? disposer : () => {} },
      connection: {
        fetch: {
          register: (route) => { routes.set(route.path, route); return async () => { routes.delete(route.path) } },
        },
      },
    })
  },
}

apply(ctx)

async function call(name, body) {
  const route = routes.get(`/api/balance-card/${name}`)
  if (route === undefined) throw new Error(`route missing: ${name}`)
  const request = body === undefined
    ? new Request(`http://127.0.0.1:3081/api/balance-card/${name}`, { method: route.methods[0] })
    : new Request(`http://127.0.0.1:3081/api/balance-card/${name}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

let failures = 0
function check(label, condition, detail) {
  if (condition) console.log(`PASS ${label}`)
  else { failures += 1; console.log(`FAIL ${label}`, JSON.stringify(detail ?? null).slice(0, 400)) }
}

console.log('routes:', [...routes.keys()].join(', '))

// The backend mounts 300 ms after activation; the startup open must wait for it.
let state = await call('state')
check('durable despite a late backend', state.body.durable === true, state.body.durable)
check('state 200', state.status === 200, state)
check('only configured providers listed', state.body.providers.map((p) => p.id).sort().join(',') === 'bohrium-club-auto,second-wallet', state.body.providers)
check('a fresh blueprint refreshes every 15 minutes', state.body.refreshMinutes === 15, state.body.refreshMinutes)
const provider = state.body.providers.find((p) => p.id === 'bohrium-club-auto')
check('baseURL projected', provider.baseURL === origin, provider)
check('credential resolved without leaking secret', provider.credential.configured === true && provider.credential.source === 'env', provider.credential)
check('no secret in payload', !JSON.stringify(state.body).includes('secret-value'))
check('template offered', typeof state.body.defaults.template === 'string' && state.body.defaults.template.length > 0)

const SCRIPT = "async (request, done) => {\n  const res = await request({ url: '/wallet' })\n  if (!res.ok) return done({ error: 'HTTP ' + res.status })\n  done({ amount: res.json.wallet.total_balance, currency: res.json.wallet.currency, label: 'harness' })\n}"

let saved = await call('script', { providerId: 'bohrium-club-auto', source: SCRIPT, vars: { NOTE: 'x' }, currency: 'CNY' })
check('script saved', saved.status === 200 && saved.body.ok === true, saved)
check('saved script is unverified', saved.body.state.providers[0].verified === false, saved.body.state.providers[0])

let verified = await call('verify', { providerId: 'bohrium-club-auto', source: SCRIPT, vars: { NOTE: 'x' }, currency: 'CNY' })
check('verify ok', verified.status === 200 && verified.body.ok === true && verified.body.result.ok === true, verified.body)
check('amount normalized from string', verified.body.result.amount === 12.34 && verified.body.result.currency === 'CNY', verified.body.result)
check('verification recorded', verified.body.state.providers[0].verified === true, verified.body.state.providers[0])
check('verification result visible to the card', verified.body.state.providers[0].result?.ok === true, verified.body.state.providers[0].result)

let layout = await call('layout', { cards: ['bohrium-club-auto', 'ghost-provider'] })
check('layout keeps verified only', JSON.stringify(layout.body.state.cards) === '["bohrium-club-auto"]', layout.body.state.cards)

let refreshed = await call('refresh', {})
check('refresh ran the card', refreshed.body.results['bohrium-club-auto']?.ok === true, refreshed.body.results)

const AUTH_SCRIPT = "async (request, done) => {\n  const res = await request({ url: '/auth', headers: { 'X-Custom': 'yes' } })\n  done({ amount: [res.json.authorization, res.json.suite, res.json.path].join('|') })\n}"
let auth = await call('verify', { providerId: 'bohrium-club-auto', source: AUTH_SCRIPT, vars: {}, currency: 'USD', persist: false })
check('bearer + provider headers reach the endpoint', auth.body.result.display === 'Bearer secret-value|balance|/auth', auth.body.result)
check('non-persisted verify leaves blueprint alone', auth.body.state.providers[0].script.source === SCRIPT, auth.body.state.providers[0].script)

const POST_SCRIPT = "async (request, done) => {\n  const res = await request({ url: '/post', method: 'POST', body: { probe: 1 } })\n  done({ amount: res.json.body === '{\"probe\":1}' && res.json.contentType === 'application/json' ? 7 : 0 })\n}"
let post = await call('verify', { providerId: 'bohrium-club-auto', source: POST_SCRIPT, vars: {}, persist: false })
check('JSON body posted', post.body.result.ok === true && post.body.result.amount === 7, post.body.result)

const ERROR_SCRIPT = "async (request, done) => {\n  const res = await request({ url: '/missing' })\n  done({ error: 'HTTP ' + res.status + ' ' + (res.json?.error ?? '') })\n}"
let errorRun = await call('verify', { providerId: 'bohrium-club-auto', source: ERROR_SCRIPT, vars: {}, persist: false })
check('HTTP failure surfaces', errorRun.body.result.ok === false && errorRun.body.result.error === 'HTTP 404 nope', errorRun.body.result)

const CALLBACK_SCRIPT = "function (request, done) {\n  request({ url: '/wallet' }, (res) => { done(res.json.wallet.total_balance) })\n}"
let callbackRun = await call('verify', { providerId: 'bohrium-club-auto', source: CALLBACK_SCRIPT, vars: {}, currency: 'USD', persist: false })
check('callback style works', callbackRun.body.result.ok === true && callbackRun.body.result.amount === 12.34, callbackRun.body.result)

const BARE_BODY = "const res = await request({ url: '/wallet' })\ndone({ amount: res.json.wallet.total_balance })"
let bare = await call('verify', { providerId: 'bohrium-club-auto', source: BARE_BODY, vars: {}, persist: false })
check('bare statement body is wrapped', bare.body.result.ok === true && bare.body.result.amount === 12.34, bare.body.result)

let broken = await call('verify', { providerId: 'bohrium-club-auto', source: 'async () => { throw new Error("boom") }', vars: {} })
check('throwing script reports failure', broken.body.ok === false && /boom/.test(broken.body.result.error), broken.body.result)

let syntax = await call('verify', { providerId: 'bohrium-club-auto', source: '(((', vars: {} })
check('syntax error reported', syntax.body.ok === false && /脚本无法解析/u.test(syntax.body.result.error), syntax.body.result)

let hang = await call('verify', { providerId: 'bohrium-club-auto', source: "async (request, done) => {\n  const res = await request({ url: '/hang', timeoutMs: 300 })\n  done({ amount: res.status })\n}", vars: {}, persist: false })
check('request timeout reported', hang.body.ok === false && /超时/u.test(hang.body.result.error), hang.body.result)

let unknown = await call('script', { providerId: 'nope', source: SCRIPT })
check('unknown provider rejected', unknown.status === 400 && unknown.body.ok === false, unknown)

let edited = await call('script', { providerId: 'bohrium-club-auto', source: SCRIPT.replace('harness', 'edited'), vars: { NOTE: 'x' }, currency: 'CNY' })
check('editing resumes verification', edited.body.state.providers[0].verified === false, edited.body.state.providers[0])
check('editing keeps the verification history', edited.body.state.providers[0].verifiedAt !== null, edited.body.state.providers[0])

let minutes = await call('layout', { refreshMinutes: 5000 })
check('refresh interval clamped', minutes.body.state.refreshMinutes === 1440, minutes.body.state.refreshMinutes)

// Two cards named in one refresh call: the Host walks them instead of racing
// them, so the browser can time each card on its own clock.
const SLOW_SCRIPT = "async (request, done) => {\n  const res = await request({ url: '/slow' })\n  done({ amount: res.json.wallet.total_balance, currency: res.json.wallet.currency })\n}"
for (const id of ['bohrium-club-auto', 'second-wallet']) {
  await call('script', { providerId: id, source: SLOW_SCRIPT, vars: {}, currency: 'USD' })
  await call('verify', { providerId: id, source: SLOW_SCRIPT, vars: {}, currency: 'USD' })
}
peakOverlap = 0
const serial = await call('refresh', { providerIds: ['bohrium-club-auto', 'second-wallet'] })
check(
  'one refresh call answers every card it names',
  serial.body.results['bohrium-club-auto']?.ok === true && serial.body.results['second-wallet']?.ok === true,
  serial.body.results,
)
check('two cards are never queried at the same moment', peakOverlap === 1, peakOverlap)

check('persisted to unit', typeof stored.tables.docs.state === 'object', stored.tables.docs.state)
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`)
echo.close()
process.exit(failures === 0 ? 0 : 1)
