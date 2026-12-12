<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import ConnectionBar from './components/ConnectionBar.vue'
import SearchBar from './components/SearchBar.vue'
import ActionBar from './components/ActionBar.vue'
import FilterPanel from './components/FilterPanel.vue'
import LogList from './components/LogList.vue'
import LogDetail from './components/LogDetail.vue'
import SendBar from './components/SendBar.vue'
import SyncMenu from './components/SyncMenu.vue'
import { createLogStore } from './log/store'
import {
  copyToClipboard,
  deserialize,
  downloadLog,
  serialize,
  type ExportFormat,
} from './log/export'
import type { ConnectionEvents } from './serial/ConnectionEvents'
import { SerialConnection, isSerialSupported } from './serial/SerialConnection'
import { WebSocketConnection } from './serial/WebSocketConnection'
import {
  RustpadSync,
  RustpadUrlError,
  countChars,
  fitToLimit,
  parseRustpadUrl,
  type SyncMode,
  type SyncState,
} from './sync/rustpad'
import {
  DEFAULT_PORT_CONFIG,
  DEFAULT_RECONNECT,
  DEFAULT_WEBSOCKET_URL,
  LINE_ENDING_BYTES,
  type ConnectionState,
  type ConnectionTransport,
  type InputSignals,
  type LineEnding,
  type LogEntry,
  type OutputSignals,
  type PortConfig,
} from './types'

const STORAGE_KEY = 'uart3dbg.prefs.v1'
const SERIAL_UNSUPPORTED_MESSAGE =
  'This browser has no Web Serial API. Select WebSocket, or use desktop Chrome or Edge.'

interface Prefs {
  config: PortConfig
  transport: ConnectionTransport
  webSocketUrl: string
  signals: OutputSignals
  showTime: boolean
  showLevel: boolean
  echoSent: boolean
  syncUrl: string
  syncFormat: ExportFormat
  syncScope: 'visible' | 'all'
  autoReconnect: boolean
  reconnectInterval: number
  theme: 'dark' | 'light'
  showFilters: boolean
}

function loadPrefs(): Partial<Prefs> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Prefs>
  } catch {
    return {}
  }
}

const saved = loadPrefs()

const store = createLogStore()
const serialSupported = isSerialSupported()
const transport = ref<ConnectionTransport>(saved.transport ?? 'serial')
const webSocketUrl = ref(saved.webSocketUrl ?? DEFAULT_WEBSOCKET_URL)
const supported = computed(() => transport.value === 'websocket' || serialSupported)

const theme = ref<'dark' | 'light'>(saved.theme === 'light' ? 'light' : 'dark')
const showFilters = ref(saved.showFilters ?? true)

watch(
  theme,
  (next) => {
    const root = document.documentElement
    root.classList.add('theme-switching')
    root.dataset.theme = next
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', next === 'dark' ? '#161618' : '#f2f0eb')
    requestAnimationFrame(() => root.classList.remove('theme-switching'))
  },
  { immediate: true },
)

const config = reactive<PortConfig>({ ...DEFAULT_PORT_CONFIG, ...saved.config })
// DTR + RTS asserted by default: that is what gtkterm's "port open" does, and
// plenty of boards stay mute without it.
const outputSignals = reactive<OutputSignals>({
  dataTerminalReady: true,
  requestToSend: true,
  ...saved.signals,
  break: false,
})
const inputSignals = reactive<InputSignals>({
  clearToSend: false,
  dataSetReady: false,
  dataCarrierDetect: false,
  ringIndicator: false,
})

const showTime = ref(saved.showTime ?? true)
const showLevel = ref(saved.showLevel ?? true)
const echoSent = ref(saved.echoSent ?? true)

const state = ref<ConnectionState>('disconnected')
const stateDetail = ref('')
const autoReconnect = ref(saved.autoReconnect ?? false)
const reconnectInterval = ref(saved.reconnectInterval ?? DEFAULT_RECONNECT.intervalMs)
const ports = ref<SerialPort[]>([])
const selectedIndex = ref(-1)
const rxBytes = ref(0)
const txBytes = ref(0)
const connectedSince = ref<number | null>(null)
const uptime = ref('')
const banner = ref<string | null>(null)

const selectedEntry = ref<LogEntry | null>(null)

const connectionEvents: ConnectionEvents = {
  onLines: (lines) => store.append(lines, 'rx'),
  onSystem: (message) => store.appendSystem(message),
  onState: (next, detail) => {
    state.value = next
    stateDetail.value = detail ?? ''
    if (next === 'connected') connectedSince.value = Date.now()
    if (next === 'disconnected' || next === 'error') connectedSince.value = null
    banner.value = next === 'error' && detail ? detail : null
  },
  onInputSignals: (signals) => Object.assign(inputSignals, signals),
  onBytes: (rx, tx) => {
    rxBytes.value = rx
    txBytes.value = tx
  },
}

const serialConnection = new SerialConnection(connectionEvents)
const webSocketConnection = new WebSocketConnection(connectionEvents)
const activeConnection = computed(() =>
  transport.value === 'serial' ? serialConnection : webSocketConnection,
)

const connected = computed(() => state.value === 'connected')

watch(transport, (next) => {
  if (next === 'serial' && !serialSupported) {
    banner.value = SERIAL_UNSUPPORTED_MESSAGE
  } else if (banner.value === SERIAL_UNSUPPORTED_MESSAGE) {
    banner.value = null
  }
})

// Push the retry policy down as soon as it changes, so toggling it mid-session
// applies to the next drop rather than the next manual connect.
watch(
  [autoReconnect, reconnectInterval],
  ([enabled, intervalMs]) => {
    const options = { ...DEFAULT_RECONNECT, enabled, intervalMs }
    serialConnection.setReconnect(options)
    webSocketConnection.setReconnect(options)
  },
  { immediate: true },
)

const activeMatchId = computed<number | null>(() => {
  const ids = store.matchIds.value
  if (!ids.length) return null
  return ids[Math.min(store.activeMatchIndex.value, ids.length - 1)] ?? null
})

// ── connection actions ───────────────────────────────────

async function refreshPorts(): Promise<void> {
  ports.value = await serialConnection.listGrantedPorts()
  if (selectedIndex.value >= ports.value.length) {
    selectedIndex.value = ports.value.length - 1
  }
  if (selectedIndex.value < 0 && ports.value.length) selectedIndex.value = 0
}

async function pickPort(): Promise<void> {
  try {
    const port = await serialConnection.requestPort()
    if (!port) return
    await refreshPorts()
    const index = ports.value.indexOf(port)
    selectedIndex.value = index >= 0 ? index : ports.value.length - 1
    // Picking a port is an explicit act, so go straight on to connecting.
    await connect()
  } catch (err) {
    banner.value = err instanceof Error ? err.message : String(err)
  }
}

async function connect(): Promise<void> {
  if (transport.value === 'serial') {
    const port = ports.value[selectedIndex.value]
    if (!port) {
      await pickPort()
      return
    }
  }

  banner.value = null
  try {
    if (transport.value === 'serial') {
      const port = ports.value[selectedIndex.value]
      if (!port) return
      await serialConnection.connect(port, config, outputSignals)
    } else {
      await webSocketConnection.connect(webSocketUrl.value)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    banner.value = `Could not connect: ${message}`
    store.appendSystem(`Connection failed: ${message}`)
  }
}

async function disconnect(): Promise<void> {
  await activeConnection.value.disconnect()
}

async function toggleSignal(line: 'dataTerminalReady' | 'requestToSend'): Promise<void> {
  outputSignals[line] = !outputSignals[line]
  if (connected.value && transport.value === 'serial') {
    await serialConnection.applySignals(outputSignals)
  }
}

async function sendBreak(): Promise<void> {
  if (transport.value === 'serial') await serialConnection.sendBreak()
}

async function send(text: string, ending: LineEnding): Promise<void> {
  try {
    await activeConnection.value.write(text + LINE_ENDING_BYTES[ending])
    if (echoSent.value) store.appendSent(text)
  } catch (err) {
    store.appendSystem(`Send failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

// ── log actions ──────────────────────────────────────────

function clearLog(): void {
  store.clear()
  selectedEntry.value = null
}

async function loadSampleLogs(): Promise<void> {
  if (!import.meta.env.DEV) return
  const { loadSampleSession } = await import('./log/sampleLogs')
  loadSampleSession(store)
}

async function loadStressLogs(): Promise<void> {
  if (!import.meta.env.DEV) return
  const { loadStressSession } = await import('./log/sampleLogs')
  loadStressSession(store, 2500)
}

async function copy(scope: 'visible' | 'all'): Promise<void> {
  const entries = scope === 'all' ? store.entries.value : store.visible.value
  try {
    await copyToClipboard(
      serialize(entries, 'text', { timestamps: showTime.value, levels: showLevel.value }),
    )
  } catch (err) {
    store.appendSystem(`Copy failed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

async function copyLine(text: string): Promise<void> {
  try {
    await copyToClipboard(text)
  } catch {
    /* Clipboard denied; nothing useful to do here. */
  }
}

function download(format: ExportFormat, scope: 'visible' | 'all'): void {
  const entries = scope === 'all' ? store.entries.value : store.visible.value
  downloadLog(entries, format, { timestamps: showTime.value, levels: showLevel.value })
}

// ── rustpad sync ─────────────────────────────────────────

const syncUrl = ref(saved.syncUrl ?? '')
const syncFormat = ref<ExportFormat>(saved.syncFormat ?? 'text')
const syncScope = ref<'visible' | 'all'>(saved.syncScope ?? 'visible')
const syncState = ref<SyncState>('idle')
const syncDetail = ref('')
const syncUrlError = ref<string | null>(null)
const syncPageUrl = ref<string | null>(null)
const syncLastPush = ref<{
  chars: number
  at: number
  truncated: boolean
  droppedLines: number
} | null>(null)
const syncLastPull = ref<{ chars: number; lines: number; at: number } | null>(null)

const syncContinuous = ref(false)
const syncMode = ref<SyncMode | null>(null)

/** Set by the last render of the payload, reported after the push lands. */
let lastFit = { truncated: false, droppedLines: 0 }

const PULL_EMPTY_SETTLE_MS = 1200
let pullSettleTimer: number | null = null
let lastPulledDocument: string | null = null

const sync = new RustpadSync({
  onState: (next, detail) => {
    syncState.value = next
    syncDetail.value = detail ?? ''
    if (next === 'idle') syncPageUrl.value = sync.getTarget()?.pageUrl ?? syncPageUrl.value
  },
  onPushed: (chars) => {
    syncLastPush.value = {
      chars,
      at: Date.now(),
      truncated: lastFit.truncated,
      droppedLines: lastFit.droppedLines,
    }
    if (syncMode.value === 'push' && !syncContinuous.value) {
      syncMode.value = null
      sync.disconnect()
    }
  },
  onDocument: (document, initial) => {
    if (syncMode.value === 'push') {
      // Local-authoritative mode never imports remote edits. Force a delete of
      // the entire pad before publishing the current local payload.
      sync.overwrite(syncPayload())
      return
    }
    if (syncMode.value === 'pull') receivePulledDocument(document, initial)
  },
})

function clearPendingPull(): void {
  if (pullSettleTimer === null) return
  clearTimeout(pullSettleTimer)
  pullSettleTimer = null
}

function applyPulledDocument(document: string): boolean {
  if (document === lastPulledDocument) return true

  try {
    const imported = deserialize(document, syncFormat.value, {
      timestamps: showTime.value,
      levels: showLevel.value,
    })
    const previousEntries = store.entries.value
    const selected = selectedEntry.value
    const selectedIndex = selected
      ? previousEntries.findIndex((entry) => entry.id === selected.id)
      : -1

    store.replace(imported)

    if (selected) {
      const entries = store.entries.value
      const matchesSelected = (entry: LogEntry) =>
        entry.raw === selected.raw &&
        entry.text === selected.text &&
        entry.source === selected.source
      const samePosition = entries[selectedIndex]
      selectedEntry.value =
        samePosition && matchesSelected(samePosition)
          ? samePosition
          : (entries.find(matchesSelected) ?? null)
    }

    syncLastPull.value = {
      chars: countChars(document),
      lines: imported.length,
      at: Date.now(),
    }
    lastPulledDocument = document
    return true
  } catch (err) {
    clearPendingPull()
    syncMode.value = null
    sync.disconnect()
    syncState.value = 'error'
    syncDetail.value =
      `Rustpad document not applied: ${err instanceof Error ? err.message : String(err)}`
    return false
  }
}

function receivePulledDocument(document: string, initial: boolean): void {
  // Pull mode adopts the remote mirror but never publishes local changes.
  sync.adoptDocument(document)

  // An empty pad has no History message. Wait a little longer before accepting
  // an empty initial snapshot so delayed history cannot make Pull once clear
  // the local log and disconnect before the real contents arrive.
  if (initial && document === '') {
    clearPendingPull()
    pullSettleTimer = window.setTimeout(() => {
      pullSettleTimer = null
      if (syncMode.value !== 'pull') return
      if (applyPulledDocument(document) && !syncContinuous.value) {
        syncMode.value = null
        sync.disconnect()
      }
    }, PULL_EMPTY_SETTLE_MS)
    return
  }

  clearPendingPull()
  if (applyPulledDocument(document) && !syncContinuous.value) {
    syncMode.value = null
    sync.disconnect()
  }
}

function syncPayload(): string {
  const entries = syncScope.value === 'all' ? store.entries.value : store.visible.value
  const text = serialize(entries, syncFormat.value, {
    timestamps: showTime.value,
    levels: showLevel.value,
  })
  // Rustpad drops any edit that would exceed its cap, so trim here instead of
  // watching the push vanish silently.
  const fitted = fitToLimit(text)
  lastFit = { truncated: fitted.truncated, droppedLines: fitted.droppedLines }
  return fitted.text
}

function scheduleLocalPush(): void {
  if (!syncContinuous.value || syncMode.value !== 'push' || syncState.value === 'idle') return
  if (syncDebounce !== null) clearTimeout(syncDebounce)
  // Serialising the whole log is not cheap; coalesce bursts of new lines.
  syncDebounce = window.setTimeout(() => {
    syncDebounce = null
    if (syncContinuous.value && syncMode.value === 'push') sync.push(syncPayload())
  }, 1200)
}

function startSync(mode: SyncMode): void {
  syncUrlError.value = null
  let target
  try {
    target = parseRustpadUrl(syncUrl.value)
  } catch (err) {
    syncUrlError.value =
      err instanceof RustpadUrlError ? err.message : 'Could not parse that URL'
    return
  }

  // Write the normalised URL back so the generated id is visible and reusable.
  syncUrl.value = target.pageUrl
  syncPageUrl.value = target.pageUrl
  syncLastPush.value = null
  syncLastPull.value = null
  syncMode.value = mode
  clearPendingPull()
  if (mode === 'pull') lastPulledDocument = null
  if (syncDebounce !== null) {
    clearTimeout(syncDebounce)
    syncDebounce = null
  }

  sync.connect(target, syncContinuous.value)
  if (mode === 'push') sync.overwrite(syncPayload())
}

function stopSync(): void {
  syncMode.value = null
  clearPendingPull()
  if (syncDebounce !== null) {
    clearTimeout(syncDebounce)
    syncDebounce = null
  }
  sync.disconnect()
  syncDetail.value = ''
}

let syncDebounce: number | null = null

// Continuous push watches local changes. Pull mode never publishes, and
// unchecked one-shot operations ignore later local mutations.
watch(
  [
    () => store.contentVersion.value,
    () => store.visible.value.length,
    syncFormat,
    syncScope,
    showTime,
    showLevel,
  ],
  () => scheduleLocalPush(),
)

function selectEntry(entry: LogEntry): void {
  selectedEntry.value = selectedEntry.value?.id === entry.id ? null : entry
}

// ── persistence & lifecycle ──────────────────────────────

watch(
  [
    config,
    transport,
    webSocketUrl,
    outputSignals,
    showTime,
    showLevel,
    echoSent,
    syncUrl,
    syncFormat,
    syncScope,
    autoReconnect,
    reconnectInterval,
    theme,
    showFilters,
  ],
  () => {
    const prefs: Prefs = {
      config: { ...config },
      transport: transport.value,
      webSocketUrl: webSocketUrl.value,
      signals: { ...outputSignals, break: false },
      showTime: showTime.value,
      showLevel: showLevel.value,
      echoSent: echoSent.value,
      syncUrl: syncUrl.value,
      syncFormat: syncFormat.value,
      syncScope: syncScope.value,
      autoReconnect: autoReconnect.value,
      reconnectInterval: reconnectInterval.value,
      theme: theme.value,
      showFilters: showFilters.value,
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
    } catch {
      /* Storage full or blocked in private mode. */
    }
  },
  { deep: true },
)

function onGlobalKey(e: KeyboardEvent): void {
  const inField =
    e.target instanceof HTMLElement &&
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
  if (e.key === 'Escape' && !inField && selectedEntry.value) {
    selectedEntry.value = null
  }
  if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    clearLog()
  }
}

let uptimeTimer: number | null = null

onMounted(async () => {
  window.addEventListener('keydown', onGlobalKey)
  if (import.meta.env.DEV) {
    // Handles for poking at the viewer from DevTools without hardware attached.
    const win = window as unknown as Record<string, unknown>
    win.__uart3dbg = store
    win.__uart3dbgSeed = {
      sample: () => loadSampleLogs(),
      stress: async (count = 2500) => {
        const { loadStressSession } = await import('./log/sampleLogs')
        loadStressSession(store, count)
      },
    }
  }
  if (serialSupported) {
    await refreshPorts()
    navigator.serial.addEventListener('connect', refreshPorts)
    navigator.serial.addEventListener('disconnect', refreshPorts)
  } else if (transport.value === 'serial') {
    banner.value = SERIAL_UNSUPPORTED_MESSAGE
  }

  uptimeTimer = window.setInterval(() => {
    if (!connectedSince.value) {
      uptime.value = ''
      return
    }
    const secs = Math.floor((Date.now() - connectedSince.value) / 1000)
    const p = (n: number) => String(n).padStart(2, '0')
    uptime.value = `${p(Math.floor(secs / 60))}:${p(secs % 60)}`
  }, 1000)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  if (uptimeTimer !== null) clearInterval(uptimeTimer)
  if (syncDebounce !== null) clearTimeout(syncDebounce)
  clearPendingPull()
  if (serialSupported) {
    navigator.serial.removeEventListener('connect', refreshPorts)
    navigator.serial.removeEventListener('disconnect', refreshPorts)
  }
  serialConnection.dispose()
  webSocketConnection.dispose()
  sync.dispose()
})

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}
</script>

<template>
  <div class="app">
    <ConnectionBar
      v-model:auto-reconnect="autoReconnect"
      v-model:reconnect-interval="reconnectInterval"
      v-model:transport="transport"
      v-model:web-socket-url="webSocketUrl"
      :state="state"
      :detail="stateDetail"
      :config="config"
      :ports="ports"
      :selected-index="selectedIndex"
      :output-signals="outputSignals"
      :input-signals="inputSignals"
      :supported="supported"
      :theme="theme"
      @connect="connect"
      @disconnect="disconnect"
      @pick-port="pickPort"
      @select-port="selectedIndex = $event"
      @toggle-signal="toggleSignal"
      @send-break="sendBreak"
      @toggle-theme="theme = theme === 'dark' ? 'light' : 'dark'"
    />

    <div v-if="banner" class="banner" role="alert">
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5v3.5M8 11h.01" stroke-linecap="round" />
      </svg>
      <span>{{ banner }}</span>
      <button type="button" class="close" aria-label="Dismiss" @click="banner = null">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="toolbar">
      <button
        type="button"
        class="icon-btn sidebar-toggle"
        :class="{ active: showFilters }"
        :title="showFilters ? 'Hide filter sidebar' : 'Show filter sidebar'"
        :aria-label="showFilters ? 'Hide filter sidebar' : 'Show filter sidebar'"
        :aria-pressed="showFilters"
        @click="showFilters = !showFilters"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="2" y="2.5" width="12" height="11" rx="2" />
          <path d="M6 2.5v11" />
        </svg>
      </button>

      <SearchBar :store="store" />
      <ActionBar
        v-model:show-time="showTime"
        v-model:show-level="showLevel"
        :visible-count="store.visible.value.length"
        :total-count="store.totalCount.value"
        @clear="clearLog"
        @copy="copy"
        @download="download"
      />
      <SyncMenu
        :mode="syncMode"
        v-model:url="syncUrl"
        v-model:format="syncFormat"
        v-model:scope="syncScope"
        v-model:continuous="syncContinuous"
        :state="syncState"
        :detail="syncDetail"
        :page-url="syncPageUrl"
        :url-error="syncUrlError"
        :last-push="syncLastPush"
        :last-pull="syncLastPull"
        :visible-count="store.visible.value.length"
        :total-count="store.totalCount.value"
        @push="startSync('push')"
        @pull="startSync('pull')"
        @stop="stopSync"
      />
    </div>

    <div class="main">
      <FilterPanel v-if="showFilters" :store="store" />
      <div class="log-column">
        <LogList
          :entries="store.visible.value"
          :total-count="store.totalCount.value"
          :hits-for="store.hitsFor"
          :active-match-id="activeMatchId"
          :selected-id="selectedEntry?.id ?? null"
          :show-time="showTime"
          :show-level="showLevel"
          @select="selectEntry"
          @load-sample="loadSampleLogs"
          @load-stress="loadStressLogs"
          @reset-filters="store.resetFilters()"
        />
        <LogDetail
          v-if="selectedEntry"
          :entry="selectedEntry"
          :active-filters="store.fieldFilters.value"
          @close="selectedEntry = null"
          @filter-field="store.toggleFieldValue"
          @copy="copyLine"
        />
      </div>
    </div>

    <SendBar :connected="connected" @send="send" />

    <footer class="status">
      <span class="item mono">
        <b>{{ store.visible.value.length.toLocaleString() }}</b>
        <template v-if="store.visible.value.length !== store.totalCount.value">
          / {{ store.totalCount.value.toLocaleString() }}
        </template>
        {{ store.visible.value.length === 1 && store.totalCount.value === 1 ? 'line' : 'lines' }}
      </span>

      <span v-if="store.droppedCount.value" class="item warn mono" title="Ring buffer overflow">
        {{ store.droppedCount.value.toLocaleString() }} dropped
      </span>

      <button
        v-if="store.activeFilterCount.value"
        type="button"
        class="status-pill"
        title="Click to reset active filters"
        @click="store.resetFilters()"
      >
        {{ store.activeFilterCount.value }} filter{{
          store.activeFilterCount.value === 1 ? '' : 's'
        }}
        active ×
      </button>

      <span class="spacer" />

      <label class="item toggle" title="Echo transmitted lines into the log">
        <input v-model="echoSent" type="checkbox" />
        Echo TX
      </label>

      <span class="sep" />

      <span class="item mono" title="Bytes received">
        <span class="rx-arrow">↓</span> {{ formatBytes(rxBytes) }}
      </span>
      <span class="item mono" title="Bytes transmitted">
        <span class="tx-arrow">↑</span> {{ formatBytes(txBytes) }}
      </span>
      <span v-if="uptime" class="item mono" title="Connected duration">
        {{ uptime }}
      </span>

      <span class="sep" />

      <a
        class="item host-link"
        href="https://sdbg.fyw.fyi"
        target="_blank"
        rel="noopener noreferrer"
        title="Live deployment"
      >
        sdbg.fyw.fyi
      </a>
    </footer>
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  background: var(--bg);
}

.banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  background: var(--danger-bg);
  border-bottom: 1px solid var(--danger-border);
  color: var(--danger-fg);
  font-size: 12px;
  font-weight: 500;
}

.banner .ic {
  width: 15px;
  height: 15px;
  flex: none;
}

.banner .close {
  margin-left: auto;
  width: 22px;
  height: 22px;
  padding: 0;
  background: transparent;
  border: none;
  color: inherit;
}

.banner .close svg {
  width: 12px;
  height: 12px;
}

.banner .close:hover {
  background: var(--danger-hover);
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.sidebar-toggle .ic {
  width: 14px;
  height: 14px;
}

.sidebar-toggle.active,
.sidebar-toggle.active:hover:not(:disabled) {
  background: var(--accent-dim);
  border-color: var(--accent-border);
  color: var(--accent);
}

.main {
  flex: 1;
  min-height: 0;
  display: flex;
}

.log-column {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.status {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 26px;
  padding: 0 12px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--fg-dim);
  overflow-x: auto;
  scrollbar-width: none;
}

.status::-webkit-scrollbar {
  display: none;
}

.status .item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.status .item b {
  color: var(--fg);
  font-weight: 600;
}

.status .mono {
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
}

.status .warn {
  color: var(--level-warn);
}

.status .status-pill {
  height: 18px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  background: var(--accent-dim);
  border: 1px solid var(--accent-border);
  color: var(--accent);
}

.status .status-pill:hover {
  background: var(--accent);
  color: var(--primary-fg);
}

.status .spacer {
  flex: 1;
}

.status .sep {
  width: 1px;
  height: 12px;
  background: var(--border-strong);
}

.status .toggle {
  cursor: pointer;
}

.status .toggle input {
  width: 12px;
  height: 12px;
  margin: 0;
  accent-color: var(--accent);
  cursor: pointer;
}

.rx-arrow {
  color: var(--ok);
}

.tx-arrow {
  color: var(--accent);
}

.host-link {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--fg-faint);
  text-decoration: none;
  transition: color 0.14s ease;
}

.host-link:hover {
  color: var(--accent);
}

.host-link:focus-visible {
  outline: none;
  color: var(--accent);
  text-decoration: underline;
}
</style>
