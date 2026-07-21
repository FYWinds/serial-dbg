<script setup lang="ts">
import type { InputSignals, OutputSignals } from '../types'

defineProps<{
  output: OutputSignals
  input: InputSignals
  connected: boolean
}>()

const emit = defineEmits<{
  toggle: [line: 'dataTerminalReady' | 'requestToSend']
  break: []
}>()

const INPUT_LINES: { key: keyof InputSignals; label: string; title: string }[] = [
  { key: 'clearToSend', label: 'CTS', title: 'Clear To Send' },
  { key: 'dataSetReady', label: 'DSR', title: 'Data Set Ready' },
  { key: 'dataCarrierDetect', label: 'DCD', title: 'Data Carrier Detect' },
  { key: 'ringIndicator', label: 'RI', title: 'Ring Indicator' },
]
</script>

<template>
  <div class="signals">
    <span class="label" title="Outgoing control lines — asserted when the port opens">
      OUT
    </span>
    <button
      class="line out"
      :class="{ on: output.dataTerminalReady }"
      title="Data Terminal Ready — this is the line gtkterm asserts on 'port open'"
      @click="emit('toggle', 'dataTerminalReady')"
    >
      DTR
    </button>
    <button
      class="line out"
      :class="{ on: output.requestToSend }"
      title="Request To Send"
      @click="emit('toggle', 'requestToSend')"
    >
      RTS
    </button>
    <button
      class="line brk"
      :disabled="!connected"
      title="Send a break condition (TX held low for 250ms)"
      @click="emit('break')"
    >
      BRK
    </button>

    <span class="sep" />

    <span class="label" title="Incoming control lines, polled twice a second">IN</span>
    <span
      v-for="l in INPUT_LINES"
      :key="l.key"
      class="line in"
      :class="{ on: connected && input[l.key] }"
      :title="l.title"
    >
      {{ l.label }}
    </span>
  </div>
</template>

<style scoped>
.signals {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 2px 6px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
}

.label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--fg-faint);
  margin-right: 2px;
}

.line {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.3px;
  padding: 2px 5px;
  border-radius: 3px;
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--off);
}

.line.on {
  color: #0e1116;
  background: var(--ok);
  border-color: var(--ok);
}

.line.out {
  cursor: pointer;
}

.line.out:hover {
  border-color: var(--fg-faint);
}

.line.in {
  cursor: default;
  /* Read-only indicators, so no hover affordance. */
  opacity: 0.9;
}

.line.brk:hover:not(:disabled) {
  color: var(--danger);
  border-color: var(--danger);
  background: transparent;
}

.sep {
  width: 1px;
  height: 14px;
  background: var(--border-strong);
  margin: 0 4px;
}
</style>
