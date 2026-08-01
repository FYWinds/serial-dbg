import { DEFAULT_RECONNECT } from '../types'
import type { ConnectionState, ReconnectOptions } from '../types'
import { IDLE_INPUT_SIGNALS } from './ConnectionEvents'
import type { ConnectionEvents } from './ConnectionEvents'
import { LineSplitter } from './lineSplitter'

export function normalizeWebSocketUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) throw new Error('WebSocket URL is required')
  const parsed = new URL(trimmed.includes('://') ? trimmed : `ws://${trimmed}`)
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new Error('WebSocket URL must use ws:// or wss://')
  }
  return parsed.href
}

export class WebSocketConnection {
  private socket: WebSocket | null = null
  private splitter = new LineSplitter()
  private rxBytes = 0
  private txBytes = 0
  private closing = false
  private lastUrl: string | null = null
  private reconnectOptions: ReconnectOptions = { ...DEFAULT_RECONNECT }
  private reconnectTimer: number | null = null
  private reconnectAttempt = 0
  private events: ConnectionEvents

  state: ConnectionState = 'disconnected'

  constructor(events: ConnectionEvents) {
    this.events = events
  }

  async connect(value: string): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return
    this.cancelReconnect()
    this.reconnectAttempt = 0
    this.lastUrl = normalizeWebSocketUrl(value)
    await this.open(false)
  }

  setReconnect(options: ReconnectOptions): void {
    this.reconnectOptions = { ...options }
    if (!options.enabled) this.cancelReconnect()
  }

  private async open(retry: boolean): Promise<void> {
    const url = this.lastUrl
    if (!url) return

    this.closing = false
    this.setState('connecting')

    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch (err) {
      this.handleOpenFailure(err, retry)
      return
    }

    socket.binaryType = 'arraybuffer'
    this.socket = socket

    try {
      await waitForOpen(socket)
    } catch (err) {
      if (this.socket === socket) this.socket = null
      this.handleOpenFailure(err, retry)
      return
    }

    if (this.socket !== socket || this.closing) {
      socket.close()
      return
    }

    this.rxBytes = 0
    this.txBytes = 0
    this.splitter.reset()
    this.events.onBytes(0, 0)
    this.events.onInputSignals({ ...IDLE_INPUT_SIGNALS })

    socket.onmessage = (event) => this.handleMessage(event.data)
    socket.onclose = (event) => void this.handleConnectionLost(socket, event)
    socket.onerror = () => {
      // Browsers expose no useful error detail; the following close event owns recovery.
    }

    this.events.onSystem(
      retry
        ? `WebSocket reconnected after ${this.reconnectAttempt} attempt(s) — ${url}`
        : `WebSocket opened — ${url}`,
    )
    this.reconnectAttempt = 0
    this.setState('connected')
  }

  private handleOpenFailure(err: unknown, retry: boolean): void {
    const message = errText(err)
    if (this.reconnectOptions.enabled && this.lastUrl) {
      if (!retry) this.events.onSystem(`Could not open WebSocket: ${message}`)
      this.scheduleReconnect()
      return
    }
    this.setState('error', message)
    throw err instanceof Error ? err : new Error(message)
  }

  private handleMessage(data: unknown): void {
    let bytes: Uint8Array
    if (typeof data === 'string') {
      bytes = new TextEncoder().encode(data)
    } else if (data instanceof ArrayBuffer) {
      bytes = new Uint8Array(data)
    } else if (ArrayBuffer.isView(data)) {
      bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    } else {
      this.events.onSystem('Ignored unsupported WebSocket message type')
      return
    }

    this.rxBytes += bytes.byteLength
    const lines = this.splitter.push(bytes)
    if (lines.length) this.events.onLines(lines)
    this.events.onBytes(this.rxBytes, this.txBytes)
  }

  private async handleConnectionLost(socket: WebSocket, event: CloseEvent): Promise<void> {
    if (this.socket !== socket) return
    this.socket = null
    if (this.closing) return

    const tail = this.splitter.flush()
    if (tail.length) this.events.onLines(tail)
    const detail = event.reason ? `: ${event.reason}` : ` (code ${event.code})`
    this.events.onSystem(`WebSocket closed${detail}`)

    if (this.reconnectOptions.enabled && this.lastUrl) {
      this.scheduleReconnect()
      return
    }
    this.setState('disconnected')
  }

  private scheduleReconnect(): void {
    const { enabled, intervalMs, maxAttempts } = this.reconnectOptions
    if (!enabled || !this.lastUrl || this.closing) {
      this.setState('disconnected')
      return
    }
    if (maxAttempts > 0 && this.reconnectAttempt >= maxAttempts) {
      this.events.onSystem(`Gave up after ${this.reconnectAttempt} reconnect attempts`)
      this.setState('disconnected')
      return
    }

    this.reconnectAttempt++
    this.setState(
      'reconnecting',
      `attempt ${this.reconnectAttempt}, retrying every ${Math.round(intervalMs / 1000)}s`,
    )
    this.cancelReconnect()
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null
      void this.open(true)
    }, intervalMs)
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  async disconnect(): Promise<void> {
    this.cancelReconnect()
    this.lastUrl = null
    this.reconnectAttempt = 0

    const socket = this.socket
    this.socket = null
    if (!socket) {
      if (this.state !== 'disconnected') this.setState('disconnected')
      return
    }

    this.closing = true
    this.setState('disconnecting')
    if (socket.readyState < WebSocket.CLOSING) {
      const { promise, resolve } = Promise.withResolvers<void>()
      const timer = window.setTimeout(resolve, 500)
      socket.addEventListener(
        'close',
        () => {
          clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
      socket.close(1000, 'Client disconnect')
      await promise
    }

    const tail = this.splitter.flush()
    if (tail.length) this.events.onLines(tail)
    this.events.onSystem('WebSocket closed')
    this.events.onInputSignals({ ...IDLE_INPUT_SIGNALS })
    this.closing = false
    this.setState('disconnected')
  }

  async write(data: string): Promise<void> {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      throw new Error('WebSocket is not connected')
    }
    const bytes = new TextEncoder().encode(data)
    this.socket.send(bytes)
    this.txBytes += bytes.byteLength
    this.events.onBytes(this.rxBytes, this.txBytes)
  }

  dispose(): void {
    this.cancelReconnect()
    this.lastUrl = null
    this.closing = true
    const socket = this.socket
    this.socket = null
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close()
  }

  private setState(state: ConnectionState, detail?: string): void {
    this.state = state
    this.events.onState(state, detail)
  }
}

function waitForOpen(socket: WebSocket): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>()
  const cleanup = () => {
    socket.removeEventListener('open', onOpen)
    socket.removeEventListener('error', onError)
    socket.removeEventListener('close', onClose)
  }
  const onOpen = () => {
    cleanup()
    resolve()
  }
  const onError = () => {
    cleanup()
    reject(new Error(`WebSocket connection failed: ${socket.url}`))
  }
  const onClose = (event: CloseEvent) => {
    cleanup()
    reject(new Error(`WebSocket closed before opening (code ${event.code})`))
  }
  socket.addEventListener('open', onOpen)
  socket.addEventListener('error', onError)
  socket.addEventListener('close', onClose)
  return promise
}

function errText(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
