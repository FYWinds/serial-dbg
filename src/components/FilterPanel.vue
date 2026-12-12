<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LogStore } from '../log/store'
import { LOG_LEVELS, type LogLevel, type LogSource } from '../types'
import { ALT_KEY } from '../utils/platform'

const props = defineProps<{ store: LogStore }>()

const keyFilter = ref('')
const keyInput = ref<HTMLInputElement | null>(null)
/** Explicit open/closed state; unset keys fall back to "first few are open". */
const expanded = ref<Record<string, boolean>>({})

const SOURCES: { id: LogSource; label: string; title: string }[] = [
  { id: 'rx', label: 'RX', title: 'Lines received from the device' },
  { id: 'tx', label: 'TX', title: 'Lines we transmitted' },
  { id: 'sys', label: 'SYS', title: 'Local status messages' },
]

const FACET_VALUE_LIMIT = 40

const maxLevelCount = computed(() =>
  Math.max(1, ...LOG_LEVELS.map((l) => props.store.levelCounts[l])),
)

function levelShare(level: LogLevel): string {
  const count = props.store.levelCounts[level]
  if (!count) return '0%'
  return `${Math.max(6, Math.round((count / maxLevelCount.value) * 100))}%`
}

const visibleFacets = computed(() => {
  const q = keyFilter.value.trim().toLocaleLowerCase()

  return props.store.facets.value.flatMap((facet) => {
    let matchingValues = facet.values
    if (q) {
      const valueMatches = facet.values.filter((value) =>
        value.value.toLocaleLowerCase().includes(q),
      )
      if (valueMatches.length) {
        matchingValues = valueMatches
      } else if (!facet.key.toLocaleLowerCase().includes(q)) {
        return []
      }
    }

    // Keep selected values reachable outside a search even when they fall
    // beyond the normal display cap. Filtering preserves alphabetical order.
    const values = matchingValues.filter(
      (value, index) => index < FACET_VALUE_LIMIT || (!q && value.selected),
    )
    return [{ ...facet, values, visibleDistinct: matchingValues.length }]
  })
})

function isOpen(key: string, index: number): boolean {
  return expanded.value[key] ?? (keyFilter.value.trim() ? true : index < 6)
}

function toggleOpen(key: string, index: number): void {
  expanded.value = { ...expanded.value, [key]: !isOpen(key, index) }
}

function selectedCount(key: string): number {
  return props.store.fieldFilters.value.get(key)?.size ?? 0
}

function levelActive(level: LogLevel): boolean {
  return props.store.enabledLevels.value.has(level)
}

/** Alt/⌥-click isolates a single level, matching the usual log-viewer idiom. */
function onLevelClick(level: LogLevel, e: MouseEvent): void {
  if (e.altKey) props.store.setOnlyLevel(level)
  else props.store.toggleLevel(level)
}

function onKeySearchKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    keyFilter.value = ''
    keyInput.value?.blur()
  }
}
</script>

<template>
  <aside class="filter-panel">
    <header class="panel-head">
      <div class="head-title">
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M2.5 3.5h11l-4.2 5v4l-2.6-1.3V8.5l-4.2-5Z" stroke-linejoin="round" />
        </svg>
        <span>Filters</span>
        <span v-if="store.activeFilterCount.value" class="active-pill">
          {{ store.activeFilterCount.value }}
        </span>
      </div>
      <button
        type="button"
        class="link"
        :disabled="!store.activeFilterCount.value"
        @click="store.resetFilters()"
      >
        Reset
      </button>
    </header>

    <section class="group">
      <h4>
        <span>Level</span>
        <span class="hint">{{ ALT_KEY }}-click to isolate</span>
      </h4>
      <div class="levels">
        <button
          v-for="level in LOG_LEVELS"
          :key="level"
          type="button"
          class="level-chip"
          :class="[`lvl-${level}`, { off: !levelActive(level), empty: !store.levelCounts[level] }]"
          :aria-pressed="levelActive(level)"
          @click="onLevelClick(level, $event)"
        >
          <span
            v-if="store.levelCounts[level] && levelActive(level)"
            class="bar"
            :style="{ width: levelShare(level) }"
          />
          <span class="dot" />
          <span class="name">{{ level }}</span>
          <span class="num">{{ store.levelCounts[level].toLocaleString() }}</span>
        </button>
      </div>
    </section>

    <section class="group">
      <h4>Source</h4>
      <div class="sources">
        <button
          v-for="s in SOURCES"
          :key="s.id"
          type="button"
          class="src-chip"
          :class="[`src-${s.id}`, { off: !store.enabledSources.value.has(s.id) }]"
          :aria-pressed="store.enabledSources.value.has(s.id)"
          :title="s.title"
          @click="store.toggleSource(s.id)"
        >
          <span class="src-dot" />
          {{ s.label }}
        </button>
      </div>
    </section>

    <section class="group grow">
      <h4>
        <span>Extracted keys</span>
        <span class="count-pill">{{ store.facets.value.length }}</span>
        <button
          v-if="store.fieldFilters.value.size"
          type="button"
          class="link"
          @click="store.clearFieldFilters()"
        >
          clear
        </button>
      </h4>

      <div class="key-search-wrap">
        <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="7.25" cy="7.25" r="4.25" />
          <path d="m10.6 10.6 2.9 2.9" stroke-linecap="round" />
        </svg>
        <input
          ref="keyInput"
          v-model="keyFilter"
          class="key-search"
          type="text"
          aria-label="Filter extracted keys or values"
          placeholder="Filter keys or values…"
          spellcheck="false"
          @keydown="onKeySearchKeydown"
        />
        <button
          v-if="keyFilter"
          type="button"
          class="clear-mini"
          aria-label="Clear facet filter"
          title="Clear facet filter (Esc)"
          @click="keyFilter = ''"
        >
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" stroke-linecap="round" />
          </svg>
        </button>
      </div>

      <div class="facets">
        <div v-if="!store.facets.value.length" class="placeholder">
          <p>
            Keys are extracted automatically as lines arrive —
            <code>key=value</code>, <code>key: value</code>, JSON objects, tags, and source locations.
          </p>
        </div>

        <p v-else-if="!visibleFacets.length" class="placeholder">
          No keys or values match <code>{{ keyFilter }}</code>.
        </p>

        <div v-for="(facet, index) in visibleFacets" :key="facet.key" class="facet">
          <button
            type="button"
            class="facet-head"
            :aria-expanded="isOpen(facet.key, index)"
            @click="toggleOpen(facet.key, index)"
          >
            <svg
              class="caret"
              :class="{ open: isOpen(facet.key, index) }"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
            >
              <path d="m6 4.5 4 3.5-4 3.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span class="facet-key">{{ facet.key }}</span>
            <span v-if="selectedCount(facet.key)" class="badge">
              {{ selectedCount(facet.key) }}
            </span>
            <span class="num">{{ facet.visibleDistinct }}</span>
          </button>

          <ul v-if="isOpen(facet.key, index)" class="values">
            <li v-for="v in facet.values" :key="v.value">
              <label :class="{ selected: v.selected }" :title="v.value">
                <input
                  type="checkbox"
                  :checked="v.selected"
                  @change="store.toggleFieldValue(facet.key, v.value)"
                />
                <span class="val">{{ v.value || '∅' }}</span>
                <span class="num">{{ v.count.toLocaleString() }}</span>
              </label>
            </li>
            <li v-if="facet.visibleDistinct > facet.values.length" class="more">
              +{{ facet.visibleDistinct - facet.values.length }} more — narrow the filter
            </li>
          </ul>
        </div>
      </div>
    </section>
  </aside>
</template>

<style scoped>
.filter-panel {
  width: 272px;
  flex: none;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  border-right: 1px solid var(--border);
  overflow: hidden;
}

.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border);
}

.head-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 11.5px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--fg-dim);
}

.head-title .ic {
  width: 13px;
  height: 13px;
  color: var(--fg-faint);
}

.active-pill {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--accent-dim);
  color: var(--accent);
}

.group {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
}

.group.grow {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-bottom: none;
  padding-bottom: 0;
}

h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 7px;
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--fg-dim);
}

.hint {
  margin-left: auto;
  font-weight: 400;
  font-size: 10.5px;
  text-transform: none;
  letter-spacing: 0;
  color: var(--fg-faint);
}

.count-pill {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 500;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  color: var(--fg-dim);
}

.link {
  margin-left: auto;
  height: auto;
  background: none;
  border: none;
  padding: 2px 4px;
  color: var(--accent);
  font-size: 11px;
  font-weight: 500;
  text-transform: none;
  letter-spacing: 0;
}

.link:hover:not(:disabled) {
  text-decoration: underline;
  background: none;
}

.levels {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.level-chip {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  height: 24px;
  background: transparent;
  border: 1px solid transparent;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 500;
  text-align: left;
}

.level-chip .bar {
  position: absolute;
  inset: 0 auto 0 0;
  background: currentColor;
  opacity: 0.1;
  pointer-events: none;
  transition: width 0.2s ease;
}

.level-chip:hover {
  background: var(--bg-hover);
  border-color: var(--border);
}

.level-chip .dot {
  position: relative;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
  background: currentColor;
}

.level-chip .name {
  position: relative;
  flex: 1;
  color: var(--fg);
  text-transform: capitalize;
  font-size: 11.5px;
}

.level-chip .num {
  position: relative;
}

.level-chip.empty {
  opacity: 0.56;
}

.level-chip.off {
  opacity: 0.42;
}

.level-chip.off .dot {
  background: transparent;
  box-shadow: inset 0 0 0 1.5px currentColor;
}

.lvl-trace { color: var(--level-trace); }
.lvl-debug { color: var(--level-debug); }
.lvl-info { color: var(--level-info); }
.lvl-notice { color: var(--level-notice); }
.lvl-warn { color: var(--level-warn); }
.lvl-error { color: var(--level-error); }
.lvl-fatal { color: var(--level-fatal); }
.lvl-unknown { color: var(--fg-dim); }

.num {
  font-family: var(--mono);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--fg-dim);
  flex: none;
}

.sources {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
}

.src-chip {
  height: 26px;
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 600;
  padding: 0;
  gap: 5px;
  background: var(--bg-input);
  border-color: var(--border-strong);
}

.src-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.src-rx .src-dot { background: var(--ok); }
.src-tx .src-dot { background: var(--accent); }
.src-sys .src-dot { background: var(--level-notice); }

.src-chip.off {
  opacity: 0.44;
  background: transparent;
}

.src-chip.off:hover {
  opacity: 0.78;
  background: var(--bg-hover);
}

.key-search-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 6px 0 8px;
  margin-bottom: 6px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.key-search-wrap:hover {
  border-color: var(--border-hover);
}

.key-search-wrap:focus-within {
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}

.key-search-wrap .ic {
  width: 12px;
  height: 12px;
  color: var(--fg-faint);
  flex: none;
}

.key-search {
  flex: 1;
  height: 26px;
  border: none;
  background: transparent;
  padding: 0;
  font-size: 11.5px;
}

.key-search:focus {
  box-shadow: none;
}

.clear-mini {
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--fg-faint);
}

.clear-mini svg {
  width: 11px;
  height: 11px;
}

.clear-mini:hover {
  background: var(--bg-hover);
  color: var(--fg);
}

.facets {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin: 0 -6px;
  padding: 2px 6px 12px;
}

.placeholder {
  padding: 10px;
  border-radius: 8px;
  background: var(--bg-input);
  border: 1px dashed var(--border-strong);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--fg-dim);
}

.placeholder p {
  margin: 0;
}

.placeholder code {
  font-family: var(--mono);
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  padding: 0 4px;
  border-radius: 4px;
  color: var(--fg);
}

.facet {
  margin-bottom: 3px;
}

.facet-head {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 5px;
  width: 100%;
  height: 25px;
  background: transparent;
  border: none;
  padding: 0 5px;
  border-radius: 5px;
  font-size: 12px;
  text-align: left;
}

.facet-head:hover {
  background: var(--bg-hover);
}

.caret {
  width: 12px;
  height: 12px;
  color: var(--fg-faint);
  flex: none;
  transition: transform 0.14s ease;
}

.caret.open {
  transform: rotate(90deg);
}

.facet-key {
  flex: 1;
  font-family: var(--mono);
  font-size: 11.5px;
  line-height: 1.4;
  font-weight: 500;
  color: var(--tok-key);
  overflow: hidden;
  text-overflow: ellipsis;
}

.badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  height: 16px;
  background: var(--accent-dim);
  border: 1px solid var(--accent-border);
  color: var(--accent);
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 600;
  padding: 0 5px;
  border-radius: 999px;
}

.values {
  list-style: none;
  margin: 2px 0 6px;
  padding: 0 0 0 12px;
}

.values label {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 5px;
  cursor: pointer;
  font-size: 11px;
  transition: background-color 0.12s ease;
}

.values label:hover {
  background: var(--bg-hover);
}

.values label.selected {
  background: var(--accent-dim);
}

.values label.selected .val {
  color: var(--fg);
  font-weight: 500;
}

.values input {
  width: 13px;
  height: 13px;
}

.val {
  flex: 1;
  font-family: var(--mono);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-dim);
}

.more {
  padding: 3px 6px;
  font-size: 10.5px;
  color: var(--fg-faint);
}
</style>
