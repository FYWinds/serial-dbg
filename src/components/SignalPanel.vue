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
    <span class="group-label" title="Outgoing control lines — asserted when the port opens">
      OUT
    </span>
    <button
      type="button"
      class="line out"
      :class="{ on: output.dataTerminalReady }"
      :aria-pressed="output.dataTerminalReady"
      title="Data Terminal Ready — asserted on port open"
      @click="emit('toggle', 'dataTerminalReady')"
    >
      <span class="led" />
      DTR
    </button>
    <button
      type="button"
      class="line out"
      :class="{ on: output.requestToSend }"
      :aria-pressed="output.requestToSend"
      title="Request To Send"
      @click="emit('toggle', 'requestToSend')"
    >
      <span class="led" />
      RTS
    </button>
    <button
      type="button"
      class="line brk"
      :disabled="!connected"
      title="Send a 250ms break condition (TX held low)"
      @click="emit('break')"
    >
      BRK
    </button>

    <span class="sep" />

    <span class="group-label" title="Incoming control lines, polled twice a second">IN</span>
    <span
      v-for="l in INPUT_LINES"
      :key="l.key"
      class="line in"
      :class="{ on: connected && input[l.key] }"
      :title="l.title"
    >
      <span class="led" />
      {{ l.label }}
    </span>
  </div>
</template>

<style scoped>
.signals {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 30px;
  padding: 0 5px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
}

.group-label {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--fg-faint);
  margin-right: 2px;
  user-select: none;
}

.line {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 20px;
  line-height: 1;
  padding: 0 4px;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.01em;
  border-radius: 4px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--fg-dim);
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease;
}

.led {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--off);
  flex: none;
  transition:
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}

.line.on {
  color: var(--ok);
  background: var(--ok-dim);
  border-color: color-mix(in srgb, var(--ok) 38%, transparent);
}

.line.on .led {
  background: var(--ok);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ok) 24%, transparent);
}

.line.out {
  cursor: pointer;
}

.line.out:hover {
  border-color: var(--border-hover);
  color: var(--fg);
}

.line.out.on:hover {
  color: var(--ok);
  border-color: var(--ok);
}

.line.in {
  cursor: default;
  background: transparent;
}

.line.in.on {
  background: var(--ok-dim);
}

.line.brk {
  padding: 0 5px;
}

.line.brk:hover:not(:disabled) {
  color: var(--danger-fg);
  border-color: var(--danger-border);
  background: var(--danger-bg);
}

.sep {
  width: 1px;
  height: 14px;
  background: var(--border-strong);
  margin: 0 3px;
}

@media (max-width: 1280px) {
  .group-label {
    display: none;
  }
}
</style>
