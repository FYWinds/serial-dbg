<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { LogEntry } from '../types'

const props = defineProps<{
  entry: LogEntry
  /** Which key/value pairs are already active filters. */
  activeFilters: Map<string, Set<string>>
}>()

const emit = defineEmits<{
  close: []
  'filter-field': [key: string, value: string]
  copy: [text: string]
}>()

const copied = ref(false)
const prettyJson = ref(true)
let copyTimer: number | null = null

const fields = computed(() => Object.entries(props.entry.fields))

const formattedJson = computed<string | null>(() => {
  const trimmed = props.entry.text.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return JSON.stringify(parsed, null, 2)
    }
  } catch {
    /* Not valid JSON. */
  }
  return null
})

const displayBody = computed(() =>
  formattedJson.value && prettyJson.value ? formattedJson.value : props.entry.text,
)

const timestamp = computed(() => {
  const d = new Date(props.entry.ts)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ` +
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
  )
})

function isActive(key: string, value: string): boolean {
  return props.activeFilters.get(key)?.has(value) ?? false
}

function handleCopy(): void {
  emit('copy', displayBody.value)
  copied.value = true
  if (copyTimer !== null) clearTimeout(copyTimer)
  copyTimer = window.setTimeout(() => (copied.value = false), 1400)
}

onBeforeUnmount(() => {
  if (copyTimer !== null) clearTimeout(copyTimer)
})
</script>

<template>
  <section class="detail" aria-label="Selected log line detail">
    <header>
      <span class="badge" :class="`lvl-${entry.level}`">{{ entry.level }}</span>
      <span class="badge src">{{ entry.source.toUpperCase() }}</span>
      <span class="ts">{{ timestamp }}</span>
      <span class="sep" />
      <span class="count">
        {{ fields.length }} extracted field{{ fields.length === 1 ? '' : 's' }}
      </span>

      <div class="header-actions">
        <button
          v-if="formattedJson"
          type="button"
          class="mini-btn"
          :class="{ on: prettyJson }"
          :aria-pressed="prettyJson"
          title="Toggle formatted JSON"
          @click="prettyJson = !prettyJson"
        >
          JSON
        </button>
        <button type="button" class="mini-btn" :class="{ done: copied }" @click="handleCopy">
          <svg
            v-if="copied"
            class="ic"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
          >
            <path d="m3.5 8.5 3 3 6-6.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <svg
            v-else
            class="ic"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.5" />
            <path d="M10.5 5.5V4A1.5 1.5 0 0 0 9 2.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
          </svg>
          {{ copied ? 'Copied' : 'Copy line' }}
        </button>
        <button
          type="button"
          class="icon-btn close"
          aria-label="Close detail drawer"
          title="Close (Esc)"
          @click="emit('close')"
        >
          <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </header>

    <div class="body">
      <pre class="raw">{{ displayBody }}</pre>

      <div v-if="fields.length" class="chips">
        <button
          v-for="[key, value] in fields"
          :key="key"
          type="button"
          class="chip"
          :class="{ on: isActive(key, value) }"
          :aria-pressed="isActive(key, value)"
          :title="`Click to toggle filter ${key} = ${value}`"
          @click="emit('filter-field', key, value)"
        >
          <span class="k">{{ key }}</span>
          <span class="eq">=</span>
          <span class="v">{{ value }}</span>
        </button>
      </div>
      <p v-else class="none">No key/value pairs detected on this line.</p>
    </div>
  </section>
</template>

<style scoped>
.detail {
  flex: none;
  max-height: 36vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  border-top: 1px solid var(--border-strong);
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border);
}

.badge {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  padding: 2px 7px;
  border-radius: 5px;
  background: color-mix(in srgb, currentColor 14%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
}

.badge.src {
  color: var(--fg-dim);
  background: var(--bg-input);
  border-color: var(--border-strong);
}

.lvl-trace { color: var(--level-trace); }
.lvl-debug { color: var(--level-debug); }
.lvl-info { color: var(--level-info); }
.lvl-notice { color: var(--level-notice); }
.lvl-warn { color: var(--level-warn); }
.lvl-error { color: var(--level-error); }
.lvl-fatal { color: var(--level-fatal); }
.lvl-unknown { color: var(--fg-dim); }

.ts {
  font-family: var(--mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--fg-dim);
}

.sep {
  width: 1px;
  height: 12px;
  background: var(--border-strong);
}

.count {
  font-size: 11.5px;
  color: var(--fg-dim);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.ic {
  width: 13px;
  height: 13px;
}

.mini-btn {
  height: 26px;
  padding: 0 9px;
  font-size: 11.5px;
}

.mini-btn.on,
.mini-btn.on:hover {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-dim);
}

.mini-btn.done {
  color: var(--ok);
  border-color: color-mix(in srgb, var(--ok) 45%, transparent);
  background: var(--ok-dim);
}

.close {
  width: 26px;
  height: 26px;
  border-color: transparent;
  background: transparent;
}

.close:hover:not(:disabled) {
  border-color: transparent;
  background: var(--bg-hover);
}

.body {
  overflow-y: auto;
  padding: 10px 12px 12px;
}

.raw {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 7px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.5;
  color: var(--fg);
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  line-height: 1;
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 500;
  padding: 0 9px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  max-width: 360px;
}

.chip:hover {
  border-color: var(--accent-border);
  background: var(--bg-hover);
}

.chip.on,
.chip.on:hover {
  border-color: var(--accent);
  background: var(--accent-dim);
}

.chip .k {
  color: var(--tok-key);
}

.chip.on .k,
.chip.on .v {
  color: var(--accent);
}

.chip .eq {
  color: var(--fg-dim);
}

.chip .v {
  color: var(--tok-string);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.none {
  margin: 0;
  font-size: 12px;
  color: var(--fg-dim);
}
</style>
