import type { LogLevel } from '../types'

/**
 * CSI sequences, OSC strings, other Fe escapes, and stray control bytes.
 * Tab is deliberately kept — it carries alignment in a lot of log output.
 * (Newlines are already gone by the time text gets here.)
 */
const ANSI_RE = new RegExp(
  [
    '\\x1B\\[[0-9;?]*[\\x20-\\x2F]*[\\x40-\\x7E]', // CSI: colours, cursor moves
    '\\x1B\\][^\\x07\\x1B]*(?:\\x07|\\x1B\\\\)', // OSC: window title, hyperlinks
    '\\x1B[\\x40-\\x5A\\x5C-\\x5F]', // other two-byte Fe escapes
    '[\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]', // bare control bytes
  ].join('|'),
  'g',
)

export function stripAnsi(input: string): string {
  return input.replace(ANSI_RE, '')
}

const LEVEL_ALIASES: Record<string, LogLevel> = {
  v: 'trace', vrb: 'trace', verb: 'trace', verbose: 'trace',
  t: 'trace', trc: 'trace', trace: 'trace',
  d: 'debug', dbg: 'debug', debug: 'debug', fine: 'debug',
  i: 'info', inf: 'info', info: 'info',
  n: 'notice', note: 'notice', notice: 'notice',
  w: 'warn', wrn: 'warn', warn: 'warn', warning: 'warn',
  e: 'error', err: 'error', eror: 'error', error: 'error', severe: 'error',
  f: 'fatal', ftl: 'fatal', fatal: 'fatal', crit: 'fatal', critical: 'fatal',
  panic: 'fatal', emerg: 'fatal', alert: 'fatal', assert: 'fatal',
}

/** RFC 5424 severity, as emitted by the kernel and syslog: <0> .. <7>. */
const SYSLOG_SEVERITY: LogLevel[] = [
  'fatal', 'fatal', 'fatal', 'error', 'warn', 'notice', 'info', 'debug',
]

/**
 * A level marker in one of the shapes real loggers emit:
 *   [INFO]  <warn>  (ERROR)  ERROR:  E/tag:  |WARN|  I(1234)
 * Anchored to the head of the line so the word "error" inside a message
 * does not get mistaken for a level.
 */
const LEVEL_TOKEN_RE =
  /(?:^|[\s\[<(|/])([A-Za-z]{1,8})(?=[\]>)|:/\s]|\(\d)/g

const SYSLOG_PRI_RE = /^<(\d{1,3})>/

/** ISO-8601, clock times, kernel uptime, bare epochs. */
const TIMESTAMP_RES: RegExp[] = [
  /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?/,
  /\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?/,
  /\[\s*\d+\.\d{3,6}\]/, // kernel: [   12.345678]
  /\d{2}\/\d{2}\/\d{2,4}[ ,]\d{2}:\d{2}(?::\d{2})?/,
]

/**
 * key=value / key="quoted value" / key='value'.
 * The unquoted branch stops at whitespace and closing brackets so
 * `foo=1, bar=2` and `{a=1}` split the way you'd expect.
 */
const KV_EQUALS_RE =
  /(?:^|[\s,;([{])([A-Za-z_][\w.[\]-]{0,39})\s*=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,;)\]}]*)/g

/**
 * key: value. Far more ambiguous than `=` — it collides with timestamps,
 * URLs, C++ scope operators and ratios. Requires whitespace after the colon
 * and a value that does not start another colon-ish construct.
 */
const KV_COLON_RE =
  /(?:^|[\s,([{])([A-Za-z_][\w.-]{0,39})\s*:[ \t]+("(?:[^"\\]|\\.)*"|[^\s,;)\]}]+)/g

/** file.c:123 or path/to/file.ts:12:34 — a source location, not a kv pair. */
const SRC_LOC_RE = /\b([\w./\\-]+\.(?:c|h|cc|cpp|hpp|rs|go|py|ts|tsx|js|jsx|java|kt|s|S|asm))[:(](\d+)/

/** [1234] or [pid:tid] right after the timestamp. */
const PID_TID_RE = /\[(\d{1,7})(?::(\d{1,7}))?\]/

/** Words that hint at a level when no explicit marker exists. */
const WEAK_ERROR_RE =
  /\b(?:error|errno|failed|failure|fault|exception|panic|abort|assert(?:ion)?|timed?\s?out|refused|denied|corrupt|overflow|underflow|nack)\b/i
const WEAK_WARN_RE =
  /\b(?:warn(?:ing)?|deprecated|retry|retrying|fallback|degraded|skipped|busy|unstable)\b/i

export interface ParsedLine {
  level: LogLevel
  fields: Record<string, string>
}

/** Values longer than this are kept in `fields` but are useless as facets. */
export const MAX_FACET_VALUE_LEN = 80

export function parseLine(text: string): ParsedLine {
  const fields: Record<string, string> = {}
  let level: LogLevel = 'unknown'

  // ── syslog priority ────────────────────────────────────
  const pri = SYSLOG_PRI_RE.exec(text)
  if (pri) {
    const value = Number(pri[1])
    level = SYSLOG_SEVERITY[value & 7] ?? 'unknown'
    fields.facility = String(value >> 3)
  }

  // ── timestamp ──────────────────────────────────────────
  // Only look at the head of the line: a date in the middle of a message is
  // payload, not a log timestamp.
  const head = text.slice(0, 64)
  for (const re of TIMESTAMP_RES) {
    const m = re.exec(head)
    if (m) {
      fields.timestamp = m[0].replace(/^\[\s*|\]$/g, '')
      break
    }
  }

  // ── explicit level marker ──────────────────────────────
  if (level === 'unknown') {
    // Scan a generous prefix: logfmt lines can carry a long timestamp first.
    const prefix = text.slice(0, 80)
    LEVEL_TOKEN_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = LEVEL_TOKEN_RE.exec(prefix)) !== null) {
      const candidate = LEVEL_ALIASES[m[1].toLowerCase()]
      if (!candidate) continue
      // A single letter is only a level when bracketed or slash-tagged
      // (logcat's `E/wifi`), otherwise "a" and "I" produce nonsense.
      const before = prefix[m.index] ?? ''
      const single = m[1].length === 1
      if (single && !'[<(|'.includes(before)) {
        const after = prefix[m.index + m[0].length] ?? ''
        if (after !== '/') continue
      }
      level = candidate
      break
    }
  }

  // ── level=xxx / severity=xxx from structured lines ─────
  KV_EQUALS_RE.lastIndex = 0
  let kv: RegExpExecArray | null
  while ((kv = KV_EQUALS_RE.exec(text)) !== null) {
    const key = kv[1]
    const value = unquote(kv[2])
    if (!value) continue
    fields[key] = value
    if (level === 'unknown' && /^(?:level|lvl|severity|sev|priority)$/i.test(key)) {
      level = LEVEL_ALIASES[value.toLowerCase()] ?? level
    }
  }

  // ── key: value ─────────────────────────────────────────
  KV_COLON_RE.lastIndex = 0
  while ((kv = KV_COLON_RE.exec(text)) !== null) {
    const key = kv[1]
    const value = unquote(kv[2])
    if (!value || value.startsWith('//')) continue // skip http://…
    if (LEVEL_ALIASES[key.toLowerCase()]) continue // "ERROR: foo" is a level, not a key
    if (key in fields) continue // `=` form already won
    fields[key] = value
    if (level === 'unknown' && /^(?:level|lvl|severity|sev)$/i.test(key)) {
      level = LEVEL_ALIASES[value.toLowerCase()] ?? level
    }
  }

  // ── whole-line JSON ────────────────────────────────────
  const trimmed = text.trim()
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const obj = JSON.parse(trimmed) as unknown
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        flatten(obj as Record<string, unknown>, '', fields)
        const lvl = fields.level ?? fields.lvl ?? fields.severity
        if (lvl) level = LEVEL_ALIASES[lvl.toLowerCase()] ?? level
      }
    } catch {
      /* Not JSON after all — the kv scan above already got what it could. */
    }
  }

  // ── tag ────────────────────────────────────────────────
  const tag = extractTag(text)
  if (tag && !fields.tag) fields.tag = tag

  // ── source location ────────────────────────────────────
  const loc = SRC_LOC_RE.exec(text)
  if (loc) {
    fields.file ??= loc[1]
    fields.line ??= loc[2]
  }

  // ── pid / tid ──────────────────────────────────────────
  const pt = PID_TID_RE.exec(head)
  if (pt) {
    fields.pid ??= pt[1]
    if (pt[2]) fields.tid ??= pt[2]
  }

  // ── weak fallback ──────────────────────────────────────
  if (level === 'unknown') {
    if (WEAK_ERROR_RE.test(text)) level = 'error'
    else if (WEAK_WARN_RE.test(text)) level = 'warn'
  }

  return { level, fields }
}

/**
 * The first bracketed or slash-delimited token that isn't a timestamp,
 * a number or a level word. Covers `[wifi]`, `E/wifi:`, `wifi: connected`.
 */
function extractTag(text: string): string | null {
  const head = text.slice(0, 80)

  // Walk every bracketed token, not just the first: `[INFO] [wifi] …` puts the
  // level in front of the tag, and a timestamp often sits in front of both.
  for (const m of head.matchAll(/\[([A-Za-z][\w.-]{0,31})\]/g)) {
    if (!LEVEL_ALIASES[m[1].toLowerCase()]) return m[1]
  }

  const slash = /(?:^|\s)[A-Za-z]\/([A-Za-z_][\w.-]{0,31})[:\s]/.exec(head.slice(0, 60))
  if (slash) return slash[1]

  const prefix = /^([A-Za-z_][\w.-]{0,31}):\s/.exec(text)
  if (prefix && !LEVEL_ALIASES[prefix[1].toLowerCase()]) return prefix[1]

  return null
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const q = value[0]
    if ((q === '"' || q === "'") && value.endsWith(q)) {
      return value.slice(1, -1).replace(/\\(.)/g, '$1')
    }
  }
  return value
}

/** Nested JSON becomes dotted keys: {a:{b:1}} → "a.b". Arrays are stringified. */
function flatten(
  obj: Record<string, unknown>,
  prefix: string,
  out: Record<string, string>,
  depth = 0,
): void {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (v === null || v === undefined) {
      out[key] = 'null'
    } else if (typeof v === 'object' && !Array.isArray(v) && depth < 4) {
      flatten(v as Record<string, unknown>, key, out, depth + 1)
    } else if (Array.isArray(v)) {
      out[key] = JSON.stringify(v)
    } else {
      out[key] = String(v)
    }
  }
}
