<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import SignalPanel from './SignalPanel.vue'
import { describePort } from '../serial/SerialConnection'
import {
  BAUD_RATES,
  RECONNECT_INTERVALS,
  type ConnectionState,
  type ConnectionTransport,
  type InputSignals,
  type OutputSignals,
  type PortConfig,
} from '../types'

const props = defineProps<{
  state: ConnectionState
  detail: string
  config: PortConfig
  ports: SerialPort[]
  selectedIndex: number
  outputSignals: OutputSignals
  inputSignals: InputSignals
  supported: boolean
  theme: 'dark' | 'light'
}>()

const autoReconnect = defineModel<boolean>('autoReconnect', { required: true })
const reconnectInterval = defineModel<number>('reconnectInterval', { required: true })
const transport = defineModel<ConnectionTransport>('transport', { required: true })
const webSocketUrl = defineModel<string>('webSocketUrl', { required: true })

const emit = defineEmits<{
  connect: []
  disconnect: []
  'pick-port': []
  'select-port': [index: number]
  'toggle-signal': [line: 'dataTerminalReady' | 'requestToSend']
  'send-break': []
  'toggle-theme': []
}>()

const connected = computed(() => props.state === 'connected')
const retrying = computed(() => props.state === 'reconnecting')
const busy = computed(
  () => props.state === 'connecting' || props.state === 'disconnecting',
)
/** Lock transport/port settings while connected, transitioning, or retrying. */
const locked = computed(() => connected.value || busy.value || retrying.value)
/** While retrying, the primary action is to call it off. */
const showStop = computed(() => connected.value || retrying.value)

const STATE_LABEL: Record<ConnectionState, string> = {
  disconnected: 'Idle',
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnecting: 'Closing…',
  reconnecting: 'Reconnecting',
  error: 'Error',
}

const portLabels = computed(() =>
  props.ports.map((p, i) => `${i + 1}. ${describePort(p)}`),
)

const framingSummary = computed(() => {
  const parityCode = props.config.parity === 'none' ? 'N' : props.config.parity === 'even' ? 'E' : 'O'
  const base = `${props.config.dataBits}${parityCode}${props.config.stopBits}`
  return props.config.flowControl === 'hardware' ? `${base} · HW` : base
})

const framingOpen = ref(false)
const framingAlignRight = ref(false)
const framingRef = ref<HTMLElement | null>(null)

watch(locked, (isLocked) => {
  if (isLocked) framingOpen.value = false
})

function toggleFraming(): void {
  if (framingOpen.value) {
    framingOpen.value = false
    return
  }
  const rect = framingRef.value?.getBoundingClientRect()
  framingAlignRight.value = rect ? rect.left + 252 > window.innerWidth - 12 : false
  framingOpen.value = true
}

function onWsEnter(): void {
  if (!locked.value && webSocketUrl.value.trim()) emit('connect')
}

function onDocPointerDown(e: PointerEvent): void {
  if (!framingOpen.value) return
  if (framingRef.value && !framingRef.value.contains(e.target as Node)) {
    framingOpen.value = false
  }
}

function onDocKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && framingOpen.value) {
    e.stopPropagation()
    framingOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocPointerDown)
  document.addEventListener('keydown', onDocKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKeydown)
})
</script>

<template>
  <header class="connection-bar">
    <div class="brand" title="serial-dbg — Web Serial & WebSocket Log Viewer">
      <svg class="brand-mark" viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect width="28" height="28" rx="7" fill="#18181a" />
        <rect
          x="0.6"
          y="0.6"
          width="26.8"
          height="26.8"
          rx="6.4"
          stroke="#e7e5e0"
          stroke-opacity="0.16"
          stroke-width="1.2"
        />
        <circle cx="6.5" cy="8" r="1.75" fill="#76b587" />
        <rect x="10.5" y="6.75" width="12.5" height="2.5" rx="1.25" fill="#52ad9e" />
        <circle cx="6.5" cy="14" r="1.75" fill="#7ca3d1" />
        <rect x="10.5" y="12.75" width="9" height="2.5" rx="1.25" fill="#e7e5e0" fill-opacity="0.82" />
        <circle cx="6.5" cy="20" r="1.75" fill="#d9a44b" />
        <rect x="10.5" y="18.75" width="11" height="2.5" rx="1.25" fill="#d9a44b" fill-opacity="0.9" />
      </svg>
      <span class="name">serial-dbg</span>
    </div>

    <div class="segmented" role="group" aria-label="Connection transport">
      <button
        type="button"
        class="seg-btn"
        :class="{ active: transport === 'serial' }"
        :disabled="locked"
        :aria-pressed="transport === 'serial'"
        title="Web Serial (USB / UART)"
        @click="transport = 'serial'"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M5 2.5v3M11 2.5v3M3.5 5.5h9v3a4.5 4.5 0 0 1-9 0v-3ZM8 13v1.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Serial
      </button>
      <button
        type="button"
        class="seg-btn"
        :class="{ active: transport === 'websocket' }"
        :disabled="locked"
        :aria-pressed="transport === 'websocket'"
        title="WebSocket stream"
        @click="transport = 'websocket'"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M8.5 2 4 9h4l-.5 5L12 7H8l.5-5Z" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        WebSocket
      </button>
    </div>

    <span class="status-pill" :class="state" :title="detail || STATE_LABEL[state]">
      <span class="dot" />
      <span class="label">{{ STATE_LABEL[state] }}</span>
      <span v-if="retrying && detail" class="detail">{{ detail }}</span>
    </span>

    <template v-if="transport === 'serial'">
      <div class="control-group">
        <select
          class="port-select"
          aria-label="Serial port"
          :value="selectedIndex"
          :disabled="locked || !ports.length"
          :title="ports.length ? 'Authorised ports' : 'No port authorised yet'"
          @change="emit('select-port', Number(($event.target as HTMLSelectElement).value))"
        >
          <option v-if="!ports.length" :value="-1">No port</option>
          <option v-for="(label, i) in portLabels" :key="i" :value="i">
            {{ label }}
          </option>
        </select>

        <button
          type="button"
          class="pick-btn"
          :disabled="locked || !supported"
          title="Open browser serial port picker"
          @click="emit('pick-port')"
        >
          <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M8 3.5v9M3.5 8h9" stroke-linecap="round" />
          </svg>
          Port
        </button>
      </div>

      <div class="control-group">
        <select
          v-model.number="config.baudRate"
          class="baud"
          aria-label="Baud rate"
          :disabled="locked"
          title="Baud rate (bps)"
        >
          <option v-for="b in BAUD_RATES" :key="b" :value="b">{{ b }}</option>
        </select>

        <div ref="framingRef" class="framing-wrap">
          <button
            type="button"
            class="framing-btn"
            :class="{ open: framingOpen }"
            :disabled="locked"
            :aria-expanded="framingOpen"
            aria-haspopup="dialog"
            title="Serial framing & flow control"
            @click="toggleFraming"
          >
            <span class="mono">{{ framingSummary }}</span>
            <svg class="chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="m4.5 6.5 3.5 3.5 3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>

          <div
            v-if="framingOpen"
            class="framing-popover"
            :class="{ 'align-right': framingAlignRight }"
            role="dialog"
            aria-label="Serial framing settings"
            @click.stop
          >
            <div class="pop-title">Serial Framing</div>
            <div class="pop-grid">
              <label class="pop-field">
                <span>Data bits</span>
                <select v-model.number="config.dataBits" :disabled="locked">
                  <option :value="8">8 bits</option>
                  <option :value="7">7 bits</option>
                </select>
              </label>
              <label class="pop-field">
                <span>Parity</span>
                <select v-model="config.parity" :disabled="locked">
                  <option value="none">None</option>
                  <option value="even">Even</option>
                  <option value="odd">Odd</option>
                </select>
              </label>
              <label class="pop-field">
                <span>Stop bits</span>
                <select v-model.number="config.stopBits" :disabled="locked">
                  <option :value="1">1 bit</option>
                  <option :value="2">2 bits</option>
                </select>
              </label>
              <label class="pop-field">
                <span>Flow control</span>
                <select v-model="config.flowControl" :disabled="locked">
                  <option value="none">None</option>
                  <option value="hardware">RTS / CTS</option>
                </select>
              </label>
            </div>
          </div>
        </div>
      </div>

      <SignalPanel
        :output="outputSignals"
        :input="inputSignals"
        :connected="connected"
        @toggle="emit('toggle-signal', $event)"
        @break="emit('send-break')"
      />
    </template>

    <div v-else class="ws-field" :class="{ disabled: locked }">
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M6.5 9.5a3.5 3.5 0 0 0 5 0l1.5-1.5a3.5 3.5 0 0 0-5-5L7 4M9.5 6.5a3.5 3.5 0 0 0-5 0L3 8a3.5 3.5 0 0 0 5 5l1-1" stroke-linecap="round" />
      </svg>
      <input
        v-model.trim="webSocketUrl"
        class="ws-endpoint"
        type="url"
        inputmode="url"
        spellcheck="false"
        aria-label="WebSocket URL"
        placeholder="ws://127.0.0.1:4523"
        :disabled="locked"
        @keydown.enter="onWsEnter"
      />
    </div>

    <div class="right-group">
      <div class="auto-group" title="Reconnect automatically after the link drops">
        <label class="auto">
          <input v-model="autoReconnect" type="checkbox" />
          <span>Auto</span>
        </label>
        <select
          v-model.number="reconnectInterval"
          class="interval"
          aria-label="Auto-reconnect interval"
          :disabled="!autoReconnect"
          title="Retry interval"
        >
          <option v-for="ms in RECONNECT_INTERVALS" :key="ms" :value="ms">
            {{ ms / 1000 }}s
          </option>
        </select>
      </div>

      <button
        v-if="!showStop"
        type="button"
        class="primary connect"
        :disabled="busy || !supported || (transport === 'websocket' && !webSocketUrl.trim())"
        @click="emit('connect')"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
          <path d="M5 3.5 12.5 8 5 12.5v-9Z" fill="currentColor" stroke-linejoin="round" />
        </svg>
        Connect
      </button>
      <button
        v-else
        type="button"
        class="danger connect"
        :disabled="busy"
        @click="emit('disconnect')"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
          <rect x="4" y="4" width="8" height="8" rx="1.5" fill="currentColor" />
        </svg>
        {{ retrying ? 'Stop retrying' : 'Disconnect' }}
      </button>

      <span class="divider" />

      <button
        type="button"
        class="icon-btn"
        :title="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        :aria-label="theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'"
        @click="emit('toggle-theme')"
      >
        <svg
          v-if="theme === 'dark'"
          class="ic"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
        >
          <circle cx="8" cy="8" r="3" />
          <path
            d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"
            stroke-linecap="round"
          />
        </svg>
        <svg v-else class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path
            d="M13.5 9.8A5.5 5.5 0 0 1 6.2 2.5a5.5 5.5 0 1 0 7.3 7.3Z"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <a
        class="icon-link"
        href="https://github.com/FYWinds/serial-dbg"
        target="_blank"
        rel="noopener noreferrer"
        title="View source on GitHub"
        aria-label="GitHub repository"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="currentColor">
          <path
            d="M8 1.2a6.8 6.8 0 0 0-2.15 13.25c.34.06.46-.15.46-.33v-1.26c-1.88.41-2.28-.8-2.28-.8-.31-.78-.75-.99-.75-.99-.62-.42.05-.41.05-.41.68.05 1.04.7 1.04.7.6 1.04 1.59.74 1.98.56.06-.44.24-.74.43-.9-1.5-.17-3.08-.75-3.08-3.34 0-.74.26-1.34.7-1.81-.07-.17-.3-.86.07-1.79 0 0 .57-.18 1.87.7a6.5 6.5 0 0 1 3.4 0c1.3-.88 1.87-.7 1.87-.7.37.93.14 1.62.07 1.79.44.47.7 1.07.7 1.81 0 2.6-1.58 3.17-3.09 3.33.24.21.46.63.46 1.27v1.88c0 .18.12.4.47.33A6.8 6.8 0 0 0 8 1.2Z"
          />
        </svg>
      </a>
    </div>
  </header>
</template>

<style scoped>
.connection-bar {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-right: 2px;
  user-select: none;
}

.brand-mark {
  width: 22px;
  height: 22px;
  flex: none;
}

.name {
  font-weight: 700;
  font-size: 13px;
  letter-spacing: -0.02em;
  color: var(--fg);
}

.ic {
  width: 14px;
  height: 14px;
  flex: none;
}

.chev {
  width: 12px;
  height: 12px;
  color: var(--fg-dim);
  transition: transform 0.14s ease;
}

.segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  gap: 2px;
}

.seg-btn {
  height: 24px;
  padding: 0 7px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--fg-dim);
  font-size: 11.5px;
  font-weight: 500;
  gap: 4px;
}

.seg-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--fg);
}

.seg-btn.active {
  background: var(--bg-elevated);
  color: var(--fg);
  font-weight: 600;
  box-shadow: var(--shadow-sm), inset 0 0 0 1px var(--border-strong);
}

.seg-btn.active:hover:not(:disabled) {
  background: var(--bg-elevated);
}

.seg-btn.active:focus-visible {
  box-shadow: var(--accent-glow), inset 0 0 0 1px var(--accent);
}

.status-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  font-size: 11px;
  font-weight: 500;
  color: var(--fg-dim);
  white-space: nowrap;
}

.status-pill .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--off);
  flex: none;
}

.status-pill .detail {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--fg-dim);
}

.status-pill.connected {
  background: var(--ok-dim);
  border-color: color-mix(in srgb, var(--ok) 38%, transparent);
  color: var(--ok);
}

.status-pill.connected .dot {
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 22%, transparent);
}

.status-pill.connecting,
.status-pill.disconnecting,
.status-pill.reconnecting {
  background: var(--warn-dim);
  border-color: color-mix(in srgb, var(--level-warn) 38%, transparent);
  color: var(--level-warn);
}

.status-pill.connecting .dot,
.status-pill.disconnecting .dot,
.status-pill.reconnecting .dot {
  background: var(--level-warn);
  animation: pulse 1s ease-in-out infinite;
}

.status-pill.error {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-fg);
}

.status-pill.error .dot {
  background: var(--danger);
}

.control-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.port-select {
  max-width: 152px;
  font-family: var(--mono);
  font-size: 11px;
  padding-left: 7px;
}

.pick-btn {
  padding: 0 7px;
  font-size: 11.5px;
  gap: 3px;
}

.baud {
  font-family: var(--mono);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  padding-left: 7px;
}

.framing-wrap {
  position: relative;
}

.framing-btn {
  padding: 0 8px;
  gap: 4px;
  background: var(--bg-input);
}

.framing-btn .mono {
  font-family: var(--mono);
  font-size: 11.5px;
  font-weight: 500;
}

.framing-btn.open {
  border-color: var(--accent-border);
  background: var(--bg-hover);
}

.framing-btn.open .chev {
  transform: rotate(180deg);
}

.framing-popover {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 30;
  width: 244px;
  max-width: calc(100vw - 24px);
  padding: 12px;
  background: var(--bg-popover);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: var(--shadow-popover);
  animation: pop-in 0.12s ease-out;
}

.framing-popover.align-right {
  left: auto;
  right: 0;
}

.pop-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--fg-dim);
  margin-bottom: 10px;
}

.pop-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.pop-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pop-field span {
  font-size: 11px;
  color: var(--fg-dim);
}

.pop-field select {
  width: 100%;
  height: 28px;
  line-height: 26px;
  font-size: 11.5px;
}

.ws-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1 1 240px;
  max-width: 440px;
  height: 30px;
  padding: 0 9px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  color: var(--fg-faint);
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.ws-field:hover:not(.disabled) {
  border-color: var(--border-hover);
}

.ws-field:focus-within {
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}

.ws-field.disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.ws-field.disabled .ws-endpoint {
  opacity: 1;
}

.ws-endpoint {
  flex: 1;
  width: 100%;
  height: 28px;
  padding: 0;
  border: none;
  background: transparent;
  font-family: var(--mono);
  font-size: 12px;
}

.ws-endpoint:focus {
  box-shadow: none;
}

.right-group {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.auto-group {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 2px 0 7px;
  gap: 3px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.auto-group:hover {
  border-color: var(--border-hover);
}

.auto-group:focus-within {
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}

.auto {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--fg-dim);
  cursor: pointer;
  white-space: nowrap;
}

.auto input {
  width: 13px;
  height: 13px;
}

.interval {
  height: 22px;
  line-height: 22px;
  padding: 0 18px 0 4px;
  font-family: var(--mono);
  font-size: 11px;
  border: none;
  background-color: transparent;
  background-position: right 4px center;
}

.interval:focus {
  box-shadow: none;
}

.connect {
  min-width: 78px;
  padding: 0 9px;
}

.divider {
  width: 1px;
  height: 16px;
  background: var(--border-strong);
  margin: 0 1px;
}

.icon-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  color: var(--fg-dim);
  text-decoration: none;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease,
    box-shadow 0.12s ease;
}

.icon-link:hover {
  background: var(--bg-hover);
  border-color: var(--border-hover);
  color: var(--fg);
}

.icon-link:focus-visible {
  outline: none;
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}
</style>
