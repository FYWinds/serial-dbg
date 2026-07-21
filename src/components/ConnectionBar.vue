<script setup lang="ts">
import { computed } from 'vue'
import SignalPanel from './SignalPanel.vue'
import { describePort } from '../serial/SerialConnection'
import {
  BAUD_RATES,
  type ConnectionState,
  type InputSignals,
  type OutputSignals,
  type PortConfig,
} from '../types'

const props = defineProps<{
  state: ConnectionState
  config: PortConfig
  ports: SerialPort[]
  selectedIndex: number
  outputSignals: OutputSignals
  inputSignals: InputSignals
  supported: boolean
}>()

const emit = defineEmits<{
  connect: []
  disconnect: []
  'pick-port': []
  'select-port': [index: number]
  'toggle-signal': [line: 'dataTerminalReady' | 'requestToSend']
  'send-break': []
}>()

const connected = computed(() => props.state === 'connected')
const busy = computed(
  () => props.state === 'connecting' || props.state === 'disconnecting',
)

const STATE_LABEL: Record<ConnectionState, string> = {
  disconnected: 'Disconnected',
  connecting: 'Connecting…',
  connected: 'Connected',
  disconnecting: 'Closing…',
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

    <span class="status" :class="state">
      <span class="dot" />
      {{ STATE_LABEL[state] }}
    </span>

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
      title="The browser must show its own picker — a device path like /dev/ttyS1 cannot be opened directly"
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

    <button
      v-if="!connected"
      class="primary connect"
      :disabled="busy || !supported"
      @click="emit('connect')"
    >
      Connect
    </button>
    <button v-else class="danger connect" :disabled="busy" @click="emit('disconnect')">
      Disconnect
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
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--fg-dim);
  padding: 0 6px 0 2px;
  min-width: 108px;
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
.status.disconnecting .dot {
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

.connect {
  margin-left: auto;
  min-width: 96px;
  justify-content: center;
}
</style>
