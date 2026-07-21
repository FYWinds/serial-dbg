/**
 * Reassembles the serial byte stream into whole lines.
 *
 * Read boundaries have nothing to do with line boundaries — one read() may hand
 * you half a line or three and a half, and a multi-byte UTF-8 character can be
 * split across two reads. So decoding has to be streaming and the line buffer
 * has to survive across chunks.
 */
export class LineSplitter {
  private decoder = new TextDecoder('utf-8', { fatal: false })
  private pending = ''

  /** Feed a chunk, get back whatever complete lines it completed (no terminators). */
  push(chunk: Uint8Array): string[] {
    this.pending += this.decoder.decode(chunk, { stream: true })
    return this.drain(false)
  }

  /** Call when the connection ends to emit the trailing partial line. */
  flush(): string[] {
    this.pending += this.decoder.decode()
    return this.drain(true)
  }

  private drain(final: boolean): string[] {
    let buf = this.pending
    let carry = ''
    // A trailing \r might be the first half of a \r\n that the read boundary
    // cut in two. Hold it back, or the next chunk's \n produces a phantom
    // empty line.
    if (!final && buf.endsWith('\r')) {
      carry = '\r'
      buf = buf.slice(0, -1)
    }

    // \r\n, \n and a lone \r all terminate a line; \r\n has to be matched as
    // one unit for the same reason.
    const parts = buf.split(/\r\n|\n|\r/)
    // The last element is whatever follows the final terminator — the
    // not-yet-terminated remainder.
    const remainder = parts.pop() ?? ''

    if (final) {
      this.pending = ''
      if (remainder) parts.push(remainder)
    } else {
      this.pending = remainder + carry
    }
    return parts
  }

  reset(): void {
    this.decoder = new TextDecoder('utf-8', { fatal: false })
    this.pending = ''
  }

  /** Buffered text that has not formed a line yet. */
  get partial(): string {
    return this.pending
  }
}
