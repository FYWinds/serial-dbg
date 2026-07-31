import { computed, reactive, ref, shallowRef, triggerRef } from 'vue'
import { MAX_FACET_VALUE_LEN, parseLine, stripAnsi } from './parser'
import type { HitRange } from './highlight'
import { clearHighlightCache } from './highlight'
import type { ImportedLogEntry } from './export'
import type { LogEntry, LogLevel, LogSource } from '../types'
import { LOG_LEVELS } from '../types'

export interface SearchOptions {
  query: string
  regex: boolean
  caseSensitive: boolean
  wholeWord: boolean
  /** Hide non-matching lines instead of just highlighting hits. */
  filterMode: boolean
}

export interface FacetValue {
  value: string
  count: number
  selected: boolean
}

export interface Facet {
  key: string
  total: number
  values: FacetValue[]
  /** Distinct values seen, including ones dropped from `values`. */
  distinct: number
}

/** Beyond this many distinct values a key is an identifier, not a category. */
const MAX_FACET_CARDINALITY = 500
const FACET_VALUE_COLLATOR = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
})
/**
 * Keys that are never worth faceting: every line has a different value, so
 * they would just push the useful keys down the panel. They stay in `fields`
 * and are still visible in the line detail.
 */
const NON_FACET_KEYS = new Set(['timestamp'])

export function createLogStore() {
  // Entries are held in a plain array on purpose: wrapping 100k objects in
  // reactive proxies costs more than it buys. `version` is the reactivity hook.
  const entries: LogEntry[] = []
  const version = ref(0)
  const maxLines = ref(100_000)
  /** Lines dropped off the front because of the ring buffer. */
  const droppedCount = ref(0)
  let nextId = 1

  // key -> value -> count. Maintained incrementally on push and on eviction.
  const facetIndex = new Map<string, Map<string, number>>()
  /** Keys whose cardinality blew past the limit; kept out of the panel. */
  const highCardinalityKeys = new Set<string>()

  const levelCounts = reactive<Record<LogLevel, number>>(
    Object.fromEntries(LOG_LEVELS.map((l) => [l, 0])) as Record<LogLevel, number>,
  )

  // ── filter state ───────────────────────────────────────
  const enabledLevels = ref<Set<LogLevel>>(new Set(LOG_LEVELS))
  const enabledSources = ref<Set<LogSource>>(new Set<LogSource>(['rx', 'tx', 'sys']))
  /** key -> selected values. Same key ORs, different keys AND. */
  const fieldFilters = ref<Map<string, Set<string>>>(new Map())
  const excludeQuery = ref('')

  const search = reactive<SearchOptions>({
    query: '',
    regex: false,
    caseSensitive: false,
    wholeWord: false,
    filterMode: false,
  })

  // ── ingestion ──────────────────────────────────────────
  let pending: LogEntry[] = []
  let flushHandle: number | null = null

  function makeEntry(raw: string, source: LogSource): LogEntry {
    const text = source === 'rx' ? stripAnsi(raw) : raw
    const { level, fields } = source === 'rx' ? parseLine(text) : { level: (source === 'sys' ? 'notice' : 'debug') as LogLevel, fields: {} }
    return { id: nextId++, ts: Date.now(), raw, text, level, source, fields }
  }

  function sameFields(
    left: Record<string, string>,
    right: Record<string, string>,
  ): boolean {
    const keys = Object.keys(left)
    if (keys.length !== Object.keys(right).length) return false
    return keys.every((key) => left[key] === right[key])
  }

  function makeImportedEntry(
    imported: ImportedLogEntry,
    previous?: LogEntry,
  ): LogEntry {
    const source = imported.source ?? 'rx'
    const text = imported.text ?? (source === 'rx' ? stripAnsi(imported.raw) : imported.raw)
    const parsed =
      source === 'rx'
        ? parseLine(text)
        : { level: (source === 'sys' ? 'notice' : 'debug') as LogLevel, fields: {} }
    const level = imported.level ?? parsed.level
    const fields = imported.fields ?? parsed.fields
    const importedTs =
      imported.ts !== undefined && Number.isFinite(imported.ts) ? imported.ts : undefined

    if (
      previous &&
      previous.raw === imported.raw &&
      previous.text === text &&
      previous.level === level &&
      previous.source === source &&
      (importedTs === undefined || previous.ts === importedTs) &&
      sameFields(previous.fields, fields)
    ) {
      return previous
    }

    return {
      id: nextId++,
      ts: importedTs ?? Date.now(),
      raw: imported.raw,
      text,
      level,
      source,
      fields,
    }
  }

  function indexFacets(entry: LogEntry, delta: 1 | -1): void {
    for (const [key, value] of Object.entries(entry.fields)) {
      if (value.length > MAX_FACET_VALUE_LEN || NON_FACET_KEYS.has(key)) continue
      let bucket = facetIndex.get(key)
      if (!bucket) {
        if (delta < 0) continue
        bucket = new Map()
        facetIndex.set(key, bucket)
      }
      const next = (bucket.get(value) ?? 0) + delta
      if (next <= 0) bucket.delete(value)
      else bucket.set(value, next)
      if (bucket.size > MAX_FACET_CARDINALITY) highCardinalityKeys.add(key)
      if (bucket.size === 0) facetIndex.delete(key)
    }
  }

  function commit(batch: LogEntry[]): void {
    for (const e of batch) {
      entries.push(e)
      levelCounts[e.level]++
      indexFacets(e, 1)
    }
    // Ring buffer: drop from the front once we exceed the cap.
    const overflow = entries.length - maxLines.value
    if (overflow > 0) {
      const removed = entries.splice(0, overflow)
      for (const e of removed) {
        levelCounts[e.level]--
        indexFacets(e, -1)
      }
      droppedCount.value += overflow
    }
    version.value++
    triggerRef(facetVersion)
  }

  const facetVersion = shallowRef(0)

  function flush(): void {
    flushHandle = null
    if (!pending.length) return
    const batch = pending
    pending = []
    commit(batch)
  }

  function schedule(): void {
    if (flushHandle !== null) return
    // Coalesce a burst of serial reads into one render per frame.
    flushHandle = requestAnimationFrame(flush)
  }

  function append(lines: string[], source: LogSource = 'rx'): void {
    if (!lines.length) return
    for (const line of lines) pending.push(makeEntry(line, source))
    schedule()
  }

  function appendSystem(message: string): void {
    pending.push(makeEntry(message, 'sys'))
    schedule()
  }

  function appendSent(message: string): void {
    pending.push(makeEntry(message, 'tx'))
    schedule()
  }

  /** Atomically replace the log with a document received from Rustpad. */
  function replace(imported: readonly ImportedLogEntry[]): void {
    if (flushHandle !== null) {
      cancelAnimationFrame(flushHandle)
      flushHandle = null
    }
    pending = []
    const previous = entries.slice()
    entries.length = 0
    facetIndex.clear()
    highCardinalityKeys.clear()
    for (const level of LOG_LEVELS) levelCounts[level] = 0

    const overflow = Math.max(0, imported.length - maxLines.value)
    droppedCount.value = overflow
    for (let i = overflow; i < imported.length; i++) {
      const entry = makeImportedEntry(imported[i], previous[i - overflow])
      entries.push(entry)
      levelCounts[entry.level]++
      indexFacets(entry, 1)
    }

    clearHighlightCache()
    version.value++
    triggerRef(facetVersion)
  }

  function clear(): void {
    if (flushHandle !== null) {
      cancelAnimationFrame(flushHandle)
      flushHandle = null
    }
    pending = []
    entries.length = 0
    facetIndex.clear()
    highCardinalityKeys.clear()
    fieldFilters.value = new Map()
    droppedCount.value = 0
    for (const l of LOG_LEVELS) levelCounts[l] = 0
    clearHighlightCache()
    version.value++
    triggerRef(facetVersion)
  }

  // ── search matching ────────────────────────────────────
  interface Matcher {
    find: (text: string) => HitRange[]
    test: (text: string) => boolean
  }

  const matcher = computed<Matcher | null>(() => buildMatcher(search))

  const excludeMatcher = computed<Matcher | null>(() =>
    excludeQuery.value
      ? buildMatcher({
          query: excludeQuery.value,
          regex: search.regex,
          caseSensitive: search.caseSensitive,
          wholeWord: false,
          filterMode: false,
        })
      : null,
  )

  // ── filtering ──────────────────────────────────────────
  const visible = computed<LogEntry[]>(() => {
    version.value // establish dependency

    const levels = enabledLevels.value
    const sources = enabledSources.value
    const fieldPairs = [...fieldFilters.value.entries()].filter(
      ([, values]) => values.size > 0,
    )
    const exclude = excludeMatcher.value
    const search_ = search.filterMode ? matcher.value : null

    const allLevels = levels.size === LOG_LEVELS.length
    const allSources = sources.size === 3
    if (allLevels && allSources && !fieldPairs.length && !exclude && !search_) {
      // A copy, not `entries` itself: a computed that returns the same array
      // identity every time looks unchanged to Vue, so the list would never
      // re-render as lines arrive.
      return entries.slice()
    }

    const out: LogEntry[] = []
    for (const e of entries) {
      if (!allLevels && !levels.has(e.level)) continue
      if (!allSources && !sources.has(e.source)) continue
      let ok = true
      for (const [key, values] of fieldPairs) {
        const v = e.fields[key]
        if (v === undefined || !values.has(v)) {
          ok = false
          break
        }
      }
      if (!ok) continue
      if (exclude?.test(e.text)) continue
      if (search_ && !search_.test(e.text)) continue
      out.push(e)
    }
    return out
  })

  /** Ids of visible lines containing a search hit, in order — drives next/prev. */
  const matchIds = computed<number[]>(() => {
    const m = matcher.value
    if (!m) return []
    const out: number[] = []
    for (const e of visible.value) if (m.test(e.text)) out.push(e.id)
    return out
  })

  const activeMatchIndex = ref(0)

  function hitsFor(entry: LogEntry, isActiveLine: boolean): HitRange[] {
    const m = matcher.value
    if (!m) return []
    const ranges = m.find(entry.text)
    if (!isActiveLine) return ranges
    return ranges.map((r) => ({ ...r, active: true }))
  }

  function stepMatch(delta: 1 | -1): number | null {
    const ids = matchIds.value
    if (!ids.length) return null
    activeMatchIndex.value =
      (activeMatchIndex.value + delta + ids.length) % ids.length
    return ids[activeMatchIndex.value]
  }

  // ── facets ─────────────────────────────────────────────
  const facets = computed<Facet[]>(() => {
    facetVersion.value // dependency

    const selectedMap = fieldFilters.value
    const out: Facet[] = []
    for (const [key, bucket] of facetIndex) {
      if (highCardinalityKeys.has(key)) continue
      const selected = selectedMap.get(key)
      let total = 0
      const values: FacetValue[] = []
      for (const [value, count] of bucket) {
        total += count
        values.push({ value, count, selected: selected?.has(value) ?? false })
      }
      values.sort((a, b) => FACET_VALUE_COLLATOR.compare(a.value, b.value))
      out.push({
        key,
        total,
        distinct: bucket.size,
        values,
      })
    }
    out.sort((a, b) => b.total - a.total || a.key.localeCompare(b.key))
    return out
  })

  function toggleFieldValue(key: string, value: string): void {
    const next = new Map(fieldFilters.value)
    const set = new Set(next.get(key) ?? [])
    if (set.has(value)) set.delete(value)
    else set.add(value)
    if (set.size) next.set(key, set)
    else next.delete(key)
    fieldFilters.value = next
  }

  function clearFieldFilters(): void {
    fieldFilters.value = new Map()
  }

  function toggleLevel(level: LogLevel): void {
    const next = new Set(enabledLevels.value)
    if (next.has(level)) next.delete(level)
    else next.add(level)
    enabledLevels.value = next
  }

  function setOnlyLevel(level: LogLevel): void {
    enabledLevels.value = new Set([level])
  }

  function toggleSource(source: LogSource): void {
    const next = new Set(enabledSources.value)
    if (next.has(source)) next.delete(source)
    else next.add(source)
    enabledSources.value = next
  }

  function resetFilters(): void {
    enabledLevels.value = new Set(LOG_LEVELS)
    enabledSources.value = new Set<LogSource>(['rx', 'tx', 'sys'])
    fieldFilters.value = new Map()
    excludeQuery.value = ''
    search.query = ''
  }

  const activeFilterCount = computed(() => {
    let n = 0
    if (enabledLevels.value.size !== LOG_LEVELS.length) n++
    if (enabledSources.value.size !== 3) n++
    n += [...fieldFilters.value.values()].filter((s) => s.size > 0).length
    if (excludeQuery.value) n++
    if (search.query && search.filterMode) n++
    return n
  })

  return {
    // data
    // Same reason as `visible`: hand out a copy so consumers see a new identity.
    entries: computed(() => {
      version.value
      return entries.slice()
    }),
    visible,
    facets,
    levelCounts,
    droppedCount,
    maxLines,
    totalCount: computed(() => {
      version.value
      return entries.length
    }),
    contentVersion: computed(() => version.value),

    // filter state
    enabledLevels,
    enabledSources,
    fieldFilters,
    excludeQuery,
    search,
    activeFilterCount,

    // search
    matchIds,
    activeMatchIndex,
    hitsFor,
    stepMatch,
    hasMatcher: computed(() => matcher.value !== null),

    // mutations
    append,
    appendSystem,
    appendSent,
    clear,
    replace,
    toggleFieldValue,
    clearFieldFilters,
    toggleLevel,
    setOnlyLevel,
    toggleSource,
    resetFilters,
  }
}

export type LogStore = ReturnType<typeof createLogStore>

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function buildMatcher(opts: SearchOptions) {
  const query = opts.query
  if (!query) return null

  if (opts.regex || opts.wholeWord) {
    let source = opts.regex ? query : escapeRegExp(query)
    if (opts.wholeWord) source = `\\b(?:${source})\\b`
    let re: RegExp
    try {
      re = new RegExp(source, opts.caseSensitive ? 'g' : 'gi')
    } catch {
      return null // half-typed regex; treat as "no search" until it parses
    }
    return {
      find(text: string): HitRange[] {
        re.lastIndex = 0
        const out: HitRange[] = []
        let m: RegExpExecArray | null
        while ((m = re.exec(text)) !== null) {
          if (m[0].length === 0) {
            re.lastIndex++ // zero-width match would spin forever
            continue
          }
          out.push({ start: m.index, end: m.index + m[0].length })
          if (out.length > 200) break
        }
        return out
      },
      test(text: string): boolean {
        re.lastIndex = 0
        return re.test(text)
      },
    }
  }

  // Plain substring search — indexOf beats a regex by a wide margin here.
  const needle = opts.caseSensitive ? query : query.toLowerCase()
  return {
    find(text: string): HitRange[] {
      const hay = opts.caseSensitive ? text : text.toLowerCase()
      const out: HitRange[] = []
      let from = 0
      for (;;) {
        const i = hay.indexOf(needle, from)
        if (i === -1) break
        out.push({ start: i, end: i + needle.length })
        from = i + needle.length
        if (out.length > 200) break
      }
      return out
    },
    test(text: string): boolean {
      const hay = opts.caseSensitive ? text : text.toLowerCase()
      return hay.includes(needle)
    },
  }
}
