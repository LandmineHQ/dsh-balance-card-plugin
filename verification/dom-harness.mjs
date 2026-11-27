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
const { act } = await import('react-dom/test-utils')

let dictionaries = {}
const registered = {}
let moduleExports
globalThis.window.__ModuleLoader__ = {
  load: ({ factory }) => {
    moduleExports = factory((specifier) => {
      if (specifier === 'react') return React
      throw new Error(`unexpected require: ${specifier}`)
    })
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
      registered[options.id] = { options, component }
      return () => { delete registered[options.id] }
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
globalThis.fetch = async (url, init) => {
  const name = String(url).split('/api/balance-card/')[1]
  const body = init?.body === undefined ? undefined : JSON.parse(init.body)
  calls.push([name, body])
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
    return Response.json({ ok: true, results: {}, state: clone(model) })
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
const page = () => registered['balance-cards'].component

check('dictionaries registered', Boolean(dictionaries.zh) && Boolean(dictionaries.en))
check('sidebar component registered', registered['balance-card'] !== undefined, Object.keys(registered))
check('settings page registered', registered['balance-cards'] !== undefined, Object.keys(registered))
check('nav label resolves', registered['balance-cards'].options.label() === '余额卡片', registered['balance-cards'].options.label())

await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check('empty display area renders nothing', text() === '', text())

await act(async () => { root.render(React.createElement(page(), { t: translate, close: () => {} })) })
await settle()
check('page lists both providers', text().includes('Bohrium 波尔·科学空间') && text().includes('DeepSeek'), text().slice(0, 300))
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

await act(async () => { root.render(React.createElement(sidebar(), { wide: true, t: translate })) })
await settle()
check('sidebar card shows the provider', text().includes('Bohrium 波尔·科学空间'), text())
check('sidebar card shows the amount', text().includes('128.40'), text())
check('sidebar card names the unit', text().includes('PHOTON'), text())
check('sidebar card refresh button present', document.querySelector('.bc-icon-btn') !== null)

await act(async () => { root.render(React.createElement(sidebar(), { wide: false, t: translate })) })
await settle()
check('collapsed sidebar hides the card', text() === '', text())

await act(async () => { root.render(React.createElement(page(), { t: translate, close: () => {} })) })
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
check('unsaved failure leaves the card amount alone', text().includes('128.40'), text().slice(-600))

await click(button('保存'))
await settle()
check('saving an unverified script says it needs a re-verify', text().includes('重新验证后才能回到显示区'), text().slice(-400))

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURES`)
process.exit(failures === 0 ? 0 : 1)
