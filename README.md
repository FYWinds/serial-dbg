<div align="center">

<img src="./public/favicon.svg" alt="serial-dbg logo" width="64" height="64" />

# serial-dbg

**A modern browser-based UART & WebSocket serial log viewer** — automatic key extraction, click-to-filter facets, syntax highlighting, hardware signal control, and Rustpad sync. Zero backend required.

[![Live App](https://img.shields.io/badge/Live%20App-sdbg.fyw.fyi-0ea5e9?style=for-the-badge&logo=googlechrome&logoColor=white)](https://sdbg.fyw.fyi)
[![Vue 3](https://img.shields.io/badge/Vue-3.5-42b883?style=for-the-badge&logo=vuedotjs&logoColor=white)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)

**[Open live app at sdbg.fyw.fyi →](https://sdbg.fyw.fyi)**

<br />

<img src="./docs/preview.png" alt="serial-dbg screenshot" width="100%" />

</div>

---

## Highlights

- **Dual Transports** — Connect directly to USB-to-UART hardware via **Web Serial** or stream from emulators / bridges (e.g. QEMU UART) over **WebSocket**.
- **Automatic Structure & Facets** — Format-agnostic heuristic parser detects log levels, timestamps, tags, `key=value`, `key: value`, logfmt, JSON objects, and source locations, turning them into instant sidebar filters.
- **Hardware Control Signals** — Drive `DTR` / `RTS`, pulse a 250 ms `BRK` condition, and monitor incoming `CTS` / `DSR` / `DCD` / `RI` lines in real time.
- **Built for High Throughput** — Virtualized log viewport (`100k`-line ring buffer), `requestAnimationFrame` ingestion batching for 3 Mbps bursts, auto-reconnect, and automatic Web Serial line-fault recovery across board resets.
- **Fast Search & Filtering** — Substring, regex (`.*`), case-sensitive (`Aa`), whole-word (`ab|`), match-only mode, quick `Exclude…` muting, and `⌥`-click level isolation.
- **Export & Rustpad Sync** — Copy or download filtered/full logs as `.log`, `.json`, `.csv`, or ANSI-preserving `.raw`, or push/pull directly with a [Rustpad](https://github.com/ekzhang/rustpad) document over OT.
- **Dark & Light Themes** — Refined obsidian dark mode for lab benches and crisp daylight light mode, with preferences persisted locally.

---

## Live Deployment

Use the hosted static build directly in your browser (HTTPS enabled for Web Serial):

> **https://sdbg.fyw.fyi**

> [!NOTE]
> Connecting to an unencrypted local `ws://127.0.0.1:4523` WebSocket endpoint from an `https://` origin is blocked by browser mixed-content rules — use local `pnpm dev` for `ws://` targets, or `wss://` for hosted deployments.

---

## Quick Start

```bash
git clone https://github.com/FYWinds/serial-dbg.git
cd serial-dbg
pnpm install
pnpm dev      # http://localhost:5173
pnpm build    # type-check (vue-tsc) + static production bundle in dist/
```

In development mode (`pnpm dev`), the empty state includes one-click **Load sample session** / **Stress test (2.5k lines)** seed buttons, and DevTools exposes `window.__uart3dbg` and `window.__uart3dbgSeed`:

```js
window.__uart3dbg.append(['[INFO] boot: ready baud=115200 status=ok'])
window.__uart3dbgSeed.stress(5000)
```

---

## Connection Modes & Hardware Signals

| Transport | Browser Support | Notes |
| --- | --- | --- |
| **Web Serial** | Desktop Chrome, Edge, Opera (`https://` or `localhost`) | Browser permission prompt grants persistent port access across visits (labeled by USB `VID:PID`). |
| **WebSocket** | All modern desktop browsers | Connects to binary/text serial bridges (default `ws://127.0.0.1:4523`). |

### Linux Permissions

On Linux, grant your user read/write access to serial devices (typically via `dialout`):

```bash
sudo usermod -aG dialout "$USER"   # log out and back in
```

### Control Signals & Framing

Click **`8N1`** in the header to configure data bits (`7`/`8`), parity (`None`/`Even`/`Odd`), stop bits (`1`/`2`), and hardware flow control (`RTS/CTS`).

The inline LED bank mirrors traditional terminal emulators (`gtkterm`):
- **`DTR` / `RTS`** — Interactive outgoing switches (both asserted by default on open so ESP32 / CH340 / CP2102 boards start transmitting immediately; dropped cleanly on disconnect). State is persisted in `localStorage`.
- **`BRK`** — Sends a 250 ms break condition (TX held low).
- **`CTS` / `DSR` / `DCD` / `RI`** — Incoming status lamps, polled twice per second.

### Resilience

- **Auto-reconnect** — Enable `Auto` with a `2s` / `5s` / `10s` / `30s` interval to automatically recover dropped serial or WebSocket links. Manual disconnect always cancels retries.
- **Line-fault recovery** — Break conditions, framing/parity errors, and buffer overruns during board resets or power cycles are retried automatically with backoff for up to 30 seconds without dropping your session.

---

## Automatic Key Extraction & Parsing

Every incoming line is heuristically parsed without requiring a rigid schema:

| Pattern | Example |
| --- | --- |
| Bracketed / delimited levels | `[INFO]`, `<warn>`, `\|ERR\|`, `ERROR:` |
| Logcat-style tags | `E/BluetoothAdapter: …` |
| Syslog priority | `<3>usb 1-1: …` |
| Timestamps & kernel uptime | ISO-8601, `12:34:56.789`, `[  12.345678]` |
| logfmt / `key=value` | `level=info caller=main.go:42 msg="agent started"` |
| `key: value` | `temperature: 25.5` |
| Whole-line JSON | `{"level":"warn","disk":{"used":91}}` → `disk.used` |
| Source locations | `main.go:42` → `file` + `line` |
| PID / TID | `[1841:1902]` |

- Discovered keys appear as searchable facets in the left sidebar (values of the same key **OR** together; different keys **AND**). High-cardinality identifiers are automatically skipped.
- Click any log row to open the **Log Detail** drawer and click any extracted `key=value` pill to toggle it as a filter.
- When no explicit level is present, unstructured lines still infer severity from keywords such as `failed`, `timeout`, or `deprecated`.

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘F` / `Ctrl+F` | Focus search bar |
| `Enter` / `Shift+Enter` | Jump to next / previous search match |
| `⌘K` / `Ctrl+K` | Clear log buffer |
| `⌥` / `Alt` + Click level | Isolate a single log level |
| `↑` / `↓` (in TX bar) | Navigate sent command history |
| `Esc` | Clear search / close detail drawer & popovers |

---

## Export & Rustpad Sync

- **Copy** — Filtered or all lines as formatted text to clipboard.
- **Export** — Download filtered or full logs as Text (`.log`), structured JSON (`.json` with all parsed fields), CSV (`.csv`), or Raw (`.raw` with original ANSI escape codes preserved).
- **Rustpad Sync** — Exchange logs with any [Rustpad](https://github.com/ekzhang/rustpad) instance (`https://pad.example.com/#my-log`; omit `#id` to auto-generate one):
  - **Push once / Start push** — Local-authoritative upload; clears remote edits and publishes the local log (debounced during continuous sync).
  - **Pull once / Start pull** — Receive-only; atomically replaces the local log while preserving active filters and selected line detail when possible.
  - Uses proper Unicode code-point OT operations and automatically trims oversized payloads to fit Rustpad's `262,144`-character document cap.

---

## Project Structure

```text
src/
├── serial/
│   ├── ConnectionEvents.ts    # Shared transport event interface
│   ├── SerialConnection.ts    # Web Serial lifecycle, read loop, fault recovery, signals
│   ├── WebSocketConnection.ts # WebSocket transport, binary frames, reconnect
│   └── lineSplitter.ts        # Chunked byte stream → lines (\r\n safe)
├── log/
│   ├── parser.ts              # Heuristic level + key/value extraction
│   ├── highlight.ts           # Priority tokenizer + search-hit overlay
│   ├── store.ts               # Ring buffer, facet index, filters, search
│   ├── export.ts              # Text / Raw / JSON / CSV serialization & import
│   └── sampleLogs.ts          # Built-in embedded log sample session
├── sync/
│   └── rustpad.ts             # Rustpad OT client & state machine
└── components/                # ConnectionBar, SignalPanel, SearchBar, ActionBar,
                               # SyncMenu, FilterPanel, LogList, LogRow, LogDetail, SendBar
```

---

<details>
<summary><strong>GitHub Pages & Custom Domain Deployment Notes</strong></summary>

`.github/workflows/deploy.yml` runs `pnpm install --frozen-lockfile` and `pnpm build` (`vue-tsc` + Vite) on every push to `main` and publishes `dist/` to GitHub Pages.

Because Pages uses `build_type: workflow`, the custom domain is stored in repository settings (not a `CNAME` file):

```bash
# Set custom domain
gh api -X PUT repos/FYWinds/serial-dbg/pages -f cname=sdbg.fyw.fyi

# Point subdomain DNS record:
# sdbg   CNAME   fywinds.github.io   (DNS-only / grey cloud while issuing TLS cert)

# Enforce HTTPS (required for Web Serial)
gh api -X PUT repos/FYWinds/serial-dbg/pages -f https_enforced=true

# Verify status
gh api repos/FYWinds/serial-dbg/pages --jq '{cname, status, https_enforced}'
```

</details>
