import { LineSplitter } from './lineSplitter'
import type {
  ConnectionState,
  InputSignals,
  OutputSignals,
  PortConfig,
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

  constructor(events: SerialEvents) {
    this.events = events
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

    this.closing = false
    this.setState('connecting')
    try {
      await port.open({
        baudRate: config.baudRate,
        dataBits: config.dataBits,
        stopBits: config.stopBits,
        parity: config.parity,
        flowControl: config.flowControl,
        bufferSize: config.bufferSize,
      })
    } catch (err) {
      this.setState('error', errText(err))
      throw err
    }

    this.port = port
    this.rxBytes = 0
    this.txBytes = 0
    this.splitter.reset()
    this.events.onSystem(
      `Port opened — ${describePort(port)} @ ${config.baudRate} ` +
        `${config.dataBits}${config.parity[0].toUpperCase()}${config.stopBits}` +
        `${config.flowControl === 'hardware' ? ' RTS/CTS' : ''}`,
    )

    // This is what gtkterm's "port open" actually does: drive DTR / RTS.
    // Plenty of boards (ESP32, CH340 debug adapters, legacy modem cables)
    // stay silent until these lines are asserted.
    await this.applySignals(signals)

    this.setState('connected')
    this.startSignalPolling()
    void this.readLoop()
  }

  /** Cancel the reader first so the read loop exits, otherwise close() hangs forever. */
  async disconnect(): Promise<void> {
    if (!this.port || this.state === 'disconnected') return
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
    if (isSerialSupported()) {
      navigator.serial.removeEventListener('disconnect', this.handleUnplug)
    }
  }

  // ── internals ───────────────────────────────────────────

  private async readLoop(): Promise<void> {
    while (this.port?.readable && !this.closing) {
      const reader = this.port.readable.getReader()
      this.reader = reader
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (!value?.byteLength) continue
          this.rxBytes += value.byteLength
          const lines = this.splitter.push(value)
          if (lines.length) this.events.onLines(lines)
          this.events.onBytes(this.rxBytes, this.txBytes)
        }
      } catch (err) {
        // Unplugged device or a framing/overflow error lands here.
        if (!this.closing) {
          this.events.onSystem(`Read aborted: ${errText(err)}`)
          this.setState('error', errText(err))
        }
        break
      } finally {
        try {
          reader.releaseLock()
        } catch {
          /* Already released. */
        }
        if (this.reader === reader) this.reader = null
      }
    }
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
    this.stopSignalPolling()
    this.events.onSystem('Device disconnected (unplugged or powered off)')
    this.events.onInputSignals({ ...IDLE_INPUT_SIGNALS })
    this.port = null
    this.reader = null
    this.setState('disconnected')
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
