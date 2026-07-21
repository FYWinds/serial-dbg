import type { LogEntry } from '../types'

export type ExportFormat = 'text' | 'raw' | 'json' | 'csv'

export interface ExportOptions {
  timestamps: boolean
  levels: boolean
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
