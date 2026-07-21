<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import LogRow from './LogRow.vue'
import type { HitRange } from '../log/highlight'
import type { LogEntry } from '../types'

const props = defineProps<{
  entries: readonly LogEntry[]
  hitsFor: (entry: LogEntry, isActiveLine: boolean) => HitRange[]
  activeMatchId: number | null
  selectedId: number | null
  showTime: boolean
  showLevel: boolean
}>()

const emit = defineEmits<{
  select: [entry: LogEntry]
  'follow-change': [following: boolean]
}>()

const ROW_HEIGHT = 20
/** Rows rendered above and below the viewport to absorb fast scrolling. */
const OVERSCAN = 12

const viewport = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(600)
/** Tail-following: stays on while the view is pinned to the bottom. */
const following = ref(true)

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

function onScroll(): void {
  const el = viewport.value
  if (!el) return
  scrollTop.value = el.scrollTop
  // 2px of slack: subpixel layout means scrollTop rarely hits the exact bottom.
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 2
  if (atBottom !== following.value) {
    following.value = atBottom
    emit('follow-change', atBottom)
  }
}

function scrollToBottom(): void {
  const el = viewport.value
  if (!el) return
  el.scrollTop = el.scrollHeight
  scrollTop.value = el.scrollTop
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
  scrollTop.value = el.scrollTop
  following.value = false
  emit('follow-change', false)
}

// New lines arrived: stay pinned to the bottom if we were already there.
watch(
  () => props.entries.length,
  () => {
    if (following.value) nextTick(scrollToBottom)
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
  observer = new ResizeObserver(() => {
    viewportHeight.value = el.clientHeight
    if (following.value) scrollToBottom()
  })
  observer.observe(el)
})

onBeforeUnmount(() => observer?.disconnect())

defineExpose({ scrollToBottom, scrollToId, enableFollow, following })
</script>

<template>
  <div class="log-list">
    <div ref="viewport" class="viewport" @scroll.passive="onScroll">
      <div class="sizer" :style="{ height: totalHeight + 'px' }">
        <div class="rows" :style="{ transform: `translateY(${offsetY}px)` }">
          <LogRow
            v-for="entry in window_"
            :key="entry.id"
            :entry="entry"
            :hits="hitsFor(entry, entry.id === activeMatchId)"
            :show-time="showTime"
            :show-level="showLevel"
            :selected="entry.id === selectedId"
            @click="emit('select', entry)"
          />
        </div>
      </div>
      <div v-if="!total" class="empty">
        <p>No log lines yet.</p>
        <p class="hint">
          Connect a serial port to start capturing, or adjust the filters if
          lines are being hidden.
        </p>
      </div>
    </div>

    <button v-if="!following && total" class="follow-btn" @click="enableFollow">
      ↓ Follow tail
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
  /* Rows are `white-space: pre`, so the widest one defines the scroll width. */
  min-width: 100%;
  width: max-content;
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
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  color: var(--fg-faint);
  pointer-events: none;
}

.empty p {
  margin: 0;
}

.empty .hint {
  font-size: 12px;
  max-width: 340px;
  text-align: center;
}

.follow-btn {
  position: absolute;
  right: 24px;
  bottom: 16px;
  background: var(--accent-dim);
  border-color: var(--accent);
  color: #fff;
  box-shadow: 0 4px 14px rgb(0 0 0 / 45%);
}

.follow-btn:hover {
  background: var(--accent);
}
</style>
