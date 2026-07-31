import type { LogEntry, LogLevel, LogSource } from '../types'

export type ExportFormat = 'text' | 'raw' | 'json' | 'csv'

export interface ExportOptions {
  timestamps: boolean
  levels: boolean
}

export interface ImportedLogEntry {
  ts?: number
  source?: LogSource
  level?: LogLevel
  text?: string
  raw: string
  fields?: Record<string, string>
}

function stamp(ts: number): string {
  const d = new Date(ts)
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return (
    `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `.${p(d.getMilliseconds(), 3)}`
  )
}

const SOURCE_MARK: Record<LogEntry['source'], string> = {
  rx: '',
  tx: '>> ',
  sys: '-- ',
}

export function serialize(
  entries: readonly LogEntry[],
  format: ExportFormat,
  opts: ExportOptions = { timestamps: true, levels: false },
): string {
  switch (format) {
    case 'raw':
      return entries.map((e) => e.raw).join('\n')

    case 'json':
      return JSON.stringify(
        entries.map((e) => ({
          ts: new Date(e.ts).toISOString(),
          source: e.source,
          level: e.level,
          text: e.text,
          fields: e.fields,
        })),
        null,
        2,
      )

    case 'csv': {
      const rows = [['timestamp', 'source', 'level', 'text']]
      for (const e of entries) {
        rows.push([new Date(e.ts).toISOString(), e.source, e.level, e.text])
      }
      return rows.map((r) => r.map(csvCell).join(',')).join('\n')
    }

    case 'text':
    default:
      return entries
        .map((e) => {
          const parts: string[] = []
          if (opts.timestamps) parts.push(`[${stamp(e.ts)}]`)
          if (opts.levels && e.level !== 'unknown') {
            parts.push(e.level.toUpperCase().padEnd(5))
          }
          parts.push(SOURCE_MARK[e.source] + e.text)
          return parts.join(' ')
        })
        .join('\n')
  }
}

const LOG_SOURCES: Record<LogSource, true> = {
  rx: true,
  tx: true,
  sys: true,
}
const LOG_LEVEL_NAMES: Record<LogLevel, true> = {
  trace: true,
  debug: true,
  info: true,
  notice: true,
  warn: true,
  error: true,
  fatal: true,
  unknown: true,
}

/**
 * Parse a Rustpad document produced by `serialize` back into log entries.
 * Text and raw documents also accept arbitrary lines, so a pad can be used as
 * the source rather than having to originate in this viewer.
 */
export function deserialize(
  document: string,
  format: ExportFormat,
  opts: ExportOptions = { timestamps: true, levels: false },
): ImportedLogEntry[] {
  if (document === '') return []
  switch (format) {
    case 'raw':
      return document.split('\n').map((raw) => ({ raw }))

    case 'json':
      return deserializeJson(document)

    case 'csv':
      return deserializeCsv(document)

    case 'text':
    default:
      return document.split('\n').map((line) => deserializeTextLine(line, opts))
  }
}

function deserializeTextLine(line: string, opts: ExportOptions): ImportedLogEntry {
  let text = line
  let ts: number | undefined
  let level: LogLevel | undefined

  if (opts.timestamps) {
    const match = /^\[(\d{2}):(\d{2}):(\d{2})\.(\d{3})\]\s/.exec(text)
    if (match) {
      const date = new Date()
      date.setHours(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]))
      ts = date.getTime()
      text = text.slice(match[0].length)
    }
  }

  if (opts.levels) {
    const match = /^(TRACE|DEBUG|INFO|NOTICE|WARN|ERROR|FATAL)\s+/.exec(text)
    if (match) {
      level = match[1].toLowerCase() as LogLevel
      text = text.slice(match[0].length)
    }
  }

  let source: LogSource = 'rx'
  if (text.startsWith('>> ')) {
    source = 'tx'
    text = text.slice(3)
  } else if (text.startsWith('-- ')) {
    source = 'sys'
    text = text.slice(3)
  }

  return { raw: text, text, source, level, ts }
}

function deserializeJson(document: string): ImportedLogEntry[] {
  let value: unknown
  try {
    value = JSON.parse(document)
  } catch {
    throw new Error('the Rustpad document is not valid JSON')
  }
  if (!Array.isArray(value)) throw new Error('the JSON document must be an array')

  return value.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`JSON item ${index + 1} is not an object`)
    }
    const record = item as Record<string, unknown>
    if (typeof record.text !== 'string') {
      throw new Error(`JSON item ${index + 1} has no text`)
    }
    if (LOG_SOURCES[record.source as LogSource] !== true) {
      throw new Error(`JSON item ${index + 1} has an invalid source`)
    }
    if (LOG_LEVEL_NAMES[record.level as LogLevel] !== true) {
      throw new Error(`JSON item ${index + 1} has an invalid level`)
    }
    const ts = typeof record.ts === 'string' ? Date.parse(record.ts) : Number.NaN
    if (!Number.isFinite(ts)) {
      throw new Error(`JSON item ${index + 1} has an invalid timestamp`)
    }

    const fields: Record<string, string> = {}
    if (record.fields !== undefined) {
      if (!record.fields || typeof record.fields !== 'object' || Array.isArray(record.fields)) {
        throw new Error(`JSON item ${index + 1} has invalid fields`)
      }
      for (const [key, fieldValue] of Object.entries(record.fields)) {
        if (typeof fieldValue !== 'string') {
          throw new Error(`JSON item ${index + 1} has a non-string field`)
        }
        fields[key] = fieldValue
      }
    }

    return {
      ts,
      source: record.source as LogSource,
      level: record.level as LogLevel,
      text: record.text,
      raw: record.text,
      fields,
    }
  })
}

function deserializeCsv(document: string): ImportedLogEntry[] {
  const rows = parseCsv(document)
  if (!rows.length) throw new Error('the CSV document is empty')
  if (
    rows[0].length !== 4 ||
    rows[0][0] !== 'timestamp' ||
    rows[0][1] !== 'source' ||
    rows[0][2] !== 'level' ||
    rows[0][3] !== 'text'
  ) {
    throw new Error('the CSV header must be timestamp,source,level,text')
  }

  return rows.slice(1).map((row, index) => {
    if (row.length !== 4) throw new Error(`CSV row ${index + 2} must have four columns`)
    const [stampValue, sourceValue, levelValue, text] = row
    const ts = Date.parse(stampValue)
    if (!Number.isFinite(ts)) throw new Error(`CSV row ${index + 2} has an invalid timestamp`)
    if (LOG_SOURCES[sourceValue as LogSource] !== true) {
      throw new Error(`CSV row ${index + 2} has an invalid source`)
    }
    if (LOG_LEVEL_NAMES[levelValue as LogLevel] !== true) {
      throw new Error(`CSV row ${index + 2} has an invalid level`)
    }
    return {
      ts,
      source: sourceValue as LogSource,
      level: levelValue as LogLevel,
      text,
      raw: text,
    }
  })
}

function parseCsv(document: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < document.length; i++) {
    const char = document[i]
    if (quoted) {
      if (char === '"' && document[i + 1] === '"') {
        cell += '"'
        i++
      } else if (char === '"') {
        quoted = false
      } else {
        cell += char
      }
    } else if (char === '"' && cell === '') {
      quoted = true
    } else if (char === ',') {
      row.push(cell)
      cell = ''
    } else if (char === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (char !== '\r') {
      cell += char
    }
  }

  if (quoted) throw new Error('the CSV document has an unterminated quoted field')
  if (cell || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows
}

function csvCell(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

export async function copyToClipboard(text: string): Promise<void> {
  // navigator.clipboard needs a secure context; fall back for plain http://host.
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    if (!document.execCommand('copy')) throw new Error('Copy command rejected')
  } finally {
    ta.remove()
  }
}

const EXTENSION: Record<ExportFormat, string> = {
  text: 'log',
  raw: 'log',
  json: 'json',
  csv: 'csv',
}

export function downloadLog(
  entries: readonly LogEntry[],
  format: ExportFormat,
  opts?: ExportOptions,
): void {
  const content = serialize(entries, format, opts)
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  const name =
    `uart3dbg-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${EXTENSION[format]}`

  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Revoking immediately can cancel the download in some builds; give it a tick.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
