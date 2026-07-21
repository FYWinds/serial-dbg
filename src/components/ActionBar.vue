<script setup lang="ts">
import { ref } from 'vue'
import type { ExportFormat } from '../log/export'

const props = defineProps<{
  visibleCount: number
  totalCount: number
  showTime: boolean
  showLevel: boolean
}>()

const emit = defineEmits<{
  clear: []
  copy: [scope: 'visible' | 'all']
  download: [format: ExportFormat, scope: 'visible' | 'all']
  'update:showTime': [value: boolean]
  'update:showLevel': [value: boolean]
}>()

/** Transient "Copied!" confirmation on the button itself. */
const copied = ref(false)
let copiedTimer: number | null = null

function copy(scope: 'visible' | 'all'): void {
  emit('copy', scope)
  copied.value = true
  if (copiedTimer !== null) clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => (copied.value = false), 1400)
  closeMenus()
}

function download(format: ExportFormat, scope: 'visible' | 'all'): void {
  emit('download', format, scope)
  closeMenus()
}

/** details elements do not close themselves when an item inside is clicked. */
function closeMenus(): void {
  document
    .querySelectorAll<HTMLDetailsElement>('.action-bar details[open]')
    .forEach((d) => (d.open = false))
}

const filtered = () => props.visibleCount !== props.totalCount
</script>

<template>
  <div class="action-bar">
    <label class="toggle" title="Show receive timestamps">
      <input
        type="checkbox"
        :checked="showTime"
        @change="emit('update:showTime', ($event.target as HTMLInputElement).checked)"
      />
      Time
    </label>
    <label class="toggle" title="Show the detected level column">
      <input
        type="checkbox"
        :checked="showLevel"
        @change="emit('update:showLevel', ($event.target as HTMLInputElement).checked)"
      />
      Level
    </label>

    <span class="sep" />

    <details class="menu">
      <summary :class="{ done: copied }">
        {{ copied ? '✓ Copied' : 'Copy' }} ▾
      </summary>
      <ul>
        <li>
          <button @click="copy('visible')">
            Copy filtered <span class="n">{{ visibleCount }}</span>
          </button>
        </li>
        <li>
          <button @click="copy('all')">
            Copy all <span class="n">{{ totalCount }}</span>
          </button>
        </li>
      </ul>
    </details>

    <details class="menu">
      <summary>Download ▾</summary>
      <ul>
        <li class="head">{{ filtered() ? 'Filtered' : 'All' }} — {{ visibleCount }} lines</li>
        <li><button @click="download('text', 'visible')">Text (.log)</button></li>
        <li><button @click="download('json', 'visible')">JSON — with parsed fields</button></li>
        <li><button @click="download('csv', 'visible')">CSV</button></li>
        <li><button @click="download('raw', 'visible')">Raw — keeps ANSI escapes</button></li>
        <template v-if="filtered()">
          <li class="head">All — {{ totalCount }} lines</li>
          <li><button @click="download('text', 'all')">Text (.log)</button></li>
          <li><button @click="download('json', 'all')">JSON</button></li>
        </template>
      </ul>
    </details>

    <button class="danger" :disabled="!totalCount" @click="emit('clear')">
      Clear
    </button>
  </div>
</template>

<style scoped>
.action-bar {
  display: flex;
  align-items: center;
  gap: 6px;
}

.toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--fg-dim);
  cursor: pointer;
  white-space: nowrap;
}

.toggle input {
  accent-color: var(--accent);
  cursor: pointer;
}

.sep {
  width: 1px;
  height: 18px;
  background: var(--border-strong);
  margin: 0 2px;
}

.menu {
  position: relative;
}

.menu summary {
  list-style: none;
  cursor: pointer;
  font-size: 13px;
  color: var(--fg);
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  padding: 4px 10px;
  white-space: nowrap;
}

.menu summary::-webkit-details-marker {
  display: none;
}

.menu summary:hover {
  background: #2a303a;
  border-color: #4a5462;
}

.menu summary.done {
  color: var(--ok);
  border-color: var(--ok);
}

.menu ul {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 20;
  min-width: 220px;
  margin: 0;
  padding: 4px;
  list-style: none;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 50%);
}

.menu li.head {
  padding: 5px 8px 3px;
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--fg-faint);
}

.menu li button {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  text-align: left;
  background: none;
  border: none;
  border-radius: 4px;
  padding: 5px 8px;
  font-size: 12px;
}

.menu li button:hover {
  background: var(--accent-dim);
}

.n {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-faint);
}

.menu li button:hover .n {
  color: #dbe6f5;
}
</style>
