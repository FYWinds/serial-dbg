<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { LogStore } from '../log/store'
import { MOD_KEY } from '../utils/platform'

const props = defineProps<{ store: LogStore }>()

const input = ref<HTMLInputElement | null>(null)
const excludeInput = ref<HTMLInputElement | null>(null)
const draft = ref(props.store.search.query)
const excludeDraft = ref(props.store.excludeQuery.value)

let searchDebounce: number | null = null
let excludeDebounce: number | null = null

function cancelSearchDebounce(): void {
  if (searchDebounce !== null) {
    clearTimeout(searchDebounce)
    searchDebounce = null
  }
}

function cancelExcludeDebounce(): void {
  if (excludeDebounce !== null) {
    clearTimeout(excludeDebounce)
    excludeDebounce = null
  }
}

// Typing re-scans every line, so hold off until the user pauses.
watch(draft, (value) => {
  cancelSearchDebounce()
  if (value === props.store.search.query) return
  searchDebounce = window.setTimeout(() => {
    searchDebounce = null
    props.store.search.query = value
    props.store.activeMatchIndex.value = 0
  }, 120)
})

watch(excludeDraft, (value) => {
  cancelExcludeDebounce()
  if (value === props.store.excludeQuery.value) return
  excludeDebounce = window.setTimeout(() => {
    excludeDebounce = null
    props.store.excludeQuery.value = value
  }, 120)
})

// Keep local inputs in sync when filters are reset externally.
watch(
  () => props.store.search.query,
  (value) => {
    cancelSearchDebounce()
    if (draft.value !== value) draft.value = value
  },
)

watch(
  () => props.store.excludeQuery.value,
  (value) => {
    cancelExcludeDebounce()
    if (excludeDraft.value !== value) excludeDraft.value = value
  },
)

const matchCount = computed(() => props.store.matchIds.value.length)

function checkRegexError(pattern: string): string | null {
  if (!props.store.search.regex || !pattern) return null
  try {
    new RegExp(pattern)
    return null
  } catch (err) {
    return err instanceof Error ? err.message : 'Invalid regular expression'
  }
}

/** A regex that does not parse yet should explain why, not silently look like 0 hits. */
const regexError = computed(() => checkRegexError(draft.value))
const excludeRegexError = computed(() => checkRegexError(excludeDraft.value))

const position = computed(() =>
  regexError.value
    ? ''
    : matchCount.value
      ? `${props.store.activeMatchIndex.value + 1} / ${matchCount.value}`
      : props.store.search.query
        ? '0 / 0'
        : '',
)

function step(delta: 1 | -1): void {
  props.store.stepMatch(delta)
}

function clear(): void {
  cancelSearchDebounce()
  draft.value = ''
  props.store.search.query = ''
}

function clearExclude(): void {
  cancelExcludeDebounce()
  excludeDraft.value = ''
  props.store.excludeQuery.value = ''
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

function onExcludeKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    clearExclude()
    excludeInput.value?.blur()
  }
}

function onGlobalKey(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault()
    input.value?.focus()
    input.value?.select()
  }
}

onMounted(() => window.addEventListener('keydown', onGlobalKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKey)
  cancelSearchDebounce()
  cancelExcludeDebounce()
})
</script>

<template>
  <div class="search-bar">
    <div class="field" :class="{ invalid: Boolean(regexError) }">
      <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
        <circle cx="7.25" cy="7.25" r="4.5" />
        <path d="m10.7 10.7 3 3" stroke-linecap="round" />
      </svg>
      <input
        ref="input"
        v-model="draft"
        type="text"
        aria-label="Search logs"
        :placeholder="`Search logs… (${MOD_KEY}F)`"
        spellcheck="false"
        @keydown="onKeydown"
      />
      <button
        v-if="draft"
        type="button"
        class="clear-btn"
        aria-label="Clear search"
        title="Clear search (Esc)"
        @click="clear"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" stroke-linecap="round" />
        </svg>
      </button>
      <span v-if="regexError" class="count invalid-badge" :title="regexError">
        Invalid regex
      </span>
      <span v-else-if="position" class="count" :class="{ zero: !matchCount }">
        {{ position }}
      </span>
      <div class="chips">
        <button
          type="button"
          class="chip"
          :class="{ on: store.search.caseSensitive }"
          :aria-pressed="store.search.caseSensitive"
          title="Match case"
          @click="store.search.caseSensitive = !store.search.caseSensitive"
        >
          Aa
        </button>
        <button
          type="button"
          class="chip"
          :class="{ on: store.search.wholeWord }"
          :aria-pressed="store.search.wholeWord"
          title="Whole word"
          @click="store.search.wholeWord = !store.search.wholeWord"
        >
          ab|
        </button>
        <button
          type="button"
          class="chip"
          :class="{ on: store.search.regex }"
          :aria-pressed="store.search.regex"
          title="Regular expression"
          @click="store.search.regex = !store.search.regex"
        >
          .*
        </button>
      </div>
    </div>

    <div class="nav-group">
      <button
        type="button"
        class="nav-btn"
        :disabled="!matchCount"
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        @click="step(-1)"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
          <path d="m4.5 9.5 3.5-3.5 3.5 3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button
        type="button"
        class="nav-btn"
        :disabled="!matchCount"
        aria-label="Next match"
        title="Next match (Enter)"
        @click="step(1)"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>

    <button
      type="button"
      class="pill-toggle"
      :class="{ on: store.search.filterMode }"
      :aria-pressed="store.search.filterMode"
      title="Hide lines that do not match the search query"
      @click="store.search.filterMode = !store.search.filterMode"
    >
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M2.5 3.5h11l-4.2 5v4l-2.6-1.3V8.5l-4.2-5Z" stroke-linejoin="round" />
      </svg>
      Only matches
    </button>

    <div
      class="field exclude"
      :class="{ invalid: Boolean(excludeRegexError) }"
      :title="excludeRegexError ?? undefined"
    >
      <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
        <circle cx="8" cy="8" r="5.25" />
        <path d="m4.4 11.6 7.2-7.2" stroke-linecap="round" />
      </svg>
      <input
        ref="excludeInput"
        v-model="excludeDraft"
        type="text"
        aria-label="Exclude lines matching pattern"
        placeholder="Exclude…"
        spellcheck="false"
        @keydown="onExcludeKeydown"
      />
      <button
        v-if="excludeDraft"
        type="button"
        class="clear-btn"
        aria-label="Clear exclude filter"
        title="Clear exclude filter (Esc)"
        @click="clearExclude"
      >
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" stroke-linecap="round" />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.search-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  flex: 1 1 360px;
  min-width: 0;
}

.field {
  display: flex;
  align-items: center;
  gap: 5px;
  flex: 2 1 210px;
  min-width: 175px;
  height: 30px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  padding: 0 4px 0 8px;
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.field:hover {
  border-color: var(--border-hover);
}

.field:focus-within {
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}

.field.invalid,
.field.invalid:focus-within {
  border-color: var(--danger);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--danger) 24%, transparent);
}

.field.exclude {
  flex: 0.7 1 125px;
  min-width: 96px;
}

.field .icon {
  width: 13px;
  height: 13px;
  color: var(--fg-faint);
  flex: none;
}

.field input {
  flex: 1;
  height: 28px;
  border: none;
  background: none;
  padding: 0;
  min-width: 64px;
  font-size: 12px;
}

.field input:focus {
  box-shadow: none;
}

.clear-btn {
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--fg-faint);
  flex: none;
}

.clear-btn svg {
  width: 11px;
  height: 11px;
}

.clear-btn:hover {
  background: var(--bg-hover);
  color: var(--fg);
}

.count {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--fg-dim);
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--bg-elevated);
  white-space: nowrap;
}

.count.zero,
.count.invalid-badge {
  color: var(--danger-fg);
  background: var(--danger-bg);
}

.count.invalid-badge {
  font-family: var(--sans);
  font-size: 10.5px;
  font-weight: 500;
}

.chips {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}

.chip {
  height: 21px;
  padding: 0 5px;
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 600;
  background: transparent;
  border: 1px solid transparent;
  color: var(--fg-dim);
  border-radius: 4px;
}

.chip:hover:not(:disabled) {
  background: var(--bg-hover);
  border-color: transparent;
  color: var(--fg);
}

.chip.on,
.chip.on:hover:not(:disabled) {
  background: var(--accent-dim);
  border-color: var(--accent-border);
  color: var(--accent);
}

.nav-group {
  display: inline-flex;
  align-items: center;
}

.nav-btn {
  position: relative;
  width: 28px;
  padding: 0;
  border-radius: 0;
  color: var(--fg-dim);
}

.nav-btn:first-child {
  border-radius: 6px 0 0 6px;
}

.nav-btn + .nav-btn {
  margin-left: -1px;
  border-radius: 0 6px 6px 0;
}

.nav-btn:hover:not(:disabled),
.nav-btn:focus-visible {
  z-index: 1;
}

.nav-btn svg {
  width: 13px;
  height: 13px;
}

.pill-toggle {
  padding: 0 8px;
  font-size: 11.5px;
  color: var(--fg-dim);
  background: var(--bg-input);
}

.pill-toggle .ic {
  width: 13px;
  height: 13px;
}

.pill-toggle.on,
.pill-toggle.on:hover:not(:disabled) {
  background: var(--accent-dim);
  border-color: var(--accent-border);
  color: var(--accent);
}
</style>
