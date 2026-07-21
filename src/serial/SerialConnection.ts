import { LineSplitter } from './lineSplitter'
import { DEFAULT_RECONNECT } from '../types'
import type {
  ConnectionState,
  InputSignals,
  OutputSignals,
  PortConfig,
  ReconnectOptions,
} from '../types'

export interface SerialEvents {
  onLines: (lines: string[]) => void
  onState: (state: ConnectionState, detail?: string) => void
  onSystem: (message: string) => void
  onInputSignals: (signals: InputSignals) => void
  onBytes: (rx: number, tx: number) => void
}

const IDLE_INPUT_SIGNALS: InputSignals = {
  clearToSend: false,
  dataSetReady: false,
  dataCarrierDetect: false,
  ringIndicator: false,
}

/**
 * Line-level faults, which Web Serial reports by erroring the read stream.
 * The port stays usable — taking a fresh reader resumes it. A break condition
 * in particular is just the far end holding TX low, which is exactly what a
 * device does while it is reset or powered down, so it must not end the
 * session.
 */
const RECOVERABLE_READ_ERRORS = new Set([
  'BreakError',
  'FramingError',
  'ParityError',
  'BufferOverrunError',
])

/**
 * How long a run of line faults may continue before we treat the link as dead.
 * Generous on purpose: a board being reset or power-cycled holds TX low for
 * anywhere up to a few seconds, and recovering by itself is far more useful
 * than making someone reconnect by hand.
 */
const READ_FAULT_GIVE_UP_MS = 30_000
/** Retry backoff, growing per consecutive fault so a stuck line idles cheaply. */
const READ_ERROR_BACKOFF_MS = 100
const READ_ERROR_BACKOFF_MAX_MS = 1_000

function errName(err: unknown): string {
  return (err as { name?: string } | null)?.name ?? 'Error'
}

function isRecoverableReadError(err: unknown): boolean {
  return RECOVERABLE_READ_ERRORS.has(errName(err))
}

/** Chrome rejects open() on an already-open port with InvalidStateError. */
function isAlreadyOpenError(err: unknown): boolean {
  return errName(err) === 'InvalidStateError'
}

export function isSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator
}

/** Ports have no name we can read, so build a label out of the USB VID/PID. */
export function describePort(port: SerialPort): string {
  const info = port.getInfo()
  if (info.usbVendorId == null) return 'Serial device (built-in / virtual)'
  const hex = (n: number) => n.toString(16).padStart(4, '0').toUpperCase()
  return `USB ${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}`
}

export class SerialConnection {
  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private splitter = new LineSplitter()
  private signalTimer: number | null = null
  private rxBytes = 0
  private txBytes = 0
  /** Set while tearing down on purpose, so we can tell "user disconnected"
   *  apart from "cable got yanked". */
  private closing = false

  state: ConnectionState = 'disconnected'

  private events: SerialEvents
  /** Overridable so tests do not have to wait out the real deadline. */
  private giveUpAfterMs: number

  /** Everything needed to re-establish the same link without asking the user. */
  private lastConnection: {
    port: SerialPort
    config: PortConfig
    signals: OutputSignals
  } | null = null
  private reconnectOptions: ReconnectOptions = { ...DEFAULT_RECONNECT }
  private reconnectTimer: number | null = null
  private reconnectAttempt = 0

  constructor(events: SerialEvents, giveUpAfterMs = READ_FAULT_GIVE_UP_MS) {
    this.events = events
    this.giveUpAfterMs = giveUpAfterMs
    if (isSerialSupported()) {
      navigator.serial.addEventListener('disconnect', this.handleUnplug)
    }
  }

  /**
   * Open the browser's port picker. The browser will not let us open a device
   * by path (/dev/ttyS1); the user has to pick it from the prompt.
   */
  async requestPort(): Promise<SerialPort | null> {
    if (!isSerialSupported()) {
      throw new Error('Web Serial API unavailable — use Chrome or Edge')
    }
    try {
      return await navigator.serial.requestPort()
    } catch {
      // User dismissed the picker; not an error.
      return null
    }
  }

  /** Ports authorised earlier. They survive a reload, so we can reconnect without a prompt. */
  async listGrantedPorts(): Promise<SerialPort[]> {
    if (!isSerialSupported()) return []
    return navigator.serial.getPorts()
  }

  getPort(): SerialPort | null {
    return this.port
  }

  async connect(
    port: SerialPort,
    config: PortConfig,
    signals: OutputSignals,
  ): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') return

    // A manual connect supersedes any retry that was already scheduled.
    this.cancelReconnect()
    this.reconnectAttempt = 0
    this.lastConnection = { port, config, signals }
    await this.openAndRead(false)
  }

  /** Turn automatic reconnection on or off. Takes effect from the next loss. */
  setReconnect(options: ReconnectOptions): void {
    this.reconnectOptions = { ...options }
    if (!options.enabled) this.cancelReconnect()
  }

  /**
   * Open the remembered port and start reading. When `retry` is set this is an
   * automatic attempt: failures feed back into the retry schedule instead of
   * throwing, and the log stays quiet about attempts after the first.
   */
  private async openAndRead(retry: boolean): Promise<void> {
    const target = this.lastConnection
    if (!target) return
    const { port, config, signals } = target

    this.closing = false
    this.setState('connecting')

    const options: SerialOptions = {
      baudRate: config.baudRate,
      dataBits: config.dataBits,
      stopBits: config.stopBits,
      parity: config.parity,
      flowControl: config.flowControl,
      bufferSize: config.bufferSize,
    }

    try {
      await this.openPort(port, options)
    } catch (err) {
      if (this.reconnectOptions.enabled && this.lastConnection) {
        // Only the first failure of a run is worth saying out loud; a device
        // that is still away would repeat it on every interval.
        if (!retry) this.events.onSystem(`Could not open the port: ${errText(err)}`)
        this.scheduleReconnect()
        return
      }
      this.setState('error', errText(err))
      throw err
    }

    this.port = port
    this.rxBytes = 0
    this.txBytes = 0
    this.splitter.reset()

    const summary =
      `${describePort(port)} @ ${config.baudRate} ` +
      `${config.dataBits}${config.parity[0].toUpperCase()}${config.stopBits}` +
      `${config.flowControl === 'hardware' ? ' RTS/CTS' : ''}`
    this.events.onSystem(
      retry
        ? `Reconnected after ${this.reconnectAttempt} attempt(s) — ${summary}`
        : `Port opened — ${summary}`,
    )
    this.reconnectAttempt = 0

    // This is what gtkterm's "port open" actually does: drive DTR / RTS.
    // Plenty of boards (ESP32, CH340 debug adapters, legacy modem cables)
    // stay silent until these lines are asserted.
    await this.applySignals(signals)

    this.setState('connected')
    this.startSignalPolling()
    void this.readLoop()
  }

  private async openPort(port: SerialPort, options: SerialOptions): Promise<void> {
    try {
      await port.open(options)
    } catch (err) {
      if (!isAlreadyOpenError(err)) throw err
      // A port left open by a session that ended badly rejects open(). Close
      // it and try once more rather than making the user reload the page.
      await port.close()
      await port.open(options)
      this.events.onSystem('Reopened a port that was still held open')
    }
  }

  private scheduleReconnect(): void {
    const { enabled, intervalMs, maxAttempts } = this.reconnectOptions
    if (!enabled || !this.lastConnection || this.closing) {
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
      void this.openAndRead(true)
    }, intervalMs)
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  /** Cancel the reader first so the read loop exits, otherwise close() hangs forever. */
  async disconnect(): Promise<void> {
    // Disconnecting by hand is an explicit intent: stop retrying and forget
    // the target, so nothing reconnects behind the user's back.
    this.cancelReconnect()
    this.lastConnection = null
    this.reconnectAttempt = 0

    if (!this.port) {
      // Nothing is open — we were most likely waiting out a retry interval.
      if (this.state !== 'disconnected') this.setState('disconnected')
      return
    }
    if (this.state === 'disconnected') return
    this.closing = true
    this.setState('disconnecting')
    this.stopSignalPolling()

    try {
      // Drop DTR/RTS on the way out — the counterpart to gtkterm's "port close".
      await this.port.setSignals({
        dataTerminalReady: false,
        requestToSend: false,
        break: false,
      })
    } catch {
      /* Device may already be gone. */
    }

    try {
      await this.reader?.cancel()
    } catch {
      /* cancel() itself can throw if the stream already errored. */
    }

    // readLoop's finally block releases the lock; give it a tick to get there.
    await new Promise<void>((r) => setTimeout(r, 0))

    try {
      await this.port.close()
      this.events.onSystem('Port closed')
    } catch (err) {
      this.events.onSystem(`Failed to close port: ${errText(err)}`)
    }

    // Hand over the trailing partial line too.
    const tail = this.splitter.flush()
    if (tail.length) this.events.onLines(tail)

    this.port = null
    this.reader = null
    this.events.onInputSignals({ ...IDLE_INPUT_SIGNALS })
    this.setState('disconnected')
  }

  async write(data: string): Promise<void> {
    if (!this.port?.writable) throw new Error('Port is not connected')
    const writer = this.port.writable.getWriter()
    try {
      const bytes = new TextEncoder().encode(data)
      await writer.write(bytes)
      this.txBytes += bytes.byteLength
      this.events.onBytes(this.rxBytes, this.txBytes)
    } finally {
      writer.releaseLock()
    }
  }

  /** Drive the DTR / RTS / break output lines. */
  async applySignals(signals: OutputSignals): Promise<void> {
    if (!this.port) return
    try {
      await this.port.setSignals({
        dataTerminalReady: signals.dataTerminalReady,
        requestToSend: signals.requestToSend,
        break: signals.break,
      })
    } catch (err) {
      this.events.onSystem(`Failed to set control signals: ${errText(err)}`)
    }
  }

  /** Pulse a break condition (TX held low), i.e. gtkterm's "Send break". */
  async sendBreak(ms = 250): Promise<void> {
    if (!this.port) return
    await this.port.setSignals({ break: true })
    await new Promise((r) => setTimeout(r, ms))
    await this.port.setSignals({ break: false })
    this.events.onSystem(`Break sent (${ms}ms)`)
  }

  dispose(): void {
    this.stopSignalPolling()
    this.cancelReconnect()
    this.lastConnection = null
    if (isSerialSupported()) {
      navigator.serial.removeEventListener('disconnect', this.handleUnplug)
    }
  }

  // ── internals ───────────────────────────────────────────

  private async readLoop(): Promise<void> {
    /** Consecutive line faults; any successful read clears the run. */
    let faults = 0
    /** When the current run began, for the give-up deadline. */
    let faultStartedAt = 0

    while (this.port?.readable && !this.closing) {
      const reader = this.port.readable.getReader()
      this.reader = reader
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (!value?.byteLength) continue
          if (faults) {
            this.events.onSystem(`Line recovered after ${faults} fault(s)`)
            faults = 0
            faultStartedAt = 0
          }
          this.rxBytes += value.byteLength
          const lines = this.splitter.push(value)
          if (lines.length) this.events.onLines(lines)
          this.events.onBytes(this.rxBytes, this.txBytes)
        }
      } catch (err) {
        if (this.closing) break

        if (!isRecoverableReadError(err)) {
          // The device itself is gone; port.readable is about to be null.
          this.events.onSystem(`Read failed: ${errText(err)}`)
          break
        }

        faults++
        if (!faultStartedAt) faultStartedAt = Date.now()
        const elapsed = Date.now() - faultStartedAt
        if (elapsed >= this.giveUpAfterMs) {
          this.events.onSystem(
            `${errName(err)} persisted for ${Math.round(elapsed / 1000)}s — ` +
              'the line looks dead, disconnecting',
          )
          break
        }
        // Announce the first fault only. A device held in reset produces a
        // continuous break condition and would otherwise flood the log.
        if (faults === 1) {
          this.events.onSystem(
            `${errName(err)} on the line — retrying (a device reset looks like this)`,
          )
        }
        await new Promise((r) =>
          setTimeout(r, Math.min(READ_ERROR_BACKOFF_MS * faults, READ_ERROR_BACKOFF_MAX_MS)),
        )
      } finally {
        try {
          reader.releaseLock()
        } catch {
          /* Already released. */
        }
        if (this.reader === reader) this.reader = null
      }
    }

    // We got here without disconnect() being called, so the device went away.
    if (!this.closing) {
      await this.handleConnectionLost('Connection lost — port closed, ready to reconnect')
    }
  }

  /**
   * Tear down after an unexpected loss. Closing the port is the important
   * part: leaving it open makes every later open() fail with InvalidStateError,
   * which is what previously forced a page reload to reconnect.
   */
  private async handleConnectionLost(reason: string): Promise<void> {
    this.stopSignalPolling()
    const port = this.port
    this.port = null
    this.reader = null

    if (port) {
      try {
        await port.close()
      } catch {
        /* Device may already be gone — nothing left to release. */
      }
    }

    const tail = this.splitter.flush()
    if (tail.length) this.events.onLines(tail)

    this.events.onInputSignals({ ...IDLE_INPUT_SIGNALS })
    this.events.onSystem(reason)

    if (this.reconnectOptions.enabled && this.lastConnection && !this.closing) {
      this.scheduleReconnect()
      return
    }
    // 'disconnected', not 'error': the port is clean and Connect works again.
    this.setState('disconnected')
  }

  /** Input signals (CTS/DSR/DCD/RI) fire no events, so poll them. */
  private startSignalPolling(): void {
    this.stopSignalPolling()
    const poll = async () => {
      if (!this.port || this.state !== 'connected') return
      try {
        const s = await this.port.getSignals()
        this.events.onInputSignals({
          clearToSend: s.clearToSend,
          dataSetReady: s.dataSetReady,
          dataCarrierDetect: s.dataCarrierDetect,
          ringIndicator: s.ringIndicator,
        })
      } catch {
        /* Throws while disconnecting; ignore. */
      }
    }
    void poll()
    this.signalTimer = window.setInterval(poll, 500)
  }

  private stopSignalPolling(): void {
    if (this.signalTimer !== null) {
      clearInterval(this.signalTimer)
      this.signalTimer = null
    }
  }

  /** The device was physically unplugged. */
  private handleUnplug = (event: Event): void => {
    const target = (event as unknown as { target: SerialPort }).target
    if (target !== this.port) return
    void this.handleConnectionLost('Device disconnected (unplugged or powered off)')
  }

  private setState(state: ConnectionState, detail?: string): void {
    this.state = state
    this.events.onState(state, detail)
  }
}

function errText(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
