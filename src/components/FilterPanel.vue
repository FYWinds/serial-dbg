<script setup lang="ts">
import { computed, ref } from 'vue'
import type { LogStore } from '../log/store'
import { LOG_LEVELS, type LogLevel, type LogSource } from '../types'

const props = defineProps<{ store: LogStore }>()

const keyFilter = ref('')
/** Explicit open/closed state; unset keys fall back to "first few are open". */
const expanded = ref<Record<string, boolean>>({})

const SOURCES: { id: LogSource; label: string; title: string }[] = [
  { id: 'rx', label: 'RX', title: 'Lines received from the device' },
  { id: 'tx', label: 'TX', title: 'Lines we transmitted' },
  { id: 'sys', label: 'SYS', title: 'Local status messages' },
]

const FACET_VALUE_LIMIT = 40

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
</script>

<template>
  <aside class="filter-panel">
    <header class="panel-head">
      <span>Filters</span>
      <button
        class="link"
        :disabled="!store.activeFilterCount.value"
        @click="store.resetFilters()"
      >
        Reset{{ store.activeFilterCount.value ? ` (${store.activeFilterCount.value})` : '' }}
      </button>
    </header>

    <section class="group">
      <h4>Level <span class="hint">⌥-click to isolate</span></h4>
      <div class="levels">
        <button
          v-for="level in LOG_LEVELS"
          :key="level"
          class="level-chip"
          :class="[`lvl-${level}`, { off: !levelActive(level) }]"
          :disabled="!store.levelCounts[level]"
          @click="onLevelClick(level, $event)"
        >
          <span class="dot" />
          <span class="name">{{ level }}</span>
          <span class="num">{{ store.levelCounts[level] }}</span>
        </button>
      </div>
    </section>

    <section class="group">
      <h4>Source</h4>
      <div class="sources">
        <button
          v-for="s in SOURCES"
          :key="s.id"
          class="src-chip"
          :class="{ off: !store.enabledSources.value.has(s.id) }"
          :title="s.title"
          @click="store.toggleSource(s.id)"
        >
          {{ s.label }}
        </button>
      </div>
    </section>

    <section class="group grow">
      <h4>
        Extracted keys
        <span class="hint">{{ store.facets.value.length }}</span>
        <button
          v-if="store.fieldFilters.value.size"
          class="link"
          @click="store.clearFieldFilters()"
        >
          clear
        </button>
      </h4>

      <input
        v-model="keyFilter"
        class="key-search"
        type="text"
        placeholder="Filter keys or values…"
        spellcheck="false"
      />

      <div class="facets">
        <p v-if="!store.facets.value.length" class="placeholder">
          Keys are detected automatically as lines arrive — <code>key=value</code>,
          <code>key: value</code>, JSON objects, tags and levels all get picked up.
        </p>

        <div v-for="(facet, index) in visibleFacets" :key="facet.key" class="facet">
          <button class="facet-head" @click="toggleOpen(facet.key, index)">
            <span class="caret">{{ isOpen(facet.key, index) ? '▾' : '▸' }}</span>
            <span class="facet-key">{{ facet.key }}</span>
            <span v-if="selectedCount(facet.key)" class="badge">
              {{ selectedCount(facet.key) }}
            </span>
            <span class="num">{{ facet.visibleDistinct }}</span>
          </button>

          <ul v-if="isOpen(facet.key, index)" class="values">
            <li v-for="v in facet.values" :key="v.value">
              <label :title="v.value">
                <input
                  type="checkbox"
                  :checked="v.selected"
                  @change="store.toggleFieldValue(facet.key, v.value)"
                />
                <span class="val">{{ v.value || '∅' }}</span>
                <span class="num">{{ v.count }}</span>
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
  width: 268px;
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
  padding: 8px 10px;
  font-weight: 600;
  font-size: 12px;
  letter-spacing: 0.4px;
  text-transform: uppercase;
  color: var(--fg-dim);
  border-bottom: 1px solid var(--border);
}

.group {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
}

.group.grow {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-bottom: none;
}

h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.4px;
  color: var(--fg-faint);
}

.hint {
  font-weight: 400;
  text-transform: none;
  letter-spacing: 0;
  color: var(--fg-faint);
  opacity: 0.75;
}

.link {
  margin-left: auto;
  background: none;
  border: none;
  padding: 0;
  color: var(--accent);
  font-size: 11px;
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
  display: flex;
  align-items: center;
  gap: 6px;
  background: none;
  border: none;
  padding: 2px 4px;
  border-radius: 3px;
  font-size: 12px;
  text-align: left;
}

.level-chip:hover:not(:disabled) {
  background: var(--bg-elevated);
}

.level-chip .dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex: none;
  background: currentColor;
}

.level-chip .name {
  flex: 1;
  color: var(--fg);
  text-transform: capitalize;
}

.level-chip.off {
  opacity: 0.4;
}

.level-chip.off .dot {
  background: transparent;
  box-shadow: inset 0 0 0 1px currentColor;
}

.lvl-trace { color: var(--level-trace); }
.lvl-debug { color: var(--level-debug); }
.lvl-info { color: var(--level-info); }
.lvl-notice { color: var(--level-notice); }
.lvl-warn { color: var(--level-warn); }
.lvl-error { color: var(--level-error); }
.lvl-fatal { color: var(--level-fatal); }
.lvl-unknown { color: var(--fg-faint); }

.num {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--fg-faint);
  flex: none;
}

.sources {
  display: flex;
  gap: 4px;
}

.src-chip {
  flex: 1;
  font-family: var(--mono);
  font-size: 11px;
  padding: 3px 0;
}

.src-chip.off {
  opacity: 0.4;
}

.key-search {
  width: 100%;
  margin-bottom: 6px;
  font-size: 12px;
  padding: 3px 6px;
}

.facets {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin: 0 -4px;
  padding: 0 4px;
}

.placeholder {
  margin: 4px 2px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--fg-faint);
}

.placeholder code {
  font-family: var(--mono);
  background: var(--bg-input);
  padding: 0 3px;
  border-radius: 2px;
}

.facet {
  margin-bottom: 2px;
}

.facet-head {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  background: none;
  border: none;
  padding: 3px 4px;
  border-radius: 3px;
  font-size: 12px;
  text-align: left;
}

.facet-head:hover {
  background: var(--bg-elevated);
}

.caret {
  color: var(--fg-faint);
  font-size: 9px;
  flex: none;
  width: 8px;
}

.facet-key {
  flex: 1;
  font-family: var(--mono);
  color: var(--tok-key);
  overflow: hidden;
  text-overflow: ellipsis;
}

.badge {
  flex: none;
  background: var(--accent-dim);
  color: #fff;
  font-size: 10px;
  padding: 0 4px;
  border-radius: 7px;
}

.values {
  list-style: none;
  margin: 0 0 4px;
  padding: 0 0 0 14px;
}

.values label {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 1px 4px;
  border-radius: 3px;
  cursor: pointer;
  font-size: 11px;
}

.values label:hover {
  background: var(--bg-elevated);
}

.values input {
  accent-color: var(--accent);
  flex: none;
  cursor: pointer;
}

.val {
  flex: 1;
  font-family: var(--mono);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--fg-dim);
}

.more {
  padding: 2px 4px;
  font-size: 10px;
  color: var(--fg-faint);
}
</style>
