/**
 * Browser half of the balance-card bundle.
 *
 * Two surfaces share one module-level store, so saving a script reaches the
 * sidebar card immediately:
 *
 * - `sidebar.footer.action` — the small card under the session list, beside the
 *   account row, one row per provider the user dropped into the display area.
 * - `plugins.row.config` — the blueprint page, opened from this plugin's own row
 *   in the Plugins page: every configured provider as a list item with its own
 *   edit button, a code editor for that provider's query script, and the display
 *   area only verified providers may enter by dragging.
 *
 * Nothing here imports a Harness Client package: the card and the page are plain
 * React over the theme's alias tokens, and every Host call is one authenticated
 * JSON route.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-balance-card',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Dictionary namespace owned by this bundle. */
    const NS = 'balanceCard'
    /** This package's name, as the bundle patch and the client manifest declare it. */
    const PACKAGE_NAME = '@local/dsh-balance-card'
    /** Row id the bundle patch inserts; the Plugins page keys its configuration by it. */
    const ENTRY_ID = 'balance-card'
    /** Route base the Host half registers on the shared authenticated channel. */
    const ROUTE_BASE = 'api/balance-card'
    /** How long a state read stays fresh before a surface reads again. */
    const STATE_MAX_AGE_MS = 5_000
    /** Credential source layer → dictionary key, for the chip's tooltip. */
    const CREDENTIAL_KEYS = {
      env: 'credentialEnv',
      file: 'credentialFile',
      'project-env': 'credentialEnv',
      'user-env': 'credentialEnv',
      account: 'credentialAccount',
      settings: 'credentialSettings',
    }
    /** Locale tag for number grouping; the page's own language is authoritative. */
    const NUMBER_LOCALE = typeof navigator !== 'undefined' && typeof navigator.language === 'string'
      ? navigator.language : 'zh-CN'

    /** English copy. */
    const en = {
      summaryEmpty: 'No provider selected',
      summaryLine: 'Showing {count} provider(s) · refresh every {minutes} min',
      pageIntro: 'Every configured provider is a list item with its own query script. A verified provider can be dragged into the display area, where its balance shows beside the account row.',
      durable: 'The blueprint is stored on this machine.',
      notDurable: 'No JSON storage backend is loaded, so this blueprint lives in memory for this process only.',
      providers: 'Providers',
      providersHint: 'Providers configured under Settings → Models.',
      display: 'Display area',
      displayHint: 'Cards appear at the left, under the session list. Drag a verified provider here, or use Add.',
      noProviders: 'No configured provider yet. Add one under Settings → Models first.',
      noCards: 'Nothing here yet.',
      dropHere: 'Drop a verified provider here',
      dragHint: 'Drag this item into the display area',
      needVerify: 'Verify the query script before adding this provider to the display area.',
      edit: 'Edit',
      editTitle: 'Query script',
      pickProvider: 'Provider',
      add: 'Add',
      remove: 'Remove',
      inDisplay: 'In display area',
      close: 'Close',
      back: 'Back',
      script: 'Script',
      scriptHint: 'A function that receives request(options[, callback]) and done(result). `request` resolves relative paths against the provider base URL and adds the resolved credential as a Bearer token unless the script sets one. Call done({ amount, currency }) — or return that object.',
      variables: 'Variables',
      variablesHint: 'One KEY=value per line, available to the script as ctx.vars.',
      currency: 'Currency',
      currencyHint: 'Used when the script returns a bare number, such as CNY or USD.',
      template: 'Insert template',
      resetTemplate: 'Reset to template',
      verify: 'Verify and save',
      verifyOnly: 'Run only',
      save: 'Save',
      saving: 'Saving…',
      verifying: 'Querying…',
      saved: 'Saved',
      savedNeedsVerify: 'Saved — verify again to return it to the display area',
      verified: 'Verified',
      unverified: 'Not verified',
      stale: 'Re-verify needed',
      missing: 'No script',
      failed: 'Query failed',
      credentialReady: 'Credential ready',
      credentialMissing: 'No credential found',
      credentialAccount: 'Account session',
      credentialEnv: 'Environment variable',
      credentialFile: 'Stored credential',
      credentialSettings: 'Provider settings',
      refreshAll: 'Refresh all',
      refreshing: 'Refreshing…',
      refresh: 'Refresh',
      refreshOne: 'Refresh {provider} balance',
      refreshingOne: 'Refreshing {provider} balance',
      refreshSuccess: 'Balance refreshed: {provider} · {amount}',
      refreshAllSuccess: 'All balances refreshed successfully.',
      refreshFailedFor: 'Could not refresh {provider}: {error}',
      refreshFailed: 'Refresh failed',
      interval: 'Auto refresh',
      minutes: 'min',
      never: 'Never queried',
      justNow: 'just now',
      minutesAgo: '{count} min ago',
      hoursAgo: '{count} h ago',
      daysAgo: '{count} d ago',
      queryFailed: 'Query failed',
      resultOk: 'Succeeded in {ms} ms',
      resultFail: 'Failed in {ms} ms',
      noBaseURL: 'This provider has no base URL; scripts must use absolute URLs.',
      stateError: 'The balance service did not answer.',
      retry: 'Retry',
      removeHint: 'Remove from the display area',
      moveUp: 'Move up',
      moveDown: 'Move down',
    }

    /** Simplified Chinese copy. */
    const zh = {
      summaryEmpty: '未选择提供方',
      summaryLine: '已显示 {count} 个提供方 · 每 {minutes} 分钟刷新',
      pageIntro: '每个已配置的提供方都是一个可编辑的列表项，各自拥有查询脚本。验证通过的提供方可以拖入显示区，它的余额会显示在左侧账号栏旁边。',
      durable: '蓝图保存在本机。',
      notDurable: '未加载 JSON 存储后端，本次蓝图只保存在内存中，重启后丢失。',
      providers: '提供方',
      providersHint: '来自 设置 → 模型 中已配置的提供方。',
      display: '显示区',
      displayHint: '卡片显示在左侧会话列表下方。把已验证的提供方拖到这里，或点“添加”。',
      noProviders: '还没有已配置的提供方，请先在 设置 → 模型 中添加。',
      noCards: '显示区还是空的。',
      dropHere: '把已验证的提供方拖到这里',
      dragHint: '把该项拖入显示区',
      needVerify: '请先验证查询脚本，再把它加入显示区。',
      edit: '编辑',
      editTitle: '查询脚本',
      pickProvider: '提供方',
      add: '添加',
      remove: '移除',
      inDisplay: '已在显示区',
      close: '关闭',
      back: '返回',
      script: '脚本',
      scriptHint: '函数会收到 request(options[, callback]) 与 done(result)。request 会把相对路径拼到提供方 baseURL 上，并在脚本未自行设置时补上 Bearer 凭据。用 done({ amount, currency }) 交回结果，或直接返回该对象。',
      variables: '变量',
      variablesHint: '每行一个 KEY=value，脚本里通过 ctx.vars 读取。',
      currency: '币种',
      currencyHint: '脚本只返回数字时使用的币种，例如 CNY、USD。',
      template: '插入模板',
      resetTemplate: '重置为模板',
      verify: '验证并保存',
      verifyOnly: '仅运行',
      save: '保存',
      saving: '保存中…',
      verifying: '查询中…',
      saved: '已保存',
      savedNeedsVerify: '已保存 — 重新验证后才能回到显示区',
      verified: '已验证',
      unverified: '未验证',
      stale: '需重新验证',
      missing: '未配置脚本',
      failed: '查询失败',
      credentialReady: '凭据已就绪',
      credentialMissing: '未找到凭据',
      credentialAccount: '账号登录态',
      credentialEnv: '环境变量',
      credentialFile: '已存凭据',
      credentialSettings: '提供方设置',
      refreshAll: '全部刷新',
      refreshing: '刷新中…',
      refresh: '刷新',
      refreshOne: '刷新{provider}余额',
      refreshingOne: '正在刷新{provider}余额',
      refreshSuccess: '余额刷新成功：{provider} · {amount}',
      refreshAllSuccess: '全部余额刷新成功。',
      refreshFailedFor: '刷新{provider}失败：{error}',
      refreshFailed: '刷新失败',
      interval: '自动刷新',
      minutes: '分钟',
      never: '尚未查询',
      justNow: '刚刚',
      minutesAgo: '{count} 分钟前',
      hoursAgo: '{count} 小时前',
      daysAgo: '{count} 天前',
      queryFailed: '查询失败',
      resultOk: '{ms} 毫秒内成功',
      resultFail: '{ms} 毫秒后失败',
      noBaseURL: '该提供方没有 baseURL，脚本里必须写绝对地址。',
      stateError: '余额服务没有响应。',
      retry: '重试',
      removeHint: '从显示区移除',
      moveUp: '上移',
      moveDown: '下移',
    }

    /** Every rule uses an alias token or a layout value; nothing is themed by hand. */
    const CSS = `
.bc-root { position: relative; display: flex; flex-direction: column; gap: 6px; flex: 1 1 auto; min-width: 0; overflow: visible; box-sizing: border-box; padding: 0 6px 2px; }
.bc-card { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding: 5px 7px 5px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.bc-card[data-tone='error'] { border-color: var(--dsw-alias-state-error-primary); }
/* The blueprint page uses stacked preview cards, separate from sidebar rows. */
.bc-card.bc-page-card { flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 1px; padding: 7px 9px; }
.bc-head { display: flex; align-items: center; gap: 4px; min-width: 0; }
.bc-head .bc-name { flex: 1 1 auto; }
.bc-page-card .bc-amount { justify-content: flex-start; font-size: 16px; }
.bc-page-card-actions { flex: none; display: flex; align-items: center; gap: 2px; }
.bc-icon-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.bc-icon-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.bc-icon-btn:disabled { opacity: 0.45; cursor: default; }
.bc-card-left { flex: 1 1 auto; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.bc-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-secondary); }
.bc-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.bc-meta[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.bc-card-right { flex: none; display: flex; align-items: center; gap: 6px; min-width: 0; }
.bc-amount { display: flex; align-items: baseline; justify-content: flex-end; gap: 2px; min-width: 0; font-size: 13px; line-height: 1.35; font-weight: 600; letter-spacing: 0.15px; font-variant-numeric: tabular-nums; }
.bc-amount[data-tone='error'] { font-size: 11px; font-weight: 500; color: var(--dsw-alias-state-error-primary); }
.bc-symbol { flex: none; font-size: 10px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.bc-number { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bc-refresh-btn { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 14px; line-height: 1; cursor: pointer; }
.bc-refresh-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.bc-refresh-btn:disabled { opacity: 0.5; cursor: default; }
.bc-refresh-btn[data-busy='true'] { color: var(--dsw-alias-brand-primary); }
.bc-refresh-btn:focus-visible, .bc-icon-btn:focus-visible, .bc-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.bc-toast { position: absolute; z-index: 2; inset-inline: 6px; bottom: calc(100% + 4px); display: flex; align-items: center; gap: 6px; box-sizing: border-box; max-width: 100%; padding: 5px 8px; border: 1px solid var(--dsw-alias-state-success-primary); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-state-success-primary); font-size: 11px; line-height: 1.4; overflow-wrap: anywhere; pointer-events: none; }
.bc-page-card-actions .bc-icon-btn { width: 24px; height: 24px; }
.bc-toast[data-tone='error'] { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.bc-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }

.bc-page { display: flex; flex-direction: column; gap: 14px; min-width: 0; max-width: 760px; color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.6; }
.bc-page-intro { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; }
.bc-summary { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.bc-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bc-note { font-size: 12px; color: var(--dsw-alias-label-secondary); }
.bc-note[data-tone='warn'] { color: var(--dsw-alias-state-warn-primary); }
.bc-note[data-tone='error'] { color: var(--dsw-alias-state-error-primary); }
.bc-note[data-tone='ok'] { color: var(--dsw-alias-state-success-primary); }
.bc-columns { display: flex; flex-wrap: wrap; gap: 14px; align-items: flex-start; }
.bc-column { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.bc-column-head { display: flex; align-items: baseline; gap: 8px; }
.bc-column-title { font-size: 13px; font-weight: 600; }
.bc-column-count { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.bc-column-hint { margin: 0; font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.bc-list { display: flex; flex-direction: column; gap: 6px; }
.bc-item { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); min-width: 0; }
.bc-item[data-draggable='true'] { cursor: grab; }
.bc-item[data-dragging='true'] { opacity: 0.55; }
.bc-grip { flex: none; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.6; user-select: none; }
.bc-item-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.bc-item-name { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 13px; font-weight: 600; }
.bc-item-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bc-item-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.bc-item-actions { flex: none; display: flex; align-items: center; gap: 6px; }
.bc-chip { display: inline-flex; align-items: center; gap: 4px; flex: none; padding: 0 6px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); font-size: 10.5px; line-height: 17px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.bc-chip[data-tone='ok'] { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-label-secondary); }
.bc-chip[data-tone='warn'] { border-color: var(--dsw-alias-state-warn-primary); color: var(--dsw-alias-label-secondary); }
.bc-chip[data-tone='error'] { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-label-secondary); }
.bc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; padding: 4px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.5; cursor: pointer; }
.bc-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.bc-btn:disabled { opacity: 0.5; cursor: default; }
.bc-btn[data-variant='primary'] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.bc-btn[data-variant='primary']:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); opacity: 0.9; }
.bc-btn[data-variant='quiet'] { border-color: transparent; color: var(--dsw-alias-label-secondary); }
.bc-btn[data-size='small'] { padding: 2px 8px; font-size: 11.5px; }
.bc-drop { display: flex; flex-direction: column; gap: 6px; min-height: 96px; padding: 8px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.bc-drop[data-over='true'] { border-color: var(--dsw-alias-brand-primary); border-style: solid; }
.bc-drop-empty { margin: auto; padding: 10px; text-align: center; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.bc-editor { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.bc-editor-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bc-editor-title { flex: 1 1 auto; min-width: 0; font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bc-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.bc-field-row { display: flex; gap: 10px; flex-wrap: wrap; }
.bc-field-row > .bc-field { flex: 1 1 200px; }
.bc-label { font-size: 12px; font-weight: 600; }
.bc-input, .bc-textarea { box-sizing: border-box; width: 100%; padding: 6px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 12.5px; line-height: 1.55; }
.bc-select { box-sizing: border-box; max-width: 200px; padding: 4px 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.5; }
.bc-textarea { resize: vertical; }
.bc-textarea[data-mono='true'] { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.6; tab-size: 2; }
.bc-hint { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.bc-source { margin: 0; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.bc-result { display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); font-size: 12px; }
.bc-result[data-tone='ok'] { border-color: var(--dsw-alias-state-success-primary); }
.bc-result[data-tone='error'] { border-color: var(--dsw-alias-state-error-primary); }
.bc-result-amount { font-size: 15px; font-weight: 600; }
.bc-pre { margin: 0; max-height: 120px; overflow: auto; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.bc-row-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
`

    /**
     * One Host call. Route failures carry a JSON `error`; a transport failure
     * surfaces as the thrown message.
     * @param {string} name - endpoint below the route base.
     * @param {object} [body] - JSON body; omitted sends GET.
     * @returns {Promise<object>} the decoded reply.
     */
    async function call(name, body) {
      const url = new URL(`${ROUTE_BASE}/${name}`, document.baseURI)
      const init = body === undefined
        ? { method: 'GET', headers: { accept: 'application/json' } }
        : { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(body) }
      const response = await fetch(url, init)
      const payload = await response.json().catch(() => null)
      if (!response.ok || payload === null) {
        throw new Error(payload?.error ?? `HTTP ${response.status}`)
      }
      return payload
    }

    /**
     * The blueprint mirror both surfaces read. One read is shared by every
     * subscriber and reported through `useSyncExternalStore`.
     */
    const store = {
      snapshot: { status: 'idle', data: null, error: null },
      listeners: new Set(),
      inflight: null,
      readAt: 0,
      /** @returns {{status: string, data: object | null, error: string | null}} the current snapshot. */
      get() {
        return store.snapshot
      },
      /**
       * @param {() => void} listener - called after every snapshot change.
       * @returns {() => void} the unsubscribe.
       */
      subscribe(listener) {
        store.listeners.add(listener)
        return () => { store.listeners.delete(listener) }
      },
      /** @param {object} next - the snapshot to publish. */
      publish(next) {
        store.snapshot = next
        for (const listener of [...store.listeners]) listener()
      },
      /** @param {object} state - a freshly accepted blueprint. */
      accept(state) {
        store.readAt = Date.now()
        store.publish({ status: 'ready', data: state, error: null })
      },
      /**
       * Read the blueprint, at most one request at a time.
       * @param {{maxAge?: number}} [options] - how long a previous read stays fresh.
       * @returns {Promise<object>} the resulting snapshot.
       */
      async load(options) {
        if (store.inflight !== null) return store.inflight
        const maxAge = options?.maxAge ?? STATE_MAX_AGE_MS
        if (store.snapshot.data !== null && Date.now() - store.readAt < maxAge) return store.snapshot
        if (store.snapshot.data === null) store.publish({ ...store.snapshot, status: 'loading' })
        store.inflight = call('state').then((state) => {
          store.accept(state)
          return store.snapshot
        }, (error) => {
          store.publish({ ...store.snapshot, status: 'error', error: error instanceof Error ? error.message : String(error) })
          return store.snapshot
        }).finally(() => { store.inflight = null })
        return store.inflight
      },
      /**
       * Re-run saved scripts and adopt the answered blueprint.
       * @param {string[]} [providerIds] - the providers to query; omitted queries every card.
       * @returns {Promise<object>} per-provider results.
       */
      async refresh(providerIds) {
        const payload = await call('refresh', providerIds === undefined ? {} : { providerIds })
        if (payload.state !== undefined) store.accept(payload.state)
        return payload.results ?? {}
      },
    }

    /** Currency codes with a sign of their own; every other code is printed after the amount. */
    const CURRENCY_SIGNS = { CNY: '¥', RMB: '¥', USD: '$', EUR: '€', GBP: '£', JPY: '¥', KRW: '₩' }

    /**
     * Split a result amount into a unit, grouped digits, and a trailing code.
     *
     * A provider wallet need not hold a currency at all — a credit balance can
     * be denominated in the vendor's own unit — so an unknown code is shown
     * beside the number instead of being dropped.
     * @param {object | null | undefined} result - one provider's last result.
     * @returns {{sign: string, text: string, code: string} | null} the displayable amount, or null without one.
     */
    function formatAmount(result) {
      if (result === null || result === undefined || result.ok !== true) return null
      const currency = typeof result.currency === 'string' ? result.currency.toUpperCase() : ''
      const numeric = typeof result.amount === 'number' ? result.amount : Number(String(result.display ?? '').replace(/[^0-9.+-]/gu, ''))
      const text = Number.isFinite(numeric)
        ? numeric.toLocaleString(NUMBER_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : String(result.display ?? '')
      const sign = CURRENCY_SIGNS[currency] ?? ''
      return { sign, text, code: sign === '' ? currency : '' }
    }

    /**
     * The amount's renderable parts: sign, digits, and an unfamiliar code.
     * @param {{sign: string, text: string, code: string}} amount - a formatted amount.
     * @returns {unknown[]} the children of one amount row.
     */
    function amountParts(amount) {
      return [
        amount.sign === '' ? null : h('span', { key: 'sign', className: 'bc-symbol' }, amount.sign),
        h('span', { key: 'text', className: 'bc-number' }, amount.text),
        amount.code === '' ? null : h('span', { key: 'code', className: 'bc-symbol' }, amount.code),
      ]
    }

    /**
     * Concise textual amount for success feedback.
     * @param {{sign: string, text: string, code: string} | null} amount - formatted amount.
     * @returns {string} a value with its vendor-specific unit retained.
     */
    function amountLabel(amount) {
      if (amount === null) return '—'
      return `${amount.sign}${amount.text}${amount.code === '' ? '' : ` ${amount.code}`}`
    }

    /**
     * Describe how long ago a run settled.
     * @param {number | null | undefined} at - epoch milliseconds.
     * @param {(key: string, params?: object) => string} t - dictionary reader.
     * @returns {string} the relative time.
     */
    function relativeTime(at, t) {
      if (typeof at !== 'number' || !Number.isFinite(at) || at <= 0) return t('never')
      const seconds = Math.max(0, Math.round((Date.now() - at) / 1000))
      if (seconds < 60) return t('justNow')
      const minutes = Math.round(seconds / 60)
      if (minutes < 60) return t('minutesAgo', { count: minutes })
      const hours = Math.round(minutes / 60)
      if (hours < 24) return t('hoursAgo', { count: hours })
      return t('daysAgo', { count: Math.round(hours / 24) })
    }

    /**
     * The status a provider's blueprint entry reports.
     * @param {object} provider - one provider entry.
     * @returns {{key: string, tone: string}} the label key and chip tone.
     */
    function statusOf(provider) {
      if (provider.script === null || provider.script.source === undefined || provider.script.source.trim() === '') {
        return { key: 'missing', tone: 'idle' }
      }
      if (provider.verified === true) {
        if (provider.result !== null && provider.result !== undefined && provider.result.ok === false) return { key: 'failed', tone: 'error' }
        return { key: 'verified', tone: 'ok' }
      }
      return provider.verifiedAt === null ? { key: 'unverified', tone: 'warn' } : { key: 'stale', tone: 'warn' }
    }

    /**
     * One balance row in the sidebar. The refresh action stays at the far right
     * regardless of the number of selected providers.
     * @param {{provider: object | undefined, id: string, busy: boolean, onRefresh: Function, t: Function}} props
     *   - provider data, the per-card busy state, and its refresh action.
     * @returns {unknown} the balance row.
     */
    function CardTile(props) {
      const { provider, id, busy, onRefresh, t } = props
      const name = provider === undefined ? id : provider.displayName
      const result = provider?.result ?? null
      const amount = formatAmount(result)
      const failed = result !== null && result !== undefined && result.ok === false
      const meta = failed
        ? (result.error ?? t('queryFailed'))
        : amount === null
          ? t('never')
          : relativeTime(result.at, t)
      const error = failed
      return h('div', { className: 'bc-card', 'data-tone': error ? 'error' : 'idle' },
        h('div', { className: 'bc-card-left' },
          h('span', { className: 'bc-name', title: name }, name),
          h('span', { className: 'bc-meta', 'data-tone': error ? 'error' : 'idle', title: failed ? result.error : meta }, meta)),
        h('div', { className: 'bc-card-right' },
          failed
            ? h('div', { className: 'bc-amount', 'data-tone': 'error', title: result.error }, h('span', { className: 'bc-number' }, t('queryFailed')))
            : h('div', { className: 'bc-amount', title: amount === null ? undefined : `${amount.sign}${amount.text}${amount.code === '' ? '' : ` ${amount.code}`}` },
              amount === null ? h('span', { className: 'bc-number' }, '—') : amountParts(amount)),
          h('button', {
            type: 'button',
            className: 'bc-refresh-btn',
            'data-busy': busy ? 'true' : 'false',
            title: busy ? t('refreshingOne', { provider: name }) : t('refreshOne', { provider: name }),
            'aria-label': busy ? t('refreshingOne', { provider: name }) : t('refreshOne', { provider: name }),
            'aria-busy': busy,
            disabled: busy,
            onClick: (event) => { event.preventDefault(); event.stopPropagation(); onRefresh() },
          }, busy ? '…' : '↻')))
    }

    /**
     * The sidebar card: one row and one refresh button per selected provider.
     * A manual refresh queries only the clicked provider and announces the actual
     * per-provider result; scheduled refreshes do not generate toast noise.
     * @param {{wide: boolean, t: Function}} props - column state and dictionary reader.
     * @returns {unknown} the card column, or nothing while collapsed or empty.
     */
    function SidebarCards(props) {
      const { wide, t } = props
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      const data = snapshot.data
      const cards = data?.cards ?? []
      const minutes = data?.refreshMinutes ?? 10
      const [refreshing, setRefreshing] = React.useState({})
      const [toast, setToast] = React.useState(null)
      const toastTimer = React.useRef(null)
      const announcementSequence = React.useRef(0)

      const announce = React.useCallback((tone, message) => {
        if (toastTimer.current !== null) clearTimeout(toastTimer.current)
        announcementSequence.current += 1
        setToast({ tone, message, sequence: announcementSequence.current })
        toastTimer.current = setTimeout(() => {
          toastTimer.current = null
          setToast(null)
        }, 2600)
      }, [])

      React.useEffect(() => () => {
        if (toastTimer.current !== null) clearTimeout(toastTimer.current)
      }, [])

      const refresh = React.useCallback(async (providerIds, notify = false) => {
        const current = store.get().data
        const ids = providerIds ?? current?.cards ?? []
        if (ids.length === 0) return
        setRefreshing((active) => {
          const next = { ...active }
          for (const id of ids) next[id] = true
          return next
        })
        try {
          const results = await store.refresh(ids)
          if (notify) {
            const failedId = ids.find((id) => results[id]?.ok !== true)
            if (failedId !== undefined) {
              const provider = current?.providers.find((candidate) => candidate.id === failedId)
              const error = results[failedId]?.error ?? t('queryFailed')
              announce('error', t('refreshFailedFor', { provider: provider?.displayName ?? failedId, error }))
            } else {
              const id = ids[0]
              const provider = current?.providers.find((candidate) => candidate.id === id)
              const amount = formatAmount(results[id])
              announce('ok', t('refreshSuccess', { provider: provider?.displayName ?? id, amount: amountLabel(amount) }))
            }
          }
        } catch (failure) {
          if (notify) {
            const id = ids[0]
            const provider = current?.providers.find((candidate) => candidate.id === id)
            const error = failure instanceof Error ? failure.message : String(failure)
            announce('error', t('refreshFailedFor', { provider: provider?.displayName ?? id, error }))
          }
        } finally {
          setRefreshing((active) => {
            const next = { ...active }
            for (const id of ids) delete next[id]
            return next
          })
        }
      }, [announce, t])

      React.useEffect(() => {
        let cancelled = false
        void store.load().then((state) => {
          if (cancelled || state.data === null) return
          const missing = state.data.cards.some((id) => {
            const provider = state.data.providers.find((candidate) => candidate.id === id)
            return provider?.result === null || provider?.result === undefined
          })
          if (missing) void refresh()
        })
        return () => { cancelled = true }
      }, [refresh])

      React.useEffect(() => {
        if (cards.length === 0) return undefined
        const timer = setInterval(() => { void refresh() }, Math.max(1, minutes) * 60_000)
        return () => { clearInterval(timer) }
      }, [cards.length, minutes, refresh])

      if (!wide) return null
      if (cards.length === 0) return null
      return h('div', { className: 'bc-root' },
        h('div', {
          className: 'bc-sr-only',
          role: 'status',
          'aria-live': 'polite',
          'aria-atomic': 'true',
        }, toast === null ? '' : `${toast.message}${toast.sequence % 2 === 0 ? '\u200b' : '\u200c'}`),
        toast === null ? null : h('div', {
          className: 'bc-toast',
          'data-tone': toast.tone,
          'aria-hidden': 'true',
        }, toast.message),
        cards.map((id) => h(CardTile, {
          key: id,
          id,
          provider: data.providers.find(candidate => candidate.id === id),
          busy: refreshing[id] === true,
          t,
          onRefresh: () => { void refresh([id], true) },
        })))
    }

    /**
     * Parse the variables textarea into a string map.
     * @param {string} text - `KEY=value` lines.
     * @returns {Record<string, string>} the accepted variables.
     */
    function textToVars(text) {
      const vars = {}
      for (const line of String(text ?? '').split('\n')) {
        const trimmed = line.trim()
        if (trimmed === '' || trimmed.startsWith('#')) continue
        const index = trimmed.indexOf('=')
        if (index <= 0) continue
        vars[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim()
      }
      return vars
    }

    /**
     * Render a variables map back into the editor's line form.
     * @param {Record<string, string> | undefined} vars - stored variables.
     * @returns {string} `KEY=value` lines.
     */
    function varsToText(vars) {
      return Object.entries(vars ?? {}).map(([key, value]) => `${key}=${value}`).join('\n')
    }

    /**
     * The script editor for one provider: source, variables, currency, and the
     * run that decides whether it may enter the display area.
     * @param {object} props - provider entry, template, close handler, dictionary reader.
     * @returns {unknown} the editor.
     */
    function ScriptEditor(props) {
      const { provider, providers, template, pinned, onPick, onVerified, onClose, t } = props
      const [source, setSource] = React.useState(provider.script?.source ?? template)
      const [varsText, setVarsText] = React.useState(varsToText(provider.script?.vars))
      const [currency, setCurrency] = React.useState(provider.script?.currency ?? 'CNY')
      const [run, setRun] = React.useState(null)
      const [busy, setBusy] = React.useState(null)
      const [notice, setNotice] = React.useState(null)
      const box = React.useRef(null)

      // The editor is appended below both columns, so a provider row far down the
      // list would otherwise open it out of sight.
      React.useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [])

      const runScript = React.useCallback(async (persist) => {
        setBusy(persist ? 'verify' : 'run')
        setNotice(null)
        setRun({ status: 'running' })
        try {
          const payload = await call('verify', {
            providerId: provider.id, source, vars: textToVars(varsText), currency, persist,
          })
          setRun({ status: 'done', result: payload.result })
          if (payload.state !== undefined) store.accept(payload.state)
          if (payload.result?.ok === true && persist) {
            setNotice({ tone: 'ok', key: 'saved' })
            if (pinned) onVerified(provider.id)
          }
        } catch (error) {
          setRun({ status: 'done', result: { ok: false, error: error instanceof Error ? error.message : String(error), ms: 0 } })
        } finally {
          setBusy(null)
        }
      }, [currency, onVerified, pinned, provider.id, source, varsText])

      const saveDraft = React.useCallback(async () => {
        setBusy('save')
        setNotice(null)
        try {
          const payload = await call('script', {
            providerId: provider.id, source, vars: textToVars(varsText), currency,
          })
          if (payload.state !== undefined) store.accept(payload.state)
          setNotice({ tone: 'ok', key: pinned ? 'savedNeedsVerify' : 'saved' })
        } catch (error) {
          setNotice({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy(null)
        }
      }, [currency, pinned, provider.id, source, varsText])

      /** Any draft edit invalidates the run that described the previous draft. */
      const edit = (apply) => {
        apply()
        setRun(null)
        setNotice(null)
      }

      const result = run !== null && run.status === 'done' ? run.result : null
      const amount = formatAmount(result)

      return h('div', { className: 'bc-editor', ref: box },
        h('div', { className: 'bc-editor-head' },
          h('span', { className: 'bc-editor-title', title: provider.displayName }, `${t('editTitle')} · ${provider.displayName}`),
          h('label', { className: 'bc-note', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            t('pickProvider'),
            h('select', {
              className: 'bc-select',
              value: provider.id,
              disabled: busy !== null,
              onChange: (event) => { onPick(event.target.value) },
            }, providers.map(candidate => h('option', { key: candidate.id, value: candidate.id }, candidate.displayName)))),
          h('button', { type: 'button', className: 'bc-btn', 'data-size': 'small', disabled: busy !== null, onClick: () => { edit(() => { setSource(template) }) } }, t('resetTemplate')),
          h('button', { type: 'button', className: 'bc-btn', 'data-variant': 'quiet', 'data-size': 'small', disabled: busy !== null, onClick: onClose }, t('back'))),
        provider.baseURL === null || provider.baseURL === undefined
          ? h('p', { className: 'bc-note', 'data-tone': 'warn' }, t('noBaseURL'))
          : h('p', { className: 'bc-source' }, `${provider.id} · ${provider.baseURL}`),
        h('div', { className: 'bc-field' },
          h('label', { className: 'bc-label', htmlFor: 'bc-script' }, t('script')),
          h('textarea', {
            id: 'bc-script',
            className: 'bc-textarea', 'data-mono': 'true', rows: 12, spellCheck: false, value: source,
            style: { minHeight: '180px' },
            onChange: (event) => { const next = event.target.value; edit(() => { setSource(next) }) },
            onKeyDown: (event) => {
              if (event.key !== 'Tab') return
              event.preventDefault()
              const element = event.target
              const start = element.selectionStart
              const end = element.selectionEnd
              const next = `${source.slice(0, start)}  ${source.slice(end)}`
              edit(() => { setSource(next) })
              requestAnimationFrame(() => { element.selectionStart = start + 2; element.selectionEnd = start + 2 })
            },
          }),
          h('p', { className: 'bc-hint' }, t('scriptHint'))),
        h('div', { className: 'bc-field-row' },
          h('div', { className: 'bc-field' },
            h('label', { className: 'bc-label', htmlFor: 'bc-vars' }, t('variables')),
            h('textarea', {
              id: 'bc-vars',
              className: 'bc-textarea', 'data-mono': 'true', rows: 3, spellCheck: false, value: varsText,
              style: { minHeight: '64px' },
              onChange: (event) => { const next = event.target.value; edit(() => { setVarsText(next) }) },
            }),
            h('p', { className: 'bc-hint' }, t('variablesHint'))),
          h('div', { className: 'bc-field', style: { flexBasis: '140px' } },
            h('label', { className: 'bc-label', htmlFor: 'bc-currency' }, t('currency')),
            h('input', {
              id: 'bc-currency',
              className: 'bc-input', type: 'text', value: currency, spellCheck: false, autoComplete: 'off',
              onChange: (event) => { const next = event.target.value; edit(() => { setCurrency(next) }) },
            }),
            h('p', { className: 'bc-hint' }, t('currencyHint')))),
        h('div', { className: 'bc-row-actions' },
          h('button', {
            type: 'button', className: 'bc-btn', 'data-variant': 'primary', disabled: busy !== null,
            onClick: () => { void runScript(true) },
          }, busy === 'verify' ? t('verifying') : t('verify')),
          h('button', {
            type: 'button', className: 'bc-btn', disabled: busy !== null,
            onClick: () => { void runScript(false) },
          }, busy === 'run' ? t('verifying') : t('verifyOnly')),
          h('button', {
            type: 'button', className: 'bc-btn', disabled: busy !== null,
            onClick: () => { void saveDraft() },
          }, busy === 'save' ? t('saving') : t('save')),
          notice !== null
            ? h('span', { className: 'bc-note', 'data-tone': notice.tone, role: 'status', 'aria-live': 'polite' },
              notice.key === undefined ? notice.text : t(notice.key, notice.params))
            : null),
        run === null ? null : h('div', {
          className: 'bc-result', role: 'status', 'aria-live': 'polite',
          'data-tone': run.status === 'running' ? 'idle' : result?.ok === true ? 'ok' : 'error',
        },
        run.status === 'running'
          ? h('span', { className: 'bc-note' }, t('verifying'))
          : result?.ok === true
            ? [
              h('span', { key: 'amount', className: 'bc-result-amount' }, amount === null ? '' : `${amount.sign}${amount.text}${amount.code === '' ? '' : ` ${amount.code}`}`),
              h('span', { key: 'meta', className: 'bc-note', 'data-tone': 'ok' }, t('resultOk', { ms: result.ms })),
              typeof result.label === 'string' && result.label !== '' ? h('span', { key: 'label', className: 'bc-note' }, result.label) : null,
              typeof result.detail === 'string' && result.detail !== '' ? h('pre', { key: 'detail', className: 'bc-pre' }, result.detail) : null,
            ]
            : [
              h('span', { key: 'error', className: 'bc-note', 'data-tone': 'error' }, result?.error ?? t('queryFailed')),
              h('span', { key: 'ms', className: 'bc-note' }, t('resultFail', { ms: result?.ms ?? 0 })),
            ]))
    }

    /**
     * The blueprint page: providers, the display area, and the selected script
     * editor, all over one accepted state.
     * @param {{t: Function}} props - dictionary reader.
     * @returns {unknown} the page.
     */
    function BlueprintPage(props) {
      const { t } = props
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      const [editing, setEditing] = React.useState(null)
      const [dragging, setDragging] = React.useState(null)
      const [over, setOver] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [intervalDraft, setIntervalDraft] = React.useState(null)

      React.useEffect(() => { void store.load({ maxAge: 0 }) }, [])

      const data = snapshot.data
      const providers = data?.providers ?? []
      const cards = data?.cards ?? []
      const minutes = data?.refreshMinutes ?? 10

      const layout = React.useCallback(async (next, extra) => {
        setBusy(true)
        try {
          const payload = await call('layout', { ...extra, ...next === undefined ? {} : { cards: next } })
          if (payload.state !== undefined) store.accept(payload.state)
          return true
        } catch (error) {
          setNotice({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
          return false
        } finally {
          setBusy(false)
        }
      }, [])

      const add = React.useCallback(async (id) => {
        const provider = providers.find(candidate => candidate.id === id)
        if (provider === undefined || provider.verified !== true) {
          setNotice({ tone: 'warn', key: 'needVerify' })
          return
        }
        if (cards.includes(id)) return
        const accepted = await layout([...cards, id])
        setNotice(null)
        if (accepted && (provider.result === null || provider.result === undefined)) void store.refresh([id])
      }, [cards, layout, providers])

      /**
       * A successful verification returns a provider that an edit had ejected
       * back into the display area, so re-verifying does not silently leave the
       * card out of the column it was in.
       * @param {string} id - the provider that just verified.
       */
      const restore = React.useCallback(async (id) => {
        const latest = store.get().data
        if (latest === null || latest.cards.includes(id)) return
        await layout([...latest.cards, id])
      }, [layout])

      const remove = React.useCallback(async (id) => {
        await layout(cards.filter(candidate => candidate !== id))
      }, [cards, layout])

      const move = React.useCallback(async (id, delta) => {
        const index = cards.indexOf(id)
        const target = index + delta
        if (index < 0 || target < 0 || target >= cards.length) return
        const next = [...cards]
        next.splice(index, 1)
        next.splice(target, 0, id)
        await layout(next)
      }, [cards, layout])

      const refreshOne = React.useCallback(async (id) => {
        setBusy(true)
        setNotice(null)
        const provider = providers.find((candidate) => candidate.id === id)
        try {
          const results = await store.refresh([id])
          const result = results[id]
          if (result?.ok === true) {
            setNotice({
              tone: 'ok',
              key: 'refreshSuccess',
              params: { provider: provider?.displayName ?? id, amount: amountLabel(formatAmount(result)) },
            })
          } else {
            setNotice({
              tone: 'error',
              key: 'refreshFailedFor',
              params: { provider: provider?.displayName ?? id, error: result?.error ?? t('queryFailed') },
            })
          }
        } catch (error) {
          setNotice({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy(false)
        }
      }, [providers, t])

      const refreshAll = React.useCallback(async () => {
        setBusy(true)
        setNotice(null)
        try {
          const results = await store.refresh()
          const failed = Object.entries(results).find(([, result]) => result?.ok !== true)
          if (failed !== undefined) {
            setNotice({ tone: 'error', text: failed[1]?.error ?? t('queryFailed') })
          } else if (Object.keys(results).length > 0) {
            setNotice({ tone: 'ok', text: t('refreshAllSuccess') })
          }
        } catch (error) {
          setNotice({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
        } finally {
          setBusy(false)
        }
      }, [t])

      if (snapshot.status === 'loading' && data === null) {
        return h('div', { className: 'bc-page' }, h('p', { className: 'bc-note' }, '…'))
      }
      if (snapshot.status === 'error' && data === null) {
        return h('div', { className: 'bc-page' },
          h('p', { className: 'bc-note', 'data-tone': 'error' }, `${t('stateError')} ${snapshot.error ?? ''}`),
          h('button', {
            type: 'button', className: 'bc-btn', onClick: () => { void store.load({ maxAge: 0 }) },
          }, t('retry')))
      }

      const editingProvider = editing === null ? undefined : providers.find(candidate => candidate.id === editing)

      return h('div', { className: 'bc-page' },
        h('p', { className: 'bc-page-intro' }, t('pageIntro')),
        h('div', { className: 'bc-toolbar' },
          h('button', {
            type: 'button', className: 'bc-btn', disabled: busy,
            onClick: () => { void store.load({ maxAge: 0 }) },
          }, t('refresh')),
          h('button', {
            type: 'button', className: 'bc-btn', 'data-variant': 'primary', disabled: busy || cards.length === 0,
            onClick: () => { void refreshAll() },
          }, busy ? t('refreshing') : t('refreshAll')),
          h('label', { className: 'bc-note', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            t('interval'),
            h('input', {
              className: 'bc-input', type: 'number', min: 1, max: 1440, step: 1,
              style: { width: '72px' },
              value: intervalDraft ?? String(minutes),
              onChange: (event) => { setIntervalDraft(event.target.value) },
              onBlur: () => {
                if (intervalDraft === null) return
                const next = Number(intervalDraft)
                setIntervalDraft(null)
                if (!Number.isFinite(next) || next <= 0) return
                void layout(undefined, { refreshMinutes: next })
              },
              onKeyDown: (event) => { if (event.key === 'Enter') event.target.blur() },
            }),
            t('minutes')),
          h('span', {
            className: 'bc-note',
            'data-tone': data?.durable === true ? 'idle' : 'warn',
          }, data?.durable === true ? t('durable') : t('notDurable'))),
        notice === null ? null : h('p', {
          className: 'bc-note', 'data-tone': notice.tone ?? 'warn', role: 'status', 'aria-live': 'polite',
        }, notice.key === undefined ? notice.text : t(notice.key, notice.params)),
        h('div', { className: 'bc-columns' },
          h('div', { className: 'bc-column' },
            h('div', { className: 'bc-column-head' },
              h('span', { className: 'bc-column-title' }, t('providers')),
              h('span', { className: 'bc-column-count' }, String(providers.length))),
            h('p', { className: 'bc-column-hint' }, t('providersHint')),
            providers.length === 0
              ? h('p', { className: 'bc-note' }, t('noProviders'))
              : h('div', { className: 'bc-list' }, providers.map((provider) => {
                const status = statusOf(provider)
                const inCards = cards.includes(provider.id)
                const amount = formatAmount(provider.result)
                const canDrag = provider.verified === true && !inCards
                return h('div', {
                  key: provider.id,
                  className: 'bc-item',
                  'data-draggable': canDrag ? 'true' : 'false',
                  'data-dragging': dragging === provider.id ? 'true' : 'false',
                  draggable: canDrag,
                  title: canDrag ? t('dragHint') : undefined,
                  onDragStart: (event) => {
                    if (!canDrag) { event.preventDefault(); return }
                    setDragging(provider.id)
                    event.dataTransfer.setData('text/plain', provider.id)
                    event.dataTransfer.effectAllowed = 'copy'
                  },
                  onDragEnd: () => { setDragging(null); setOver(false) },
                },
                h('span', { className: 'bc-grip', 'aria-hidden': 'true' }, canDrag ? '⠿' : '·'),
                h('div', { className: 'bc-item-body' },
                  h('div', { className: 'bc-item-name' },
                    h('span', { className: 'bc-item-name-text' }, provider.displayName),
                    h('span', { className: 'bc-chip', 'data-tone': status.tone }, t(status.key)),
                    provider.credential.configured
                      ? h('span', { className: 'bc-chip', title: t(CREDENTIAL_KEYS[provider.credential.source] ?? 'credentialReady') }, t('credentialReady'))
                      : h('span', { className: 'bc-chip', 'data-tone': 'warn', title: t('credentialMissing') }, t('credentialMissing'))),
                  h('div', {
                    className: 'bc-item-sub',
                    title: [provider.id, provider.baseURL].filter(part => part !== null).join(' · '),
                  },
                  [provider.id,
                    provider.baseURL === null ? null : provider.baseURL,
                    amount === null ? null : `${amount.sign}${amount.text}${amount.code === '' ? '' : ` ${amount.code}`}`,
                    provider.result === null ? null : relativeTime(provider.result.at, t)]
                    .filter(part => part !== null && part !== '').join(' · '))),
                h('div', { className: 'bc-item-actions' },
                  inCards
                    ? h('span', { className: 'bc-chip', 'data-tone': 'ok' }, t('inDisplay'))
                    : h('button', {
                      type: 'button', className: 'bc-btn', 'data-size': 'small',
                      disabled: busy,
                      title: provider.verified === true ? undefined : t('needVerify'),
                      onClick: () => { void add(provider.id) },
                    }, t('add')),
                  h('button', {
                    type: 'button', className: 'bc-btn', 'data-size': 'small',
                    onClick: () => { setEditing(provider.id); setNotice(null) },
                  }, t('edit'))))
              }))),
          h('div', { className: 'bc-column' },
            h('div', { className: 'bc-column-head' },
              h('span', { className: 'bc-column-title' }, t('display')),
              h('span', { className: 'bc-column-count' }, String(cards.length))),
            h('p', { className: 'bc-column-hint' }, t('displayHint')),
            h('div', {
              className: 'bc-drop',
              'data-over': over ? 'true' : 'false',
              onDragOver: (event) => {
                if (dragging === null) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'copy'
                setOver(true)
              },
              onDragLeave: () => { setOver(false) },
              onDrop: (event) => {
                event.preventDefault()
                const id = dragging ?? event.dataTransfer.getData('text/plain')
                setDragging(null)
                setOver(false)
                if (id !== null && id !== '') void add(id)
              },
            },
            cards.length === 0
              ? h('div', { className: 'bc-drop-empty' }, t('dropHere'))
              : cards.map((id, index) => {
                const provider = providers.find(candidate => candidate.id === id)
                if (provider === undefined) return null
                const result = provider.result
                const amount = formatAmount(result)
                const failed = result !== null && result !== undefined && result.ok === false
                return h('div', { key: id, className: 'bc-card bc-page-card', 'data-tone': failed ? 'error' : 'idle' },
                  h('div', { className: 'bc-head' },
                    h('span', { className: 'bc-name', title: provider.displayName }, provider.displayName),
                    h('div', { className: 'bc-page-card-actions' },
                      h('button', {
                        type: 'button', className: 'bc-refresh-btn',
                        title: busy ? t('refreshingOne', { provider: provider.displayName }) : t('refreshOne', { provider: provider.displayName }),
                        'aria-label': busy ? t('refreshingOne', { provider: provider.displayName }) : t('refreshOne', { provider: provider.displayName }),
                        'aria-busy': busy,
                        disabled: busy,
                        onClick: (event) => { event.preventDefault(); event.stopPropagation(); void refreshOne(id) },
                      }, busy ? '…' : '↻'),
                      h('button', {
                        type: 'button', className: 'bc-icon-btn', title: t('moveUp'), 'aria-label': t('moveUp'),
                        disabled: busy || index === 0, onClick: () => { void move(id, -1) },
                      }, '↑'),
                      h('button', {
                        type: 'button', className: 'bc-icon-btn', title: t('moveDown'), 'aria-label': t('moveDown'),
                        disabled: busy || index === cards.length - 1, onClick: () => { void move(id, 1) },
                      }, '↓'),
                      h('button', {
                        type: 'button', className: 'bc-icon-btn', title: t('removeHint'), 'aria-label': t('removeHint'),
                        disabled: busy, onClick: () => { void remove(id) },
                      }, '×'))),
                  failed
                    ? h('div', { className: 'bc-amount', 'data-tone': 'error' }, h('span', { className: 'bc-number' }, t('queryFailed')))
                    : h('div', { className: 'bc-amount' }, amount === null ? h('span', { className: 'bc-number' }, '—') : amountParts(amount)),
                  h('div', { className: 'bc-meta', 'data-tone': failed ? 'error' : 'idle' },
                    failed ? result.error ?? t('queryFailed') : relativeTime(result?.at, t)))
              })))),
        editingProvider === undefined
          ? null
          : h(ScriptEditor, {
            key: editingProvider.id,
            provider: editingProvider,
            providers,
            template: data?.defaults?.template ?? '',
            pinned: cards.includes(editingProvider.id),
            t,
            onPick: (id) => { setEditing(id) },
            onVerified: (id) => { void restore(id) },
            onClose: () => { setEditing(null) },
          }))
    }

    /**
     * The one-liner the Plugins page shows on this plugin's row before its
     * configuration page is opened.
     * @param {{t: Function}} props - dictionary reader.
     * @returns {unknown} the row summary.
     */
    function RowSummary(props) {
      const { t } = props
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      React.useEffect(() => { void store.load() }, [])
      const data = snapshot.data
      if (data === null) return h('span', { className: 'bc-summary' }, '…')
      if (data.cards.length === 0) return h('span', { className: 'bc-summary' }, t('summaryEmpty'))
      return h('span', { className: 'bc-summary' }, t('summaryLine', { count: data.cards.length, minutes: data.refreshMinutes }))
    }

    /**
     * The configuration entry the Plugins page asks this plugin for: a one-line
     * summary on the row, and the full blueprint on the entry's own page. The
     * page is headed by the host with this bundle's display title and
     * description, so the blueprint starts at its own controls.
     * @param {{view: 'summary' | 'page', t: Function}} props - requested view and dictionary reader.
     * @returns {unknown} the summary or the configuration page.
     */
    function PluginConfigEntry(props) {
      const { t } = props
      if (props.view === 'summary') return h(RowSummary, { t })
      return h(BlueprintPage, { t })
    }

    /**
     * Mount both surfaces. Registrations are effects so a reload or a slot
     * collapse removes exactly what this bundle contributed.
     * @param {object} ctx - the Client plugin context.
     */
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'balance-card: dictionaries')
      ctx.effect(() => {
        const element = document.createElement('style')
        element.setAttribute('data-plugin', '@local/dsh-balance-card')
        element.textContent = CSS
        document.head.appendChild(element)
        return () => { element.remove() }
      }, 'balance-card: styles')
      ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'balance-card',
        order: 10,
        locale: NS,
      }, SidebarCards)), 'balance-card: sidebar')
      // The configuration lives on this plugin's own row in the Plugins page,
      // not in the Settings navigation: the row gains a configure control that
      // opens the blueprint page under the bundle's display title.
      ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config',
        key: `${PACKAGE_NAME}#${ENTRY_ID}`,
        locale: NS,
      }, PluginConfigEntry)), 'balance-card: plugin row configuration')
    }

    return { NS, apply, inject: ['slots', 'locale'] }
  },
})
