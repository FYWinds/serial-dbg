<script setup lang="ts">
import { computed } from 'vue'
import { highlight, type HitRange } from '../log/highlight'
import type { LogEntry } from '../types'

const props = defineProps<{
  entry: LogEntry
  hits: HitRange[]
  showTime: boolean
  showLevel: boolean
  selected: boolean
}>()

const spans = computed(() => highlight(props.entry.text, props.hits))

const time = computed(() => {
  const d = new Date(props.entry.ts)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`
})

const LEVEL_ABBR: Record<string, string> = {
  trace: 'TRC',
  debug: 'DBG',
  info: 'INF',
  notice: 'NOT',
  warn: 'WRN',
  error: 'ERR',
  fatal: 'FTL',
  unknown: '···',
}
</script>

<template>
  <div
    class="row"
    :class="[`src-${entry.source}`, `lvl-${entry.level}`, { selected }]"
  >
    <span v-if="showTime" class="gutter time">{{ time }}</span>
    <span v-if="showLevel" class="gutter level">{{ LEVEL_ABBR[entry.level] }}</span>
    <span v-if="entry.source !== 'rx'" class="mark">{{
      entry.source === 'tx' ? '»' : '·'
    }}</span>
    <span class="text"
      ><span
        v-for="(s, i) in spans"
        :key="i"
        :class="['t-' + s.kind, { hit: s.hit, active: s.active }]"
        >{{ s.text }}</span
      ></span
    >
  </div>
</template>

<style scoped>
.row {
  height: var(--row-height);
  line-height: var(--row-height);
  font-family: var(--mono);
  font-size: 12px;
  white-space: pre;
  /* Log text must be read literally: no font turning `1-1` into `1–1`
     or `->` into an arrow. */
  font-variant-ligatures: none;
  font-feature-settings: 'liga' 0, 'calt' 0;
  display: flex;
  align-items: stretch;
  padding-right: 24px;
  cursor: default;
  border-left: 2px solid transparent;
}

.row:hover {
  background: #1c212a;
}

.row.selected {
  background: #223047;
  border-left-color: var(--accent);
}

.gutter {
  flex: none;
  color: var(--fg-faint);
  padding: 0 8px 0 4px;
  user-select: none;
  border-right: 1px solid #22272f;
  margin-right: 8px;
}

.gutter.level {
  font-weight: 600;
  letter-spacing: 0.3px;
}

.mark {
  flex: none;
  width: 14px;
  color: var(--fg-faint);
}

.text {
  flex: none;
}

/* Level tints the level gutter and, for the loud ones, the whole line. */
.lvl-trace .gutter.level { color: var(--level-trace); }
.lvl-debug .gutter.level { color: var(--level-debug); }
.lvl-info .gutter.level { color: var(--level-info); }
.lvl-notice .gutter.level { color: var(--level-notice); }
.lvl-warn .gutter.level { color: var(--level-warn); }
.lvl-error .gutter.level { color: var(--level-error); }
.lvl-fatal .gutter.level { color: var(--level-fatal); }

.lvl-warn .text .t-plain { color: #f5d99b; }
.lvl-error .text .t-plain,
.lvl-fatal .text .t-plain { color: #ffb3ad; }
.lvl-fatal { background: #2a1618; }

.src-tx .text { color: var(--accent); font-style: italic; }
.src-tx .mark { color: var(--accent); }
.src-sys .text { color: var(--fg-dim); font-style: italic; }

/* Token colours */
.t-plain { color: var(--fg); }
.t-timestamp { color: var(--tok-timestamp); }

/* The level word takes the colour of the line's own level, so `[ERROR]`
   never renders in the info green. */
.t-level { font-weight: 600; color: var(--fg-dim); }
.lvl-trace .t-level { color: var(--level-trace); }
.lvl-debug .t-level { color: var(--level-debug); }
.lvl-info .t-level { color: var(--level-info); }
.lvl-notice .t-level { color: var(--level-notice); }
.lvl-warn .t-level { color: var(--level-warn); }
.lvl-error .t-level { color: var(--level-error); }
.lvl-fatal .t-level { color: var(--level-fatal); }
.t-tag { color: var(--tok-tag); }
.t-key { color: var(--tok-key); }
.t-string { color: var(--tok-string); }
.t-number { color: var(--tok-number); }
.t-hex { color: var(--tok-hex); }
.t-bool { color: var(--tok-bool); }
.t-path { color: var(--tok-path); }
.t-url { color: var(--tok-url); text-decoration: underline dotted; }
.t-ip { color: var(--tok-ip); }
.t-mac { color: var(--tok-mac); }

.hit {
  background: var(--hit-bg);
  border-radius: 2px;
}

.hit.active {
  background: var(--hit-active-bg);
  color: var(--hit-active-fg) !important;
  font-weight: 600;
}
</style>
