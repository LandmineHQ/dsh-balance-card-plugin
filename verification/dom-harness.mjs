/**
 * Browser-half harness: mounts the real components in jsdom against a stubbed
 * transport and drives the provider → script → verify → drag flow.
 *
 * Run: node dom-harness.mjs
 */
import { JSDOM } from 'jsdom'
import { readFile } from 'node:fs/promises'

const dom = new JSDOM('<!doctype html><html lang="zh"><head></head><body><div id="root"></div></body></html>', { url: 'http://127.0.0.1:3081/' })
globalThis.window = dom.window
globalThis.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.Event = dom.window.Event
globalThis.MouseEvent = dom.window.MouseEvent
globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0)
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const { act } = React

let dictionaries = {}
const registered = {}
let moduleExports
let lastFactory
const requireShim = (specifier) => {
  if (specifier === 'react') return React
  throw new Error(`unexpected require: ${specifier}`)
}
globalThis.window.__ModuleLoader__ = {
  load: ({ factory }) => {
    lastFactory = factory
    moduleExports = factory(requireShim)
  },
}

function translate(key, params) {
  const dict = dictionaries.zh ?? {}
  const template = dict[key] ?? key
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match))
}

const ctx = {
  effect: (callback) => { const disposer = callback(); return typeof disposer === 'function' ? disposer : () => {} },
  locale: { register: (ns, dicts) => { dictionaries = dicts; return () => {} }, bind: () => translate },
  slots: {
    inject: (key, callback) => callback(),
    register: (options, component) => {
      const key = options.key ?? options.id
      registered[key] = { options, component }
      return () => { delete registered[key] }
    },
  },
}

const model = {
  durable: true,
  refreshMinutes: 10,
  cards: [],
  providers: [
    {
      id: 'bohrium-club-auto', displayName: 'Bohrium 波尔·科学空间', settingsNs: 'llm-pi-ai',
      baseURL: 'https://82-club.landmine.online/v1', protocol: 'openai-responses', live: true,
      credential: { configured: true, source: 'file' }, script: null, verified: false, verifiedAt: null, result: null,
    },
    {
      id: 'deepseek', displayName: 'DeepSeek', settingsNs: 'llm-deepseek',
      baseURL: 'https://api.deepseek.com', protocol: null, live: true,
      credential: { configured: false, source: null }, script: null, verified: false, verifiedAt: null, result: null,
    },
  ],
  defaults: { template: 'async (request, done) => { done({ amount: 1 }) }' },
}
const clone = (value) => JSON.parse(JSON.stringify(value))
const calls = []
let refreshFails = false
let stateMissing = false
/** When set, a refresh reply waits for the harness, so a queue step is observable. */
let holdRefresh = false
let releaseRefresh = null
/** A provider whose refresh fails at the transport layer, as a dead route would. */
let throwFor = null
globalThis.fetch = async (url, init) => {
  const name = String(url).split('/api/balance-card/')[1]
  const body = init?.body === undefined ? undefined : JSON.parse(init.body)
  calls.push([name, body])
  // A disabled bundle never mounts its Host half, so its routes answer 404.
  if (name === 'state' && stateMissing) {
    return new Response(JSON.stringify({ ok: false, error: 'not found' }), { status: 404, headers: { 'content-type': 'application/json' } })
  }
  if (name === 'state') return Response.json(clone(model))
  if (name === 'script') {
    const provider = model.providers.find((item) => item.id === body.providerId)
    provider.script = { source: body.source, vars: body.vars, currency: body.currency }
    provider.verified = false
    provider.verifiedAt = provider.verifiedAt ?? null
    model.cards = model.cards.filter((id) => id !== body.providerId)
    return Response.json({ ok: true, durable: true, state: clone(model) })
  }
  if (name === 'verify') {
    const provider = model.providers.find((item) => item.id === body.providerId)
    // A vendor credit unit, not an ISO currency: the card must still name it.
    const result = String(body.source).includes('FAIL')
      ? { ok: false, error: 'HTTP 401', at: Date.now(), ms: 12 }
      : { ok: true, amount: 128.4, display: '128.4', currency: 'PHOTON', label: '', detail: '', at: Date.now(), ms: 34 }
    const same = provider.script !== null && provider.script.source === body.source
    if (same) provider.result = result
    if (result.ok && body.persist !== false) {
      provider.script = { source: body.source, vars: body.vars, currency: body.currency }
      provider.verified = true
      provider.verifiedAt = Date.now()
      provider.result = result
    }
    return Response.json({ ok: result.ok, result, durable: true, state: clone(model) })
  }
  if (name === 'layout') {
    if (body.cards !== undefined) model.cards = body.cards.filter((id) => model.providers.find((p) => p.id === id)?.verified === true)
    if (body.refreshMinutes !== undefined) model.refreshMinutes = body.refreshMinutes
    return Response.json({ ok: true, durable: true, state: clone(model) })
  }
  if (name === 'refresh') {
    const ids = Array.isArray(body?.providerIds) ? body.providerIds : model.cards
    if (throwFor !== null && ids.includes(throwFor)) throw new TypeError('Failed to fetch')
    const results = {}
    for (const id of ids) {
      const provider = model.providers.find((item) => item.id === id)
      if (provider === undefined) continue
      const result = refreshFails
        ? { ok: false, error: 'temporary upstream failure', at: Date.now(), ms: 18 }
        : { ok: true, amount: 130.25, display: '130.25', currency: 'PHOTON', at: Date.now(), ms: 42 }
      results[id] = result
      provider.result = result
    }
    // A held reply lets the harness look at the column between two queue steps.
    if (holdRefresh) await new Promise((resolve) => { releaseRefresh = resolve })
    return Response.json({ ok: true, results, state: clone(model) })
  }
  return new Response('not found', { status: 404 })
}

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
new Function('window', source)(globalThis.window)
moduleExports.apply(ctx)

let failures = 0
function check(label, condition, detail) {
  if (condition) console.log(`PASS ${label}`)
  else { failures += 1; console.log(`FAIL ${label}`, String(detail ?? '').slice(0, 400)) }
}

const root = createRoot(document.getElementById('root'))
const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) }) }
const text = () => document.getElementById('root').textContent ?? ''
const button = (label) => [...document.querySelectorAll('button')].find((element) => (element.textContent ?? '').trim() === label)
const buttons = (label) => [...document.querySelectorAll('button')].filter((element) => (element.textContent ?? '').trim() === label)
const click = (element) => act(async () => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })

async function typeInto(element, value) {
  await act(async () => {
    const prototype = element.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, value)
    element.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
}

const sidebar = () => registered['balance-card'].component
const bundleConfigKey = '@local/dsh-balance-card'
const page = () => registered[bundleConfigKey].component

check('dictionaries registered', Boolean(dictionaries.zh) && Boolean(dictionaries.en))
check('sidebar component registered', registered['balance-card'] !== undefined, Object.keys(registered))
check('bundle configuration registered', registered[bundleConfigKey] !== undefined, Object.keys(registered))
check('settings section is no longer claimed', registered['balance-cards'] === undefined, Object.keys(registered))
check('configuration is registered at the bundle level, not per row', registered['@local/dsh-balance-card#balance-card'] === undefined, Object.keys(registered))
check('bundle configuration is keyed by package name', registered[bundleConfigKey].options.name === 'plugins.bundle.config' && registered[bundleConfigKey].options.key === bundleConfigKey, registered[bundleConfigKey].options)

await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check('empty display area renders nothing', text() === '', text())

await act(async () => { root.render(React.createElement(page(), { view: 'page', t: translate })) })
await settle()
check('page lists both providers', text().includes('Bohrium 波尔·科学空间') && text().includes('DeepSeek'), text().slice(0, 300))
check('page does not repeat the host heading', !text().includes('余额卡片'), text().slice(0, 200))
check('missing-script chip', (text().match(/未配置脚本/g) ?? []).length === 2, text().slice(0, 400))
check('credential chips', text().includes('凭据已就绪') && text().includes('未找到凭据'), text().slice(0, 400))
check('drop zone empty copy', text().includes('把已验证的提供方拖到这里'), text().slice(0, 400))
check('durable note', text().includes('蓝图保存在本机'), text().slice(0, 300))
check('add explains itself instead of going dead', buttons('添加').every((element) => element.disabled === false))
await click(buttons('添加')[0])
await settle()
check('adding an unverified provider explains why', text().includes('请先验证查询脚本'), text().slice(0, 400))

await click(button('编辑'))
await settle()
check('editor opened', text().includes('查询脚本'), text().slice(-400))
const textarea = document.querySelector('textarea#bc-script')
check('editor seeded with the template', textarea.value.includes('done({ amount: 1 })'), textarea.value)
check('editor offers a provider select', document.querySelector('select.bc-select') !== null)
check('provider select lists both providers', document.querySelectorAll('select.bc-select option').length === 2)
check('script field is labelled', document.querySelector('label[for="bc-script"]') !== null)

await typeInto(textarea, "async (request, done) => {\n  const res = await request({ url: '/user/balance' })\n  done({ amount: res.json.balance, currency: 'PHOTON' })\n}")
await click(button('验证并保存'))
await settle()
check('verify call reached the Host', calls.some(([name]) => name === 'verify'), calls)
check('verify success shown', text().includes('毫秒内成功'), text().slice(-300))
check('amount rendered in the result', text().includes('128.40'), text().slice(-300))
check('unfamiliar currency is named', text().includes('PHOTON'), text().slice(-300))
check('provider became verified', text().includes('已验证'), text().slice(0, 400))

await click(button('添加'))
await settle()
check('layout call reached the Host', calls.some(([name, body]) => name === 'layout' && Array.isArray(body?.cards)), calls)
check('display area shows the card', text().includes('已在显示区'), text().slice(0, 500))

// Verify and add a second provider so the multi-card sidebar keeps one button per row.
const deepseekRow = [...document.querySelectorAll('.bc-item')]
  .find((row) => row.querySelector('.bc-item-name-text')?.textContent === 'DeepSeek')
const deepseekEdit = [...(deepseekRow?.querySelectorAll('button') ?? [])]
  .find((element) => element.textContent.trim() === '编辑')
await click(deepseekEdit)
await settle()
await click(button('验证并保存'))
await settle()
await click(button('添加'))
await settle()
check('second verified provider can be added', JSON.stringify(model.cards) === '["bohrium-club-auto","deepseek"]', model.cards)
const pageCards = [...document.querySelectorAll('.bc-page-card')]
check('blueprint display cards retain their stacked card class', pageCards.length === 2 && pageCards.every((card) => card.querySelector('.bc-head') && card.querySelector('.bc-meta')), pageCards.map((card) => card.className))
check('blueprint preview also keeps one refresh button per card', pageCards.every((card) => card.querySelector('.bc-refresh-btn')))
const deepseekPageCard = pageCards.find((card) => card.querySelector('.bc-name')?.textContent === 'DeepSeek')
await click(deepseekPageCard?.querySelector('.bc-refresh-btn'))
await settle()
check('blueprint preview refreshes only its provider', calls.some(([name, body]) => name === 'refresh' && JSON.stringify(body?.providerIds) === '["deepseek"]'), calls)
check('blueprint preview reports refreshed amount', text().includes('余额刷新成功：DeepSeek · 130.25 PHOTON'), text())
check('blueprint refresh feedback is announced to assistive tech', document.querySelector('.bc-toolbar + .bc-note[role="status"][aria-live="polite"]') !== null)

await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check('sidebar shows both providers', text().includes('Bohrium 波尔·科学空间') && text().includes('DeepSeek'), text())
check('sidebar has one right-side refresh action per card', document.querySelectorAll('.bc-card .bc-card-right .bc-refresh-btn').length === 2)
check('sidebar card names the unit', text().includes('PHOTON'), text())
check('a persistent live region is mounted', document.querySelector('.bc-sr-only[aria-live="polite"]') !== null)
const deepseekSidebarCard = [...document.querySelectorAll('.bc-card')]
  .find((card) => card.querySelector('.bc-name')?.textContent === 'DeepSeek')
const deepseekRefreshButton = deepseekSidebarCard?.querySelector('.bc-refresh-btn')
check('refresh button names its provider accessibly', deepseekRefreshButton?.getAttribute('aria-label') === '刷新DeepSeek余额', deepseekRefreshButton?.getAttribute('aria-label'))
await click(deepseekRefreshButton)
await settle()
check('manual refresh queries only the clicked provider', calls.some(([name, body]) => name === 'refresh' && JSON.stringify(body?.providerIds) === '["deepseek"]'), calls)
check('manual refresh announces provider and returned amount', text().includes('余额刷新成功：DeepSeek · 130.25 PHOTON'), text())
check('manual refresh adopts the returned amount', text().includes('130.25'), text())
const firstAnnouncement = document.querySelector('.bc-sr-only')?.textContent
check('visual toast does not intercept sidebar clicks', window.getComputedStyle(document.querySelector('.bc-toast')).pointerEvents === 'none')
await click(deepseekRefreshButton)
await settle()
check('same-result refresh changes the live announcement node text', document.querySelector('.bc-sr-only')?.textContent !== firstAnnouncement)
refreshFails = true
const bohriumSidebarCard = [...document.querySelectorAll('.bc-card')]
  .find((card) => card.querySelector('.bc-name')?.textContent === 'Bohrium 波尔·科学空间')
await click(bohriumSidebarCard?.querySelector('.bc-refresh-btn'))
await settle()
check('manual refresh reports an upstream failure', text().includes('刷新Bohrium 波尔·科学空间失败：temporary upstream failure'), text())
const storedResultAfterRefreshFailure = clone(model.providers[0].result)
refreshFails = false

await act(async () => { root.render(React.createElement(sidebar(), { wide: false, t: translate })) })
await settle()
check('collapsed sidebar hides the card', text() === '', text())

await act(async () => { root.render(React.createElement(page(), { view: 'page', t: translate })) })
await settle()
await click(button('编辑'))
await settle()
const failingTextarea = document.querySelector('textarea#bc-script')
await typeInto(failingTextarea, "async (request, done) => { done({ error: 'FAIL' }) }")
check('editing clears the previous run panel', !text().includes('毫秒内成功'), text().slice(-300))
await click(button('验证并保存'))
await settle()
check('failed verification is reported', text().includes('HTTP 401'), text().slice(-400))
check('unsaved failure leaves the stored chip verified', text().includes('已验证'), text().slice(0, 400))
check('unsaved failure leaves the stored refresh result alone', JSON.stringify(model.providers[0].result) === JSON.stringify(storedResultAfterRefreshFailure), model.providers[0].result)

await click(button('保存'))
await settle()
check('saving an unverified script says it needs a re-verify', text().includes('重新验证后才能回到显示区'), text().slice(-400))

// Each card counts down to its own moment: one whose stored balance is older
// than the interval is queried, and the fresh card beside it is left alone.
const amountOf = (name) => {
  const card = [...document.querySelectorAll('.bc-card')]
    .find((element) => element.querySelector('.bc-name')?.textContent === name)
  return card?.querySelector('.bc-amount')?.textContent ?? null
}
const refreshCallsSince = (mark) => calls.slice(mark).filter(([name]) => name === 'refresh')

model.cards = ['bohrium-club-auto', 'deepseek']
delete model.refreshMinutes
for (const provider of model.providers) provider.verified = true
model.providers[0].result = { ok: true, amount: 9, display: '9', currency: 'USD', at: Date.now() - 20 * 60_000, ms: 10 }
model.providers[1].result = { ok: true, amount: 5, display: '5', currency: 'USD', at: Date.now(), ms: 10 }
holdRefresh = true
moduleExports = lastFactory(requireShim)
await act(async () => { moduleExports.apply(ctx) })
const staleMark = calls.length
await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check(
  'only the card past its own deadline is queried',
  refreshCallsSince(staleMark).length === 1 && JSON.stringify(refreshCallsSince(staleMark)[0][1]?.providerIds) === '["bohrium-club-auto"]',
  refreshCallsSince(staleMark),
)
check('both cards show what they already stored', amountOf('Bohrium 波尔·科学空间') === '$9.00' && amountOf('DeepSeek') === '$5.00', [amountOf('Bohrium 波尔·科学空间'), amountOf('DeepSeek')])
releaseRefresh?.()
releaseRefresh = null
await settle()
check('the stale card adopts its new amount', amountOf('Bohrium 波尔·科学空间')?.includes('130.25') === true, amountOf('Bohrium 波尔·科学空间'))
check('the fresh card keeps its own amount and its own clock', amountOf('DeepSeek') === '$5.00', amountOf('DeepSeek'))
check('refreshing one card does not re-query the other', refreshCallsSince(staleMark).length === 1, refreshCallsSince(staleMark))
holdRefresh = false

// A clock that is still running, not just a deadline already in the past: one
// card is seconds away from its own moment while the other has minutes left.
model.cards = ['bohrium-club-auto', 'deepseek']
model.providers[0].result = { ok: true, amount: 9, display: '9', currency: 'USD', at: Date.now() - 15 * 60_000 + 1200, ms: 10 }
model.providers[1].result = { ok: true, amount: 5, display: '5', currency: 'USD', at: Date.now(), ms: 10 }
moduleExports = lastFactory(requireShim)
await act(async () => { moduleExports.apply(ctx) })
const clockMark = calls.length
await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)) })
check('a card still inside its interval is not queried yet', refreshCallsSince(clockMark).length === 0, refreshCallsSince(clockMark))
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1800)) })
check(
  'the card whose own deadline arrived is queried on its own clock',
  refreshCallsSince(clockMark).length === 1 && JSON.stringify(refreshCallsSince(clockMark)[0][1]?.providerIds) === '["bohrium-club-auto"]',
  refreshCallsSince(clockMark),
)
check('the card with minutes left is still untouched', amountOf('DeepSeek') === '$5.00', amountOf('DeepSeek'))

// A cold start: no stored amount, so every card is due at once. The queue runs
// them one at a time, and each amount is on screen before the next query goes
// out — the column fills card by card instead of waiting for one batch.
model.cards = ['bohrium-club-auto', 'deepseek']
for (const provider of model.providers) {
  provider.result = null
  provider.verified = true
}
holdRefresh = true
moduleExports = lastFactory(requireShim)
await act(async () => { moduleExports.apply(ctx) })
const coldStartMark = calls.length
await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check(
  'a cold start queries the first card before the second',
  refreshCallsSince(coldStartMark).length === 1 && JSON.stringify(refreshCallsSince(coldStartMark)[0][1]?.providerIds) === '["bohrium-club-auto"]',
  refreshCallsSince(coldStartMark),
)
check(
  'the waiting card says it is queued, not that it is being queried',
  [...document.querySelectorAll('.bc-card .bc-refresh-btn')].filter((element) => element.getAttribute('data-queued') === 'true').length === 1,
  [...document.querySelectorAll('.bc-card .bc-refresh-btn')].map((element) => element.getAttribute('data-queued')),
)
check(
  'no card shows a number before its own query returned',
  amountOf('Bohrium 波尔·科学空间') === '—' && amountOf('DeepSeek') === '—',
  [amountOf('Bohrium 波尔·科学空间'), amountOf('DeepSeek')],
)
releaseRefresh?.()
releaseRefresh = null
await settle()
check('the answered card shows its amount immediately', amountOf('Bohrium 波尔·科学空间')?.includes('130.25') === true, amountOf('Bohrium 波尔·科学空间'))
check('the other card is still empty while its query waits', amountOf('DeepSeek') === '—', amountOf('DeepSeek'))
check(
  'the second card is queried only after the first settled',
  refreshCallsSince(coldStartMark).length === 2 && JSON.stringify(refreshCallsSince(coldStartMark)[1][1]?.providerIds) === '["deepseek"]',
  refreshCallsSince(coldStartMark),
)
releaseRefresh?.()
releaseRefresh = null
await settle()
check(
  'the column ends up complete, one card after another',
  amountOf('Bohrium 波尔·科学空间')?.includes('130.25') === true && amountOf('DeepSeek')?.includes('130.25') === true,
  [amountOf('Bohrium 波尔·科学空间'), amountOf('DeepSeek')],
)
holdRefresh = false

// One card failing to reach the Host must not strand the cards behind it: the
// queue moves on, and the card that never answered keeps the number it had.
model.cards = ['bohrium-club-auto', 'deepseek']
for (const provider of model.providers) provider.result = null
throwFor = 'bohrium-club-auto'
moduleExports = lastFactory(requireShim)
await act(async () => { moduleExports.apply(ctx) })
const failureMark = calls.length
await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)) })
check(
  'a failed card is followed by the next card in the queue',
  refreshCallsSince(failureMark).length === 2 && JSON.stringify(refreshCallsSince(failureMark).map(([, call]) => call?.providerIds)) === '[["bohrium-club-auto"],["deepseek"]]',
  refreshCallsSince(failureMark),
)
check('the card that answered shows its amount', amountOf('DeepSeek')?.includes('130.25') === true, amountOf('DeepSeek'))
check('the card that never answered keeps what it had', amountOf('Bohrium 波尔·科学空间') === '—', amountOf('Bohrium 波尔·科学空间'))
throwFor = null

// The Host always states an interval; the browser still carries the default, so a
// blueprint written before the interval existed reads as fifteen minutes.
await act(async () => { root.render(React.createElement(page(), { view: 'page', t: translate })) })
await settle()
const intervalInput = document.querySelector('.bc-toolbar input[type="number"]')
check('an unstated interval reads as fifteen minutes', intervalInput?.value === '15', intervalInput?.value)

// The section renders while the bundle is on, but the row's Host half can be off
// on its own; the 404 then has to name that remedy. A second factory run gives
// this check its own store, since state is otherwise cached.
stateMissing = true
moduleExports = lastFactory(requireShim)
await act(async () => { moduleExports.apply(ctx) })
await settle()
await act(async () => { root.render(React.createElement(page(), { view: 'page', t: translate })) })
await settle()
check('a stopped component explains the 404 and keeps a re-read control', text().includes('本插件的组件当前未运行') && buttons('重新读取').length === 1, text())
stateMissing = false

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
