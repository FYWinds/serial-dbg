<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import LogRow from './LogRow.vue'
import type { HitRange } from '../log/highlight'
import type { LogEntry } from '../types'
import { ALT_KEY, MOD_KEY } from '../utils/platform'

const props = defineProps<{
  entries: readonly LogEntry[]
  totalCount: number
  hitsFor: (entry: LogEntry, isActiveLine: boolean) => HitRange[]
  activeMatchId: number | null
  selectedId: number | null
  showTime: boolean
  showLevel: boolean
}>()

const emit = defineEmits<{
  select: [entry: LogEntry]
  'follow-change': [following: boolean]
  'load-sample': []
  'load-stress': []
  'reset-filters': []
}>()

const isDev = import.meta.env.DEV
const ROW_HEIGHT = 22
/** Rows rendered above and below the viewport to absorb fast scrolling. */
const OVERSCAN = 12

const viewport = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(600)
/** Tail-following: stays on while the view is pinned to the bottom. */
const following = ref(true)
/** Only show the floating "Follow tail" button when content actually overflows. */
const canScroll = ref(false)

const total = computed(() => props.entries.length)
const totalHeight = computed(() => total.value * ROW_HEIGHT)

const startIndex = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN),
)

const endIndex = computed(() =>
  Math.min(
    total.value,
    Math.ceil((scrollTop.value + viewportHeight.value) / ROW_HEIGHT) + OVERSCAN,
  ),
)

const window_ = computed(() => props.entries.slice(startIndex.value, endIndex.value))
const offsetY = computed(() => startIndex.value * ROW_HEIGHT)

function updateScrollState(): void {
  const el = viewport.value
  if (!el) return
  scrollTop.value = el.scrollTop
  const overflow = el.scrollHeight > el.clientHeight + 4
  canScroll.value = overflow
  // 2px of slack: subpixel layout means scrollTop rarely hits the exact bottom.
  const atBottom = !overflow || el.scrollHeight - el.scrollTop - el.clientHeight < 2
  if (atBottom !== following.value) {
    following.value = atBottom
    emit('follow-change', atBottom)
  }
}

function onScroll(): void {
  updateScrollState()
}

function scrollToBottom(): void {
  const el = viewport.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  updateScrollState()
}

function enableFollow(): void {
  following.value = true
  emit('follow-change', true)
  scrollToBottom()
}

/** Centre a row in the viewport; used by search next/prev and detail jumps. */
function scrollToId(id: number): void {
  const index = props.entries.findIndex((e) => e.id === id)
  if (index < 0) return
  const el = viewport.value
  if (!el) return
  const target = index * ROW_HEIGHT - el.clientHeight / 2 + ROW_HEIGHT / 2
  el.scrollTop = Math.max(0, target)
  updateScrollState()
}

// New lines arrived or filter narrowed: keep scroll state & tail-pin accurate.
watch(
  () => props.entries.length,
  () => {
    nextTick(() => {
      if (following.value) scrollToBottom()
      else updateScrollState()
    })
  },
)

watch(
  () => props.activeMatchId,
  (id) => {
    if (id != null) scrollToId(id)
  },
)

let observer: ResizeObserver | null = null

onMounted(() => {
  const el = viewport.value
  if (!el) return
  viewportHeight.value = el.clientHeight
  updateScrollState()
  observer = new ResizeObserver(() => {
    viewportHeight.value = el.clientHeight
    if (following.value) scrollToBottom()
    else updateScrollState()
  })
  observer.observe(el)
})

onBeforeUnmount(() => observer?.disconnect())

defineExpose({ scrollToBottom, scrollToId, enableFollow, following })
</script>

<template>
  <div class="log-list">
    <div ref="viewport" class="viewport" @scroll.passive="onScroll">
      <div v-if="total" class="sizer" :style="{ height: totalHeight + 'px' }">
        <div class="rows" :style="{ transform: `translateY(${offsetY}px)` }">
          <LogRow
            v-for="entry in window_"
            :key="entry.id"
            :entry="entry"
            :hits="hitsFor(entry, entry.id === activeMatchId)"
            :show-time="showTime"
            :show-level="showLevel"
            :selected="entry.id === selectedId"
            @select="emit('select', entry)"
          />
        </div>
      </div>

      <div v-else class="empty">
        <div v-if="!totalCount" class="empty-card">
          <div class="empty-icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <path d="m7.5 9.5 3 2.5-3 2.5M12.5 14.5h4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </div>
          <h3>Ready to capture serial output</h3>
          <p class="hint">
            Connect via <strong>Web Serial</strong> or <strong>WebSocket</strong> above to stream live
            logs with automatic key extraction, facet filtering, and syntax highlighting.
          </p>
          <div v-if="isDev" class="empty-actions">
            <button type="button" class="primary" @click="emit('load-sample')">
              <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M5 3.5 12.5 8 5 12.5v-9Z" fill="currentColor" stroke-linejoin="round" />
              </svg>
              Load sample session
            </button>
            <button type="button" @click="emit('load-stress')">
              Stress test (2.5k lines)
            </button>
          </div>
          <div class="shortcuts">
            <span><kbd>{{ MOD_KEY }}F</kbd> Search</span>
            <span><kbd>{{ MOD_KEY }}K</kbd> Clear</span>
            <span><kbd>{{ ALT_KEY }}</kbd> + Click level to isolate</span>
            <span><kbd>Esc</kbd> Close detail</span>
          </div>
        </div>

        <div v-else class="empty-card">
          <div class="empty-icon muted">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M4 5h16l-6 7.2V19l-4-2v-4.8L4 5Z" stroke-linejoin="round" />
            </svg>
          </div>
          <h3>All {{ totalCount.toLocaleString() }} lines filtered out</h3>
          <p class="hint">
            Your active level, facet, search, or exclude filters are hiding every line in the buffer.
          </p>
          <div class="empty-actions">
            <button type="button" class="primary" @click="emit('reset-filters')">
              Reset all filters
            </button>
          </div>
        </div>
      </div>
    </div>

    <button
      v-if="!following && total && canScroll"
      type="button"
      class="primary follow-btn"
      @click="enableFollow"
    >
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
        <path d="M8 3v9.5m0 0-3.5-3.5M8 12.5 11.5 9" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      Follow tail
    </button>
  </div>
</template>

<style scoped>
.log-list {
  position: relative;
  flex: 1;
  min-height: 0;
  background: var(--bg);
}

.viewport {
  height: 100%;
  overflow: auto;
  contain: strict;
}

.sizer {
  position: relative;
  min-width: 100%;
}

.rows {
  position: absolute;
  top: 0;
  left: 0;
  min-width: 100%;
  width: max-content;
  will-change: transform;
}

.empty {
  position: relative;
  min-height: 100%;
  display: flex;
  padding: 24px;
}

.empty-card {
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  max-width: 480px;
  padding: 28px 28px 24px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-sm);
}

.empty-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: var(--accent-dim);
  border: 1px solid var(--accent-border);
  color: var(--accent);
  margin-bottom: 14px;
}

.empty-icon.muted {
  background: var(--bg-panel);
  border-color: var(--border-strong);
  color: var(--fg-dim);
}

.empty-icon svg {
  width: 22px;
  height: 22px;
}

.empty-card h3 {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: var(--fg);
}

.empty-card .hint {
  margin: 0 0 18px;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--fg-dim);
}

.empty-card .hint strong {
  color: var(--fg);
  font-weight: 600;
}

.empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-bottom: 18px;
}

.empty-actions .ic,
.follow-btn .ic {
  width: 13px;
  height: 13px;
}

.shortcuts {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--fg-dim);
}

.shortcuts span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.follow-btn {
  position: absolute;
  right: 18px;
  bottom: 18px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  box-shadow: var(--shadow-float);
}

.follow-btn:focus-visible {
  box-shadow: var(--shadow-float), var(--accent-glow);
}
</style>
