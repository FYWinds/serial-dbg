import type { ConnectionState, InputSignals } from '../types'

export interface ConnectionEvents {
  onLines: (lines: string[]) => void
  onState: (state: ConnectionState, detail?: string) => void
  onSystem: (message: string) => void
  onInputSignals: (signals: InputSignals) => void
  onBytes: (rx: number, tx: number) => void
}

export const IDLE_INPUT_SIGNALS: Readonly<InputSignals> = {
  clearToSend: false,
  dataSetReady: false,
  dataCarrierDetect: false,
  ringIndicator: false,
}
