/**
 * Synchronize log output with a rustpad document in one caller-selected direction.
 *
 * Rustpad speaks operational transformation over a WebSocket at
 * `<base>/api/socket/<docId>`. Messages are serde-tagged enums:
 *
 *   server -> {"Identity": 3}
 *            {"History": {"start": 0, "operations": [{"id": 3, "operation": [...]}]}}
 *   client -> {"Edit": {"revision": 7, "operation": [...]}}
 *
 * An operation is a flat array: a positive number retains that many
 * characters, a negative number deletes that many, a string inserts itself.
 * Lengths are counted in **Unicode code points**, not UTF-16 code units, so
 * `"😀".length === 2` but the server counts it as 1.
 *
 * We keep a local mirror of the document. The caller either accepts remote
 * operations into the local log or rejects them by forcing a full replacement
 * with local output.
 */

export type OpItem = number | string

/** Server drops any edit that would push the document past this. Measured, not guessed. */
export const MAX_DOCUMENT_CHARS = 262_144

export type SyncState = 'idle' | 'connecting' | 'connected' | 'error'
export type SyncMode = 'push' | 'pull'

export interface SyncTarget {
  /** wss://host/api/socket/<id> */
  socketUrl: string
  docId: string
  /** The page URL a human would open to see the document. */
  pageUrl: string
}

export class RustpadUrlError extends Error {}

const DOC_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

/** Rustpad itself generates a 6-character id when the hash is empty. */
export function randomDocId(length = 6): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += DOC_ID_ALPHABET[b % DOC_ID_ALPHABET.length]
  return out
}

/**
 * Accepts what a person would paste: `https://host/#doc`, `host/#doc`,
 * `https://host/sub/#doc`, or a bare origin (a document id is then invented,
 * the way rustpad's own frontend does).
 */
export function parseRustpadUrl(input: string): SyncTarget {
  const raw = input.trim()
  if (!raw) throw new RustpadUrlError('Enter a rustpad URL')

  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    throw new RustpadUrlError('Not a valid URL')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new RustpadUrlError('URL must be http or https')
  }

  // Rustpad keeps the document id in the fragment: https://host/#abc123
  let docId = decodeURIComponent(url.hash.replace(/^#/, '')).trim()

  // Directory the app is served from — rustpad resolves `api/socket/<id>`
  // relative to it, so a sub-path deployment keeps working.
  let basePath = url.pathname

  if (!docId) {
    // No fragment: treat a trailing path segment as the id, otherwise invent one.
    const segments = basePath.split('/').filter(Boolean)
    if (!basePath.endsWith('/') && segments.length) {
      docId = segments.pop() ?? ''
      basePath = `/${segments.join('/')}${segments.length ? '/' : ''}`
    } else {
      docId = randomDocId()
    }
  }

  if (!/^[\w.~-]+$/.test(docId)) {
    throw new RustpadUrlError('Document id may only contain letters, digits, - . _ ~')
  }
  if (!basePath.endsWith('/')) basePath += '/'

  const base = new URL(basePath, url.origin)
  const socket = new URL(`api/socket/${encodeURIComponent(docId)}`, base)
  socket.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  const page = new URL(basePath, url.origin)
  page.hash = docId

  return { socketUrl: socket.href, docId, pageUrl: page.href }
}

/** Code-point length — the unit rustpad's operations are measured in. */
export function countChars(text: string): number {
  let n = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    // Skip the low half of a surrogate pair; the pair counts as one.
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) i++
    }
    n++
  }
  return n
}

/** Apply a server operation to our mirror of the document. */
export function applyOperation(doc: string, op: OpItem[]): string {
  const chars = Array.from(doc)
  let out = ''
  let cursor = 0
  for (const item of op) {
    if (typeof item === 'string') {
      out += item
    } else if (item > 0) {
      out += chars.slice(cursor, cursor + item).join('')
      cursor += item
    } else if (item < 0) {
      cursor += -item
    }
  }
  out += chars.slice(cursor).join('')
  return out
}

/**
 * Smallest operation taking `from` to `to`. Log text usually only grows, so
 * the common case is a pure append; anything else (a clear, a filter change)
 * falls back to replacing the document.
 */
export function buildOperation(from: string, to: string): OpItem[] | null {
  if (from === to) return null
  const fromLen = countChars(from)
  if (to.startsWith(from)) {
    const added = to.slice(from.length)
    return fromLen ? [fromLen, added] : [added]
  }
  return buildOverwriteOperation(from, to)
}

/** Clear the current document, then insert `to`, without append optimisation. */
export function buildOverwriteOperation(from: string, to: string): OpItem[] | null {
  if (from === to) return null
  const fromLen = countChars(from)
  if (!to) return fromLen ? [-fromLen] : null
  return fromLen ? [-fromLen, to] : [to]
}

interface ServerMsg {
  History?: { start: number; operations: { id: number; operation: OpItem[] }[] }
  Identity?: number
}

export interface RustpadEvents {
  onState: (state: SyncState, detail?: string) => void
  /** Fired after each acknowledged local push with the server-side size. */
  onPushed: (chars: number) => void
  /** Fired for the initial document and whenever another client changes it. */
  onDocument: (document: string, initial: boolean) => void
}

/**
 * The server sends History immediately after Identity when a document already
 * has content, but sends nothing at all when it is empty. Wait this long for
 * one before assuming the document is blank — pushing too early would make the
 * server transform our replace against history we had not seen, leaving the
 * old text in place.
 */
const HISTORY_GRACE_MS = 400

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000]

/**
 * The server acknowledges an edit by echoing it back as History. If nothing
 * comes back in this long the edit was dropped — which is exactly what happens
 * when a document would exceed the size cap, silently and with no error.
 */
const ACK_TIMEOUT_MS = 10_000

export class RustpadSync {
  private ws: WebSocket | null = null
  private target: SyncTarget | null = null
  private events: RustpadEvents

  /**
   * Our mirror of the server's document. Only ever advanced by applying the
   * operations the server echoes back — never optimistically after a send,
   * or our own echo would be applied twice and every later edit would carry a
   * base length the server rejects.
   */
  private document = ''
  /** Number of operations the server has applied that we know about. */
  private revision = 0
  /** Latest text we have been asked to publish. */
  private desired: string | null = null
  /** Our client id, so we can recognise our own edits in the history. */
  private clientId: number | null = null
  /** One edit may be in flight at a time; OT requires it to be acknowledged. */
  private awaitingAck = false
  private ackTimer: number | null = null
  /** Prevent duplicate completion events when desired already equals the mirror. */
  private desiredReported = false
  /** The next edit must delete the whole mirrored document before inserting. */
  private forceOverwrite = false

  private ready = false
  private graceTimer: number | null = null
  private reconnects = 0
  private closingOnPurpose = false
  private keepAlive = false

  state: SyncState = 'idle'

  constructor(events: RustpadEvents) {
    this.events = events
  }

  getTarget(): SyncTarget | null {
    return this.target
  }

  connect(target: SyncTarget, keepAlive = false): void {
    this.disconnect()
    this.target = target
    this.keepAlive = keepAlive
    this.closingOnPurpose = false
    this.open()
  }

  private open(): void {
    if (!this.target) return
    this.setState('connecting')
    this.document = ''
    this.revision = 0
    this.ready = false
    this.clientId = null
    this.clearAck()
    this.desiredReported = false

    let ws: WebSocket
    try {
      ws = new WebSocket(this.target.socketUrl)
    } catch (err) {
      this.setState('error', err instanceof Error ? err.message : String(err))
      return
    }
    this.ws = ws

    ws.onopen = () => {
      this.reconnects = 0
      this.setState('connected')
      // Give any backlog a moment to arrive before we publish.
      this.graceTimer = window.setTimeout(() => this.markReady(), HISTORY_GRACE_MS)
    }

    ws.onmessage = (event) => {
      let msg: ServerMsg
      try {
        msg = JSON.parse(String(event.data)) as ServerMsg
      } catch {
        return
      }

      if (msg.Identity !== undefined) this.clientId = msg.Identity

      if (msg.History) {
        const wasReady = this.ready
        // A backlog can arrive just after the empty-document grace timer. It
        // is still initial state, not a newer remote edit.
        const initialHistory = this.revision === 0 && msg.History.start === 0
        let acked = false
        let remoteChanged = false
        for (const entry of msg.History.operations) {
          this.document = applyOperation(this.document, entry.operation)
          this.revision++
          // Our own edit coming back is the acknowledgement.
          if (this.awaitingAck && entry.id === this.clientId) {
            this.clearAck()
            acked = true
          } else if (wasReady && entry.id !== this.clientId) {
            remoteChanged = true
          }
        }
        if (acked) this.events.onPushed(countChars(this.document))

        if (!wasReady) {
          // History has landed, so our mirror is accurate and safe to expose.
          this.markReady()
        } else if (initialHistory) {
          this.events.onDocument(this.document, true)
        } else if (remoteChanged) {
          this.events.onDocument(this.document, false)
        }
        // Anything that changed while we were waiting goes out now.
        this.flush()
      }
    }

    ws.onerror = () => {
      // The close handler carries the actionable information; avoid
      // reporting the same failure twice.
    }

    ws.onclose = (event) => {
      this.ws = null
      this.ready = false
      this.clearAck()
      if (this.closingOnPurpose) return

      if (this.keepAlive && this.target && this.reconnects < RECONNECT_DELAYS_MS.length) {
        const delay = RECONNECT_DELAYS_MS[this.reconnects++]
        this.setState('connecting', `Reconnecting in ${delay / 1000}s…`)
        window.setTimeout(() => {
          if (!this.closingOnPurpose) this.open()
        }, delay)
      } else {
        this.setState(
          'error',
          event.wasClean ? 'Connection closed' : 'Connection lost — check the URL and that the server is reachable',
        )
      }
    }
  }

  private markReady(): void {
    if (this.graceTimer !== null) {
      clearTimeout(this.graceTimer)
      this.graceTimer = null
    }
    if (this.ready) return
    this.ready = true
    this.events.onDocument(this.document, true)
    this.flush()
  }

  /** Publish `text` as the document contents. */
  push(text: string): void {
    if (text !== this.desired) this.desiredReported = false
    this.desired = text
    if (this.ready) this.flush()
  }

  /** Reject remote contents by clearing the document before publishing `text`. */
  overwrite(text: string): void {
    if (text !== this.desired) this.desiredReported = false
    this.desired = text
    this.forceOverwrite = true
    if (this.ready) this.flush()
  }

  /** Make a received document the local baseline without echoing it back. */
  adoptDocument(text: string): void {
    this.desired = text
    this.desiredReported = true
  }

  private flush(): void {
    if (!this.ready || this.desired === null) return
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    // OT allows one unacknowledged edit at a time; the ack handler re-runs this.
    if (this.awaitingAck) return

    const op = this.forceOverwrite
      ? buildOverwriteOperation(this.document, this.desired)
      : buildOperation(this.document, this.desired)
    if (!op) {
      if (!this.desiredReported) {
        this.desiredReported = true
        this.events.onPushed(countChars(this.document))
      }
      this.forceOverwrite = false
      return
    }
    this.desiredReported = true
    this.forceOverwrite = false

    // Arm the ack state *before* sending: the echo must never be able to
    // arrive while we still look unacknowledged.
    this.awaitingAck = true
    this.ackTimer = window.setTimeout(() => {
      this.awaitingAck = false
      this.ackTimer = null
      this.setState(
        'error',
        'The server ignored the edit — the document is probably over its size limit',
      )
    }, ACK_TIMEOUT_MS)

    this.ws.send(JSON.stringify({ Edit: { revision: this.revision, operation: op } }))
  }

  private clearAck(): void {
    this.awaitingAck = false
    if (this.ackTimer !== null) {
      clearTimeout(this.ackTimer)
      this.ackTimer = null
    }
  }

  disconnect(): void {
    this.closingOnPurpose = true
    this.clearAck()
    if (this.graceTimer !== null) {
      clearTimeout(this.graceTimer)
      this.graceTimer = null
    }
    const ws = this.ws
    this.ws = null
    this.ready = false
    this.desired = null
    this.desiredReported = false
    this.forceOverwrite = false
    this.keepAlive = false
    this.reconnects = 0
    if (ws && ws.readyState <= WebSocket.OPEN) ws.close()
    this.setState('idle')
  }

  dispose(): void {
    this.disconnect()
    this.target = null
  }

  private setState(state: SyncState, detail?: string): void {
    this.state = state
    this.events.onState(state, detail)
  }
}

/**
 * Rustpad silently drops edits that would exceed its cap, so trim to the last
 * whole lines that fit and say so in a header rather than failing quietly.
 */
export function fitToLimit(
  text: string,
  limit = MAX_DOCUMENT_CHARS,
): { text: string; truncated: boolean; droppedLines: number } {
  if (countChars(text) <= limit) {
    return { text, truncated: false, droppedLines: 0 }
  }

  const lines = text.split('\n')
  const kept: string[] = []
  let size = 0
  // Reserve room for the notice we prepend.
  const budget = limit - 200

  for (let i = lines.length - 1; i >= 0; i--) {
    const cost = countChars(lines[i]) + 1
    if (size + cost > budget) break
    kept.unshift(lines[i])
    size += cost
  }

  const dropped = lines.length - kept.length
  const notice =
    `... ${dropped.toLocaleString()} earlier line(s) omitted — ` +
    `rustpad caps a document at ${MAX_DOCUMENT_CHARS.toLocaleString()} characters ...\n`

  return { text: notice + kept.join('\n'), truncated: true, droppedLines: dropped }
}
