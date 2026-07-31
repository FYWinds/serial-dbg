<script setup lang="ts">
import { computed } from 'vue'
import type { ExportFormat } from '../log/export'
import type { SyncMode, SyncState } from '../sync/rustpad'

const props = defineProps<{
  state: SyncState
  mode: SyncMode | null
  detail: string
  pageUrl: string | null
  urlError: string | null
  lastPush: { chars: number; at: number; truncated: boolean; droppedLines: number } | null
  lastPull: { chars: number; lines: number; at: number } | null
  visibleCount: number
  totalCount: number
}>()

const emit = defineEmits<{ push: []; pull: []; stop: [] }>()

const url = defineModel<string>('url', { required: true })
const format = defineModel<ExportFormat>('format', { required: true })
const scope = defineModel<'visible' | 'all'>('scope', { required: true })
const continuous = defineModel<boolean>('continuous', { required: true })

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'text', label: 'Text' },
  { id: 'json', label: 'JSON' },
  { id: 'csv', label: 'CSV' },
  { id: 'raw', label: 'Raw' },
]

const busy = computed(() => props.state === 'connecting')
const active = computed(() => props.state === 'connected' || props.state === 'connecting')

const lineCount = computed(() =>
  scope.value === 'all' ? props.totalCount : props.visibleCount,
)

const pushedAt = computed(() => {
  if (!props.lastPush) return ''
  const d = new Date(props.lastPush.at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
})

const pulledAt = computed(() => {
  if (!props.lastPull) return ''
  const d = new Date(props.lastPull.at)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
})
</script>

<template>
  <details class="sync-menu">
    <summary :class="state">
      <span class="dot" />
      Sync ▾
    </summary>

    <div class="panel" @click.stop>
      <label class="row">
        <span class="label">Rustpad URL</span>
        <input
          v-model="url"
          type="url"
          spellcheck="false"
          placeholder="https://pad.example.com/#my-log"
          :class="{ invalid: urlError }"
          @keydown.enter.prevent="emit('push')"
        />
      </label>
      <p v-if="urlError" class="error">{{ urlError }}</p>
      <p v-else class="hint">
        Paste the document URL. Without a <code>#id</code> one is generated.
      </p>

      <div class="row split">
        <label class="field">
          <span class="label">Format</span>
          <select v-model="format">
            <option v-for="f in FORMATS" :key="f.id" :value="f.id">{{ f.label }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">Scope</span>
          <select v-model="scope">
            <option value="visible">Filtered ({{ visibleCount }})</option>
            <option value="all">All ({{ totalCount }})</option>
          </select>
        </label>
      </div>

      <label class="toggle">
        <input v-model="continuous" type="checkbox" :disabled="active" />
        <span>
          Keep syncing
          <em>off runs once; on stays connected until Stop</em>
        </span>
      </label>

      <p class="hint">
        Push rejects remote edits; pull never uploads local changes.
      </p>

      <div class="actions">
        <button
          :class="{ primary: mode === 'push' }"
          :disabled="busy || !url"
          @click="emit('push')"
        >
          {{
            mode === 'push'
              ? continuous
                ? 'Pushing'
                : 'Pushing once'
              : continuous
                ? 'Start pushing'
                : 'Push once'
          }}
          <span class="n">{{ lineCount }} line{{ lineCount === 1 ? '' : 's' }}</span>
        </button>
        <button
          :class="{ primary: mode === 'pull' }"
          :disabled="busy || !url"
          @click="emit('pull')"
        >
          {{
            mode === 'pull'
              ? continuous
                ? 'Pulling'
                : 'Pulling once'
              : continuous
                ? 'Start pulling'
                : 'Pull once'
          }}
        </button>
        <button class="stop" :disabled="!active" @click="emit('stop')">Stop</button>
      </div>

      <p v-if="detail" class="status" :class="state">{{ detail }}</p>

      <p v-if="lastPush" class="status ok">
        Pushed {{ lastPush.chars.toLocaleString() }} chars at {{ pushedAt }}
        <template v-if="lastPush.truncated">
          — oldest {{ lastPush.droppedLines.toLocaleString() }} lines trimmed to fit
        </template>
      </p>

      <p v-if="lastPull" class="status ok">
        Pulled {{ lastPull.chars.toLocaleString() }} chars / {{ lastPull.lines.toLocaleString() }}
        line{{ lastPull.lines === 1 ? '' : 's' }} at {{ pulledAt }}
      </p>

      <a v-if="pageUrl" class="open" :href="pageUrl" target="_blank" rel="noopener noreferrer">
        Open document ↗
      </a>
    </div>
  </details>
</template>

<style scoped>
.sync-menu {
  position: relative;
}

summary {
  list-style: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--fg);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  padding: 4px 10px;
  white-space: nowrap;
}

summary::-webkit-details-marker {
  display: none;
}

summary:hover {
  background: #2a303a;
  border-color: #4a5462;
}

summary .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--off);
  flex: none;
}

summary.connected {
  border-color: var(--ok);
}

summary.connected .dot {
  background: var(--ok);
  box-shadow: 0 0 6px var(--ok);
}

summary.connecting .dot {
  background: var(--level-warn);
  animation: pulse 0.9s ease-in-out infinite;
}

summary.error {
  border-color: var(--danger);
}

summary.error .dot {
  background: var(--danger);
}

@keyframes pulse {
  50% {
    opacity: 0.25;
  }
}

.panel {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  width: 340px;
  padding: 10px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 50%);
  cursor: default;
}

.row {
  display: block;
  margin-bottom: 4px;
}

.row.split {
  display: flex;
  gap: 8px;
  margin: 8px 0;
}

.field {
  flex: 1;
  min-width: 0;
}

.label {
  display: block;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--fg-faint);
  margin-bottom: 3px;
}

.panel input[type='url'],
.panel select {
  width: 100%;
  font-size: 12px;
}

.panel input[type='url'] {
  font-family: var(--mono);
}

.panel input.invalid {
  border-color: var(--danger);
}

.hint,
.error {
  margin: 0 0 6px;
  font-size: 11px;
  line-height: 1.4;
  color: var(--fg-faint);
}

.hint code {
  font-family: var(--mono);
  background: var(--bg-input);
  padding: 0 3px;
  border-radius: 2px;
}

.error {
  color: var(--danger);
}


.toggle {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 12px;
  cursor: pointer;
  margin-bottom: 8px;
}

.toggle input {
  accent-color: var(--accent);
  margin-top: 2px;
  cursor: pointer;
}

.toggle input:disabled {
  cursor: not-allowed;
}

.toggle em {
  display: block;
  font-style: normal;
  font-size: 11px;
  color: var(--fg-faint);
}

.actions {
  display: flex;
  gap: 6px;
}

.actions button {
  flex: 1;
  justify-content: center;
}

.actions .n {
  font-family: var(--mono);
  font-size: 10px;
  opacity: 0.75;
  margin-left: 5px;
}

.status {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.4;
  color: var(--fg-dim);
}

.status.error {
  color: var(--danger);
}

.status.ok {
  color: var(--ok);
}

.open {
  display: inline-block;
  margin-top: 8px;
  font-size: 11px;
  color: var(--accent);
  font-family: var(--mono);
  word-break: break-all;
}
</style>
