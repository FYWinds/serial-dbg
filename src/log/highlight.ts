/**
 * Syntax highlighting for log lines.
 *
 * Log lines have no grammar, so this is a priority-ordered set of regexes over
 * the raw string: the first rule to claim a character range wins, everything
 * left over is plain text. Search hits are layered on afterwards by splitting
 * the resulting spans, so a hit that straddles a token boundary still renders
 * as one continuous highlight.
 */

export type TokenKind =
  | 'plain'
  | 'timestamp'
  | 'level'
  | 'tag'
  | 'key'
  | 'string'
  | 'number'
  | 'hex'
  | 'bool'
  | 'path'
  | 'url'
  | 'ip'
  | 'mac'
  | 'punct'

export interface Span {
  text: string
  kind: TokenKind
  /** Part of a search hit. */
  hit: boolean
  /** Part of *the* currently focused search hit. */
  active: boolean
}

interface Rule {
  kind: TokenKind
  re: RegExp
  /** Only apply within the first N characters (prefix-only constructs). */
  headOnly?: number
}

const RULES: Rule[] = [
  {
    kind: 'timestamp',
    headOnly: 96,
    re: /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?|\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?|\[\s*\d+\.\d{3,6}\s*\]/g,
  },
  {
    // Two shapes only: delimiter-wrapped (`[INFO]`, `<warn>`, `|ERR|`) or
    // followed by `:` / `/` (`ERROR: …`, `W/power`). A bare space-separated
    // word is left alone, so the "error" inside a message is not painted as
    // if it were the line's level marker.
    kind: 'level',
    headOnly: 96,
    re: /(?<=^|[[<(|/])(?:TRACE|VERBOSE|DEBUG|NOTICE|INFO|WARNING|WARN|ERROR|FATAL|CRITICAL|CRIT|PANIC|EMERG|ALERT|SEVERE|TRC|VRB|DBG|INF|WRN|ERR|FTL)(?=[\]>)|:/\s]|$)|(?<=^|\s)(?:TRACE|VERBOSE|DEBUG|NOTICE|INFO|WARNING|WARN|ERROR|FATAL|CRITICAL|CRIT|PANIC|EMERG|ALERT|SEVERE|[VDIWEF])(?=[:/])/gi,
  },
  {
    kind: 'tag',
    headOnly: 96,
    re: /(?<=^|\s)\[[A-Za-z_][\w.:-]{0,39}\](?=[\s:])?/g,
  },
  {
    // Only the identifier, not the separator — `key=` / `key:`
    kind: 'key',
    re: /(?<=^|[\s,;([{])[A-Za-z_][\w.-]{0,39}(?=\s*[=:]\s*[^\s=])/g,
  },
  {
    kind: 'string',
    re: /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g,
  },
  {
    kind: 'url',
    re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s'"<>)\]]+/gi,
  },
  {
    // Absolute paths, /dev/ttyS1 and friends. Requires two segments so a bare
    // division or a date like 12/34 does not light up.
    kind: 'path',
    re: /(?<![\w.\/])\/[A-Za-z_][\w.+-]*(?:\/[\w.+-]+)+/g,
  },
  {
    kind: 'mac',
    re: /\b[0-9a-f]{2}(?:[:-][0-9a-f]{2}){5}\b/gi,
  },
  {
    kind: 'ip',
    re: /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g,
  },
  {
    kind: 'hex',
    re: /\b0[xX][0-9a-fA-F]+\b|\b[0-9a-fA-F]{8,}\b/g,
  },
  {
    kind: 'bool',
    re: /\b(?:true|false|null|nil|none|undefined|yes|no|on|off|enabled|disabled|ok|success|fail(?:ed)?|timeout)\b/gi,
  },
  {
    kind: 'number',
    re: /(?<![\w.])[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?:ms|us|ns|µs|s|KiB|MiB|GiB|kB|KB|MB|GB|B|%|Hz|kHz|MHz|mV|V|mA|A|°C)?(?![\w])/g,
  },
]

/** Character-kind map for one line; index i holds the kind covering character i. */
function classify(text: string): (TokenKind | null)[] {
  const map: (TokenKind | null)[] = new Array(text.length).fill(null)

  for (const rule of RULES) {
    const scope =
      rule.headOnly != null && text.length > rule.headOnly
        ? text.slice(0, rule.headOnly)
        : text
    rule.re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = rule.re.exec(scope)) !== null) {
      if (m[0].length === 0) {
        rule.re.lastIndex++
        continue
      }
      const start = m.index
      const end = start + m[0].length
      // Higher-priority rules already claimed this range — leave it alone.
      let free = true
      for (let i = start; i < end; i++) {
        if (map[i] !== null) {
          free = false
          break
        }
      }
      if (!free) continue
      for (let i = start; i < end; i++) map[i] = rule.kind
    }
  }
  return map
}

const CACHE = new Map<string, (TokenKind | null)[]>()
const CACHE_LIMIT = 600

function classifyCached(text: string): (TokenKind | null)[] {
  const cached = CACHE.get(text)
  if (cached) return cached
  const map = classify(text)
  if (CACHE.size >= CACHE_LIMIT) {
    // Cheap FIFO eviction; the viewport only needs a few dozen live entries.
    const oldest = CACHE.keys().next().value
    if (oldest !== undefined) CACHE.delete(oldest)
  }
  CACHE.set(text, map)
  return map
}

export function clearHighlightCache(): void {
  CACHE.clear()
}

export interface HitRange {
  start: number
  end: number
  /** True for the hit the user is currently stepping through. */
  active?: boolean
}

/**
 * Turn a line into styled spans. `hits` are character ranges from the search
 * box; they win visually over token colour but keep the token class so the
 * text under a highlight stays readable.
 */
export function highlight(text: string, hits: HitRange[] = []): Span[] {
  if (!text) return []
  const kinds = classifyCached(text)

  // Per-character hit state, so overlapping/adjacent ranges merge cleanly.
  const hitMap = new Uint8Array(text.length)
  for (const h of hits) {
    const start = Math.max(0, h.start)
    const end = Math.min(text.length, h.end)
    for (let i = start; i < end; i++) hitMap[i] = h.active ? 2 : Math.max(hitMap[i], 1)
  }

  const spans: Span[] = []
  let start = 0
  for (let i = 1; i <= text.length; i++) {
    const boundary =
      i === text.length || kinds[i] !== kinds[start] || hitMap[i] !== hitMap[start]
    if (!boundary) continue
    spans.push({
      text: text.slice(start, i),
      kind: kinds[start] ?? 'plain',
      hit: hitMap[start] > 0,
      active: hitMap[start] === 2,
    })
    start = i
  }
  return spans
}
