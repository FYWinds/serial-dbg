export type LogLevel =
  | 'trace'
  | 'debug'
  | 'info'
  | 'notice'
  | 'warn'
  | 'error'
  | 'fatal'
  | 'unknown'

export const LOG_LEVELS: LogLevel[] = [
  'trace',
  'debug',
  'info',
  'notice',
  'warn',
  'error',
  'fatal',
  'unknown',
]

/** Where a line came from: read from the device, sent by us, or locally generated. */
export type LogSource = 'rx' | 'tx' | 'sys'

export type ConnectionTransport = 'serial' | 'websocket'
export const DEFAULT_WEBSOCKET_URL = 'ws://127.0.0.1:4523'

export interface LogEntry {
  /** Monotonic, never reused. Used as the render key and for search anchoring. */
  id: number
  /** Local receive time (epoch ms). */
  ts: number
  /** ANSI-stripped text. This is what gets displayed and searched. */
  text: string
  /** Original line including ANSI escapes, used by the "raw" export. */
  raw: string
  level: LogLevel
  source: LogSource
  /** Heuristically extracted key/value pairs, used to build filter facets. */
  fields: Record<string, string>
}

/** Port parameters, mirrors Web Serial's SerialOptions. */
export interface PortConfig {
  baudRate: number
  dataBits: 7 | 8
  stopBits: 1 | 2
  parity: 'none' | 'even' | 'odd'
  flowControl: 'none' | 'hardware'
  bufferSize: number
}

export const DEFAULT_PORT_CONFIG: PortConfig = {
  baudRate: 115200,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
  flowControl: 'none',
  bufferSize: 65536,
}

export const BAUD_RATES = [
  300, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400, 460800,
  500000, 921600, 1000000, 1500000, 2000000, 3000000,
]

/**
 * Outgoing control lines (DTR / RTS). These are the toggles in gtkterm's
 * "Control signals" panel: asserting them on open is what makes a lot of
 * boards actually start talking.
 */
export interface OutputSignals {
  dataTerminalReady: boolean
  requestToSend: boolean
  /** Hold TX low (break condition) — gtkterm's "Send break". */
  break: boolean
}

/** Incoming control lines. Read-only, no events, must be polled. */
export interface InputSignals {
  clearToSend: boolean
  dataSetReady: boolean
  dataCarrierDetect: boolean
  ringIndicator: boolean
}

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'disconnecting'
  /** Waiting out the interval before the next automatic retry. */
  | 'reconnecting'
  | 'error'

export interface ReconnectOptions {
  enabled: boolean
  intervalMs: number
  /** 0 means keep trying forever. */
  maxAttempts: number
}

export const DEFAULT_RECONNECT: ReconnectOptions = {
  enabled: false,
  intervalMs: 5000,
  maxAttempts: 0,
}

export const RECONNECT_INTERVALS = [2000, 5000, 10000, 30000]

/** Line terminator appended to whatever we transmit. */
export type LineEnding = 'crlf' | 'lf' | 'cr' | 'none'

export const LINE_ENDING_BYTES: Record<LineEnding, string> = {
  crlf: '\r\n',
  lf: '\n',
  cr: '\r',
  none: '',
}
