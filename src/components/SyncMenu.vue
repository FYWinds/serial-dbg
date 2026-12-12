<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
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

const open = ref(false)
const alignLeft = ref(false)
const root = ref<HTMLElement | null>(null)

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'text', label: 'Text (.log)' },
  { id: 'json', label: 'JSON' },
  { id: 'csv', label: 'CSV' },
  { id: 'raw', label: 'Raw (ANSI)' },
]

const busy = computed(() => props.state === 'connecting')
const active = computed(() => props.state === 'connected' || props.state === 'connecting')
const hasUrl = computed(() => Boolean(url.value.trim()))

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

function toggleOpen(): void {
  if (open.value) {
    open.value = false
    return
  }
  const rect = root.value?.getBoundingClientRect()
  alignLeft.value = rect ? rect.right < 368 : false
  open.value = true
}

function onUrlEnter(): void {
  if (!busy.value && hasUrl.value) emit('push')
}

function onDocPointerDown(e: PointerEvent): void {
  if (!open.value) return
  if (root.value && !root.value.contains(e.target as Node)) open.value = false
}

function onDocKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && open.value) {
    e.stopPropagation()
    open.value = false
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
  <div ref="root" class="sync-menu">
    <button
      type="button"
      class="sync-trigger"
      :class="[state, { open }]"
      :aria-expanded="open"
      aria-haspopup="dialog"
      title="Rustpad one-way sync"
      @click="toggleOpen"
    >
      <span class="dot" />
      <span>Sync</span>
      <svg class="chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="m4.5 6.5 3.5 3.5 3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <div
      v-if="open"
      class="panel"
      :class="{ 'align-left': alignLeft }"
      role="dialog"
      aria-label="Rustpad Sync"
      @click.stop
    >
      <div class="panel-header">
        <span class="panel-title">Rustpad Sync</span>
        <span class="state-badge" :class="state">{{ state }}</span>
      </div>

      <label class="row">
        <span class="label">Document URL</span>
        <input
          v-model="url"
          type="url"
          spellcheck="false"
          placeholder="https://pad.example.com/#my-log"
          :class="{ invalid: urlError }"
          @keydown.enter.prevent="onUrlEnter"
        />
      </label>
      <p v-if="urlError" class="error">{{ urlError }}</p>
      <p v-else class="hint">
        Paste any Rustpad URL. Omit <code>#id</code> to generate a new pad.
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

      <label class="toggle" :class="{ disabled: active }">
        <input v-model="continuous" type="checkbox" :disabled="active" />
        <span>
          <strong>Keep syncing</strong>
          <em>Off runs once; on stays connected until Stop</em>
        </span>
      </label>

      <p class="hint">
        Push overwrites remote edits; pull replaces the local log without uploading.
      </p>

      <div class="actions">
        <button
          type="button"
          :class="{ primary: mode === 'push' }"
          :disabled="busy || !hasUrl"
          @click="emit('push')"
        >
          {{
            mode === 'push'
              ? continuous
                ? 'Pushing'
                : 'Pushing…'
              : continuous
                ? 'Start push'
                : 'Push once'
          }}
          <span class="n">{{ lineCount }}</span>
        </button>
        <button
          type="button"
          :class="{ primary: mode === 'pull' }"
          :disabled="busy || !hasUrl"
          @click="emit('pull')"
        >
          {{
            mode === 'pull'
              ? continuous
                ? 'Pulling'
                : 'Pulling…'
              : continuous
                ? 'Start pull'
                : 'Pull once'
          }}
        </button>
        <button type="button" class="danger stop" :disabled="!active" @click="emit('stop')">
          Stop
        </button>
      </div>

      <p v-if="detail" class="status" :class="state">{{ detail }}</p>

      <p v-if="lastPush" class="status ok">
        Pushed {{ lastPush.chars.toLocaleString() }} chars at {{ pushedAt }}
        <template v-if="lastPush.truncated">
          — oldest {{ lastPush.droppedLines.toLocaleString() }} lines trimmed
        </template>
      </p>

      <p v-if="lastPull" class="status ok">
        Pulled {{ lastPull.chars.toLocaleString() }} chars / {{ lastPull.lines.toLocaleString() }}
        line{{ lastPull.lines === 1 ? '' : 's' }} at {{ pulledAt }}
      </p>

      <a v-if="pageUrl" class="open-doc" :href="pageUrl" target="_blank" rel="noopener noreferrer">
        Open document
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M6 3.5h6.5V10M12.5 3.5 6 10" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </a>
    </div>
  </div>
</template>

<style scoped>
.sync-menu {
  position: relative;
}

.sync-trigger {
  gap: 6px;
  padding: 0 8px;
}

.sync-trigger .dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--off);
  flex: none;
}

.sync-trigger .chev {
  width: 11px;
  height: 11px;
  color: var(--fg-dim);
  transition: transform 0.14s ease;
}

.sync-trigger.open {
  border-color: var(--accent-border);
  background: var(--bg-hover);
}

.sync-trigger.open .chev {
  transform: rotate(180deg);
}

.sync-trigger.connected {
  border-color: color-mix(in srgb, var(--ok) 45%, transparent);
  background: var(--ok-dim);
  color: var(--ok);
}

.sync-trigger.connected .dot {
  background: var(--ok);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ok) 22%, transparent);
}

.sync-trigger.connecting .dot {
  background: var(--level-warn);
  animation: pulse 0.9s ease-in-out infinite;
}

.sync-trigger.error {
  border-color: var(--danger-border);
  background: var(--danger-bg);
  color: var(--danger-fg);
}

.sync-trigger.error .dot {
  background: var(--danger);
}

.panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  width: 356px;
  max-width: calc(100vw - 24px);
  padding: 14px;
  background: var(--bg-popover);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: var(--shadow-popover);
  cursor: default;
  animation: pop-in 0.12s ease-out;
}

.panel.align-left {
  right: auto;
  left: 0;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--fg);
}

.state-badge {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--bg-input);
  color: var(--fg-dim);
  border: 1px solid var(--border-strong);
}

.state-badge.connected {
  color: var(--ok);
  background: var(--ok-dim);
  border-color: color-mix(in srgb, var(--ok) 35%, transparent);
}

.state-badge.connecting {
  color: var(--level-warn);
  background: var(--warn-dim);
  border-color: color-mix(in srgb, var(--level-warn) 38%, transparent);
}

.state-badge.error {
  color: var(--danger-fg);
  background: var(--danger-bg);
  border-color: var(--danger-border);
}

.row {
  display: block;
  margin-bottom: 5px;
}

.row.split {
  display: flex;
  gap: 8px;
  margin: 10px 0;
}

.field {
  flex: 1;
  min-width: 0;
}

.label {
  display: block;
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--fg-dim);
  margin-bottom: 4px;
}

.panel input[type='url'],
.panel select {
  width: 100%;
  font-size: 12px;
}

.panel input[type='url'] {
  font-family: var(--mono);
}

.panel input.invalid,
.panel input.invalid:focus {
  border-color: var(--danger);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 24%, transparent);
}

.hint,
.error {
  margin: 0 0 8px;
  font-size: 11px;
  line-height: 1.45;
  color: var(--fg-dim);
}

.hint code {
  font-family: var(--mono);
  background: var(--bg-input);
  border: 1px solid var(--border);
  padding: 0 4px;
  border-radius: 4px;
  color: var(--fg);
}

.error {
  color: var(--danger-fg);
}

.toggle {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  margin-bottom: 8px;
  border-radius: 7px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  font-size: 12px;
  cursor: pointer;
}

.toggle.disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.toggle input {
  width: 14px;
  height: 14px;
  margin: 2px 0 0;
}

.toggle.disabled input {
  opacity: 1;
}

.toggle strong {
  font-weight: 600;
  color: var(--fg);
}

.toggle em {
  display: block;
  font-style: normal;
  font-size: 11px;
  color: var(--fg-dim);
  margin-top: 1px;
}

.actions {
  display: flex;
  gap: 6px;
}

.actions button {
  flex: 1;
}

.actions .stop {
  flex: 0 0 auto;
  padding: 0 12px;
}

.actions .n {
  font-family: var(--mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  opacity: 0.8;
}

.status {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  font-size: 11px;
  line-height: 1.4;
  color: var(--fg-dim);
}

.status.error {
  background: var(--danger-bg);
  border-color: var(--danger-border);
  color: var(--danger-fg);
}

.status.ok {
  background: var(--ok-dim);
  border-color: color-mix(in srgb, var(--ok) 32%, transparent);
  color: var(--ok);
}

.open-doc {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 10px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--accent);
  text-decoration: none;
  border-radius: 4px;
}

.open-doc svg {
  width: 12px;
  height: 12px;
}

.open-doc:hover {
  text-decoration: underline;
}

.open-doc:focus-visible {
  outline: none;
  box-shadow: var(--accent-glow);
}
</style>
