<script setup lang="ts">
import { computed } from 'vue'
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

const fields = computed(() => Object.entries(props.entry.fields))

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
</script>

<template>
  <section class="detail">
    <header>
      <span class="badge" :class="`lvl-${entry.level}`">{{ entry.level }}</span>
      <span class="badge src">{{ entry.source.toUpperCase() }}</span>
      <span class="ts">{{ timestamp }}</span>
      <span class="count">
        {{ fields.length }} extracted field{{ fields.length === 1 ? '' : 's' }}
      </span>
      <button class="link" @click="emit('copy', entry.text)">Copy line</button>
      <button class="close" title="Close (Esc)" @click="emit('close')">✕</button>
    </header>

    <div class="body">
      <p class="raw">{{ entry.text }}</p>

      <div v-if="fields.length" class="chips">
        <button
          v-for="[key, value] in fields"
          :key="key"
          class="chip"
          :class="{ on: isActive(key, value) }"
          :title="`Filter on ${key} = ${value}`"
          @click="emit('filter-field', key, value)"
        >
          <span class="k">{{ key }}</span>
          <span class="eq">=</span>
          <span class="v">{{ value }}</span>
        </button>
      </div>
      <p v-else class="none">
        No key/value pairs detected on this line.
      </p>
    </div>
  </section>
</template>

<style scoped>
.detail {
  flex: none;
  max-height: 30vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  border-top: 1px solid var(--border-strong);
}

header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--border);
}

.badge {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  padding: 1px 6px;
  border-radius: 3px;
  border: 1px solid currentColor;
}

.badge.src {
  color: var(--fg-faint);
}

.lvl-trace { color: var(--level-trace); }
.lvl-debug { color: var(--level-debug); }
.lvl-info { color: var(--level-info); }
.lvl-notice { color: var(--level-notice); }
.lvl-warn { color: var(--level-warn); }
.lvl-error { color: var(--level-error); }
.lvl-fatal { color: var(--level-fatal); }
.lvl-unknown { color: var(--fg-faint); }

.ts {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-dim);
}

.count {
  font-size: 11px;
  color: var(--fg-faint);
}

.link {
  margin-left: auto;
  background: none;
  border: none;
  color: var(--accent);
  font-size: 12px;
  padding: 0;
}

.link:hover {
  text-decoration: underline;
  background: none;
}

.close {
  background: none;
  border: none;
  color: var(--fg-faint);
  padding: 0 2px;
}

.close:hover {
  color: var(--fg);
  background: none;
}

.body {
  overflow-y: auto;
  padding: 8px 10px;
}

.raw {
  margin: 0 0 8px;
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
  gap: 4px;
}

.chip {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  font-family: var(--mono);
  font-size: 11px;
  padding: 2px 7px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  max-width: 340px;
}

.chip.on {
  border-color: var(--accent);
  background: var(--accent-dim);
}

.chip .k {
  color: var(--tok-key);
}

.chip.on .k,
.chip.on .v {
  color: #fff;
}

.chip .eq {
  color: var(--fg-faint);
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
  color: var(--fg-faint);
}
</style>
