<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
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
const openMenu = ref<'copy' | 'download' | null>(null)
const root = ref<HTMLElement | null>(null)
let copiedTimer: number | null = null

function toggleMenu(menu: 'copy' | 'download'): void {
  openMenu.value = openMenu.value === menu ? null : menu
}

function copy(scope: 'visible' | 'all'): void {
  emit('copy', scope)
  copied.value = true
  if (copiedTimer !== null) clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => (copied.value = false), 1400)
  openMenu.value = null
}

function download(format: ExportFormat, scope: 'visible' | 'all'): void {
  emit('download', format, scope)
  openMenu.value = null
}

function onDocPointerDown(e: MouseEvent): void {
  if (!openMenu.value) return
  if (root.value && !root.value.contains(e.target as Node)) {
    openMenu.value = null
  }
}

function onDocKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && openMenu.value) openMenu.value = null
}

onMounted(() => {
  document.addEventListener('mousedown', onDocPointerDown)
  document.addEventListener('keydown', onDocKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', onDocPointerDown)
  document.removeEventListener('keydown', onDocKeydown)
  if (copiedTimer !== null) clearTimeout(copiedTimer)
})

const filtered = () => props.visibleCount !== props.totalCount
</script>

<template>
  <div ref="root" class="action-bar">
    <div class="col-toggles" role="group" aria-label="Visible columns">
      <button
        type="button"
        class="col-btn"
        :class="{ on: showTime }"
        title="Show receive timestamps"
        @click="emit('update:showTime', !showTime)"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="8" cy="8" r="5.5" />
          <path d="M8 5v3.2l2 1.3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Time
      </button>
      <button
        type="button"
        class="col-btn"
        :class="{ on: showLevel }"
        title="Show detected level column"
        @click="emit('update:showLevel', !showLevel)"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M3 4.5h10M3 8h7M3 11.5h4.5" stroke-linecap="round" />
        </svg>
        Level
      </button>
    </div>

    <span class="sep" />

    <div class="menu">
      <button
        type="button"
        class="menu-trigger"
        :class="{ done: copied, open: openMenu === 'copy' }"
        @click="toggleMenu('copy')"
      >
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
        {{ copied ? 'Copied' : 'Copy' }}
        <svg class="chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      <ul v-if="openMenu === 'copy'" class="dropdown">
        <li>
          <button type="button" @click="copy('visible')">
            <span>Copy filtered</span>
            <span class="n">{{ visibleCount.toLocaleString() }}</span>
          </button>
        </li>
        <li>
          <button type="button" @click="copy('all')">
            <span>Copy all</span>
            <span class="n">{{ totalCount.toLocaleString() }}</span>
          </button>
        </li>
      </ul>
    </div>

    <div class="menu">
      <button
        type="button"
        class="menu-trigger"
        :class="{ open: openMenu === 'download' }"
        @click="toggleMenu('download')"
      >
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M8 2.5v7.5m0 0-2.8-2.8M8 10l2.8-2.8M3 12.5h10" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        Export
        <svg class="chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>

      <ul v-if="openMenu === 'download'" class="dropdown">
        <li class="head">
          {{ filtered() ? 'Filtered' : 'All' }} · {{ visibleCount.toLocaleString() }} lines
        </li>
        <li>
          <button type="button" @click="download('text', 'visible')">
            <span>Text</span><span class="ext">.log</span>
          </button>
        </li>
        <li>
          <button type="button" @click="download('json', 'visible')">
            <span>JSON (parsed fields)</span><span class="ext">.json</span>
          </button>
        </li>
        <li>
          <button type="button" @click="download('csv', 'visible')">
            <span>CSV table</span><span class="ext">.csv</span>
          </button>
        </li>
        <li>
          <button type="button" @click="download('raw', 'visible')">
            <span>Raw (ANSI preserved)</span><span class="ext">.raw</span>
          </button>
        </li>
        <template v-if="filtered()">
          <li class="divider" />
          <li class="head">All · {{ totalCount.toLocaleString() }} lines</li>
          <li>
            <button type="button" @click="download('text', 'all')">
              <span>All as Text</span><span class="ext">.log</span>
            </button>
          </li>
          <li>
            <button type="button" @click="download('json', 'all')">
              <span>All as JSON</span><span class="ext">.json</span>
            </button>
          </li>
        </template>
      </ul>
    </div>

    <button
      type="button"
      class="danger clear-btn"
      :disabled="!totalCount"
      title="Clear all log lines (⌘K / Ctrl+K)"
      @click="emit('clear')"
    >
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M3 4.5h10M6 4.5V3.2A.7.7 0 0 1 6.7 2.5h2.6a.7.7 0 0 1 .7.7v1.3M4.5 4.5l.6 8.3a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.3" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      Clear
    </button>
  </div>
</template>

<style scoped>
.action-bar {
  display: flex;
  align-items: center;
  gap: 5px;
}

.action-bar > button,
.menu-trigger {
  padding: 0 8px;
}

.ic {
  width: 13px;
  height: 13px;
  flex: none;
}

.chev {
  width: 11px;
  height: 11px;
  color: var(--fg-faint);
  transition: transform 0.14s ease;
}

.menu-trigger.open .chev {
  transform: rotate(180deg);
}

.col-toggles {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 7px;
  gap: 2px;
}

.col-btn {
  height: 24px;
  padding: 0 8px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--fg-faint);
  font-size: 11.5px;
}

.col-btn:hover {
  color: var(--fg);
  background: var(--bg-hover);
}

.col-btn.on {
  background: var(--bg-elevated);
  color: var(--fg);
  box-shadow: var(--shadow-sm), inset 0 0 0 1px var(--border-strong);
}

.sep {
  width: 1px;
  height: 18px;
  background: var(--border-strong);
  margin: 0 1px;
}

.menu {
  position: relative;
}

.menu-trigger.done {
  color: var(--ok);
  border-color: color-mix(in srgb, var(--ok) 45%, transparent);
  background: var(--ok-dim);
}

.dropdown {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 30;
  min-width: 224px;
  margin: 0;
  padding: 5px;
  list-style: none;
  background: var(--bg-popover);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: var(--shadow-popover);
  animation: pop-in 0.12s ease-out;
}

.dropdown li.head {
  padding: 5px 8px 4px;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--fg-faint);
}

.dropdown li.divider {
  height: 1px;
  background: var(--border);
  margin: 4px 2px;
}

.dropdown li button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 28px;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 6px;
  padding: 0 8px;
  font-size: 12px;
  font-weight: 400;
}

.dropdown li button:hover {
  background: var(--accent-dim);
  color: var(--fg);
}

.n,
.ext {
  font-family: var(--mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--fg-faint);
}

.dropdown li button:hover .n,
.dropdown li button:hover .ext {
  color: var(--accent);
}

@keyframes pop-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
