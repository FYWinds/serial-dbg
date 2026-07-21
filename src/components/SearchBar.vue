<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { LogStore } from '../log/store'

const props = defineProps<{ store: LogStore }>()

const input = ref<HTMLInputElement | null>(null)
const draft = ref('')
const excludeDraft = ref('')

let debounce: number | null = null

// Typing re-scans every line, so hold off until the user pauses.
watch(draft, (value) => {
  if (debounce !== null) clearTimeout(debounce)
  debounce = window.setTimeout(() => {
    props.store.search.query = value
    props.store.activeMatchIndex.value = 0
  }, 120)
})

watch(excludeDraft, (value) => {
  if (debounce !== null) clearTimeout(debounce)
  debounce = window.setTimeout(() => {
    props.store.excludeQuery.value = value
  }, 120)
})

const matchCount = computed(() => props.store.matchIds.value.length)

const position = computed(() =>
  matchCount.value
    ? `${props.store.activeMatchIndex.value + 1}/${matchCount.value}`
    : props.store.search.query
      ? '0/0'
      : '',
)

/** A regex that does not parse yet should look wrong, not silently match all. */
const regexInvalid = computed(() => {
  if (!props.store.search.regex || !props.store.search.query) return false
  try {
    new RegExp(props.store.search.query)
    return false
  } catch {
    return true
  }
})

function step(delta: 1 | -1): void {
  props.store.stepMatch(delta)
}

function clear(): void {
  draft.value = ''
  props.store.search.query = ''
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    step(e.shiftKey ? -1 : 1)
  } else if (e.key === 'Escape') {
    clear()
    input.value?.blur()
  }
}

function onGlobalKey(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
    e.preventDefault()
    input.value?.focus()
    input.value?.select()
  }
}

onMounted(() => window.addEventListener('keydown', onGlobalKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  if (debounce !== null) clearTimeout(debounce)
})
</script>

<template>
  <div class="search-bar">
    <div class="field" :class="{ invalid: regexInvalid }">
      <span class="icon">⌕</span>
      <input
        ref="input"
        v-model="draft"
        type="text"
        placeholder="Search logs…  (⌘F / Ctrl+F)"
        spellcheck="false"
        @keydown="onKeydown"
      />
      <span v-if="position" class="count">{{ position }}</span>
      <button
        class="chip"
        :class="{ on: store.search.caseSensitive }"
        title="Match case"
        @click="store.search.caseSensitive = !store.search.caseSensitive"
      >
        Aa
      </button>
      <button
        class="chip"
        :class="{ on: store.search.wholeWord }"
        title="Whole word"
        @click="store.search.wholeWord = !store.search.wholeWord"
      >
        ab|
      </button>
      <button
        class="chip"
        :class="{ on: store.search.regex }"
        title="Regular expression"
        @click="store.search.regex = !store.search.regex"
      >
        .*
      </button>
    </div>

    <button :disabled="!matchCount" title="Previous match (Shift+Enter)" @click="step(-1)">
      ↑
    </button>
    <button :disabled="!matchCount" title="Next match (Enter)" @click="step(1)">
      ↓
    </button>

    <label class="toggle" title="Hide lines that do not match">
      <input v-model="store.search.filterMode" type="checkbox" />
      Only matches
    </label>

    <div class="field exclude">
      <span class="icon">∅</span>
      <input
        v-model="excludeDraft"
        type="text"
        placeholder="Exclude…"
        spellcheck="false"
      />
    </div>
  </div>
</template>

<style scoped>
.search-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  /* Chrome and padding come from the parent toolbar. */
  flex: 1;
  min-width: 420px;
}

.field {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 1;
  min-width: 160px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 4px;
  padding: 0 6px;
}

.field:focus-within {
  border-color: var(--accent);
}

.field.invalid {
  border-color: var(--danger);
}

.field.exclude {
  flex: 0 1 220px;
}

.field .icon {
  color: var(--fg-faint);
  font-size: 14px;
  flex: none;
}

.field input {
  flex: 1;
  border: none;
  background: none;
  padding: 5px 2px;
  min-width: 40px;
}

.field input:focus {
  outline: none;
}

.count {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--fg-dim);
  padding: 0 4px;
}

.chip {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  padding: 2px 5px;
  background: transparent;
  border: 1px solid transparent;
  color: var(--fg-faint);
  border-radius: 3px;
}

.chip:hover:not(:disabled) {
  background: #2a303a;
  border-color: transparent;
  color: var(--fg);
}

.chip.on {
  background: var(--accent-dim);
  color: #fff;
}

.toggle {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--fg-dim);
  white-space: nowrap;
  cursor: pointer;
}

.toggle input {
  accent-color: var(--accent);
  cursor: pointer;
}
</style>
