<script setup lang="ts">
import { computed } from 'vue'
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
}>()

const connected = computed(() => props.state === 'connected')
const retrying = computed(() => props.state === 'reconnecting')
const busy = computed(
  () => props.state === 'connecting' || props.state === 'disconnecting',
)
/** While retrying, the primary action is to call it off. */
const showStop = computed(() => connected.value || retrying.value)

const STATE_LABEL: Record<ConnectionState, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnecting: 'Closing…',
  reconnecting: 'Reconnecting',
  error: 'Error',
}

const portLabels = computed(() =>
  props.ports.map((p, i) => `${i + 1}. ${describePort(p)}`),
)
</script>

<template>
  <header class="connection-bar">
    <div class="brand">
      <span class="logo">▤</span>
      <span class="name">uart3dbg</span>
    </div>

    <select
      v-model="transport"
      class="transport"
      :disabled="connected || busy"
      title="Connection transport"
    >
      <option value="serial">Serial</option>
      <option value="websocket">WebSocket</option>
    </select>

    <span class="status" :class="state" :title="detail">
      <span class="dot" />
      <span class="label">{{ STATE_LABEL[state] }}</span>
      <span v-if="retrying && detail" class="detail">{{ detail }}</span>
    </span>

    <template v-if="transport === 'serial'">
      <select
        class="port-select"
        :value="selectedIndex"
        :disabled="connected || busy || !ports.length"
        :title="ports.length ? 'Authorised ports' : 'No port authorised yet'"
        @change="emit('select-port', Number(($event.target as HTMLSelectElement).value))"
      >
        <option v-if="!ports.length" :value="-1">No port selected</option>
        <option v-for="(label, i) in portLabels" :key="i" :value="i">
          {{ label }}
        </option>
      </select>

      <button
        :disabled="connected || busy || !supported"
        title="The browser must show its own picker — a device path cannot be opened directly"
        @click="emit('pick-port')"
      >
        Choose port…
      </button>

      <select
        v-model.number="config.baudRate"
        class="baud"
        :disabled="connected || busy"
        title="Baud rate"
      >
        <option v-for="b in BAUD_RATES" :key="b" :value="b">{{ b }}</option>
      </select>

      <select v-model.number="config.dataBits" :disabled="connected || busy" title="Data bits">
        <option :value="8">8 bit</option>
        <option :value="7">7 bit</option>
      </select>

      <select v-model="config.parity" :disabled="connected || busy" title="Parity">
        <option value="none">No parity</option>
        <option value="even">Even</option>
        <option value="odd">Odd</option>
      </select>

      <select v-model.number="config.stopBits" :disabled="connected || busy" title="Stop bits">
        <option :value="1">1 stop</option>
        <option :value="2">2 stop</option>
      </select>

      <select v-model="config.flowControl" :disabled="connected || busy" title="Flow control">
        <option value="none">No flow</option>
        <option value="hardware">RTS/CTS</option>
      </select>

      <SignalPanel
        :output="outputSignals"
        :input="inputSignals"
        :connected="connected"
        @toggle="emit('toggle-signal', $event)"
        @break="emit('send-break')"
      />
    </template>
    <input
      v-else
      v-model.trim="webSocketUrl"
      class="ws-endpoint"
      type="url"
      inputmode="url"
      spellcheck="false"
      aria-label="WebSocket URL"
      placeholder="ws://127.0.0.1:4523"
      :disabled="connected || busy"
    />

    <label class="auto" title="Reconnect automatically after the link drops">
      <input v-model="autoReconnect" type="checkbox" />
      Auto
    </label>
    <select
      v-model.number="reconnectInterval"
      class="interval"
      :disabled="!autoReconnect"
      title="How often to retry"
    >
      <option v-for="ms in RECONNECT_INTERVALS" :key="ms" :value="ms">
        {{ ms / 1000 }}s
      </option>
    </select>

    <button
      v-if="!showStop"
      class="primary connect"
      :disabled="busy || !supported || (transport === 'websocket' && !webSocketUrl.trim())"
      @click="emit('connect')"
    >
      Connect
    </button>
    <button v-else class="danger connect" :disabled="busy" @click="emit('disconnect')">
      {{ retrying ? 'Stop retrying' : 'Disconnect' }}
    </button>
  </header>
</template>

<style scoped>
.connection-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border);
  flex-wrap: wrap;
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-right: 4px;
}

.logo {
  color: var(--accent);
  font-size: 15px;
}

.name {
  font-weight: 600;
  letter-spacing: 0.3px;
}

.status {
  display: flex;
  align-items: baseline;
  gap: 5px;
  font-size: 12px;
  color: var(--fg-dim);
  padding: 0 6px 0 2px;
  min-width: 108px;
}

.status .dot {
  align-self: center;
}

.status .detail {
  font-size: 10px;
  color: var(--fg-faint);
  white-space: nowrap;
}

.status .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--off);
}

.status.connected .dot {
  background: var(--ok);
  box-shadow: 0 0 6px var(--ok);
}

.status.connecting .dot,
.status.disconnecting .dot,
.status.reconnecting .dot {
  background: var(--level-warn);
  animation: pulse 0.9s ease-in-out infinite;
}

.status.error .dot {
  background: var(--danger);
}

@keyframes pulse {
  50% {
    opacity: 0.25;
  }
}

.transport {
  font-weight: 600;
}

.ws-endpoint {
  width: min(280px, 40vw);
  padding: 4px 7px;
  font-family: var(--mono);
  font-size: 12px;
}

.port-select {
  max-width: 190px;
}

.baud {
  font-family: var(--mono);
}

select {
  font-size: 12px;
  padding: 4px 6px;
}

.auto {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  font-size: 12px;
  color: var(--fg-dim);
  cursor: pointer;
  white-space: nowrap;
}

.auto input {
  accent-color: var(--accent);
  cursor: pointer;
}

.interval {
  font-family: var(--mono);
  font-size: 11px;
  padding: 4px 4px;
}

.connect {
  min-width: 106px;
  justify-content: center;
}
</style>
