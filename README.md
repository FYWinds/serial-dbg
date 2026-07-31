# uart3dbg

A browser-based serial log viewer. Connects straight to a UART device over the
Web Serial API — no backend, no agent, no native build. Vue 3 + TypeScript +
Vite, static output.

Built for staring at embedded log output: it parses structure out of whatever
the device prints, turns the discovered keys into click-to-filter facets, and
highlights the result.

```bash
pnpm install
pnpm dev      # http://localhost:5173
pnpm build    # static bundle in dist/
```

## Browser requirements

The Web Serial API only exists in **desktop Chrome, Edge and Opera**, and only
in a **secure context** — `https://` or `localhost`. Firefox and Safari do not
implement it; the app shows a banner and stays inert there.

`pnpm preview` and `pnpm dev` both serve on localhost, so they qualify. If you
deploy the `dist/` bundle somewhere, it must be over HTTPS.

## About `/dev/ttyS1`

A web page cannot open a device by path. There is no API that takes
`/dev/ttyS1`, and there is no way around it: the browser requires the user to
pick the device in its own permission prompt.

**Choose port…** opens that prompt. Once granted, the port persists — on later
visits it shows up in the dropdown and connects without a prompt. Ports are
labelled by USB vendor/product ID (`USB 10C4:EA60`), since the page is never
told the path.

On Linux your user needs read/write on the device, usually via the `dialout`
group:

```bash
sudo usermod -aG dialout "$USER"   # log out and back in
```

## About "port open"

In gtkterm, *port open* is not a command you transmit — it is the **control
signal panel**: opening the port asserts the DTR and RTS lines. A lot of boards
(ESP32, CH340/CP2102 adapters, anything expecting a modem handshake) stay
completely silent until those lines are driven.

The equivalent here is `port.setSignals({ dataTerminalReady, requestToSend })`,
wired to the **OUT** section of the toolbar:

- **DTR / RTS** — click to toggle. Their state is applied automatically when the
  port opens (both asserted by default) and can be flipped live while connected.
  Disconnecting drops both, the counterpart to gtkterm's *port close*.
- **BRK** — sends a 250 ms break condition (TX held low).
- **IN: CTS / DSR / DCD / RI** — the incoming lines. These fire no events, so
  they are polled twice a second and shown as read-only lamps.

The setting is remembered in `localStorage`, so a board that needs DTR low keeps
that across reloads.

If you need to send actual text on connect, type it in the bottom command bar —
it appends the line ending you pick (CR+LF / LF / CR / none) and keeps a
shell-style history on ↑/↓.

## Automatic key extraction

Every received line is run through a heuristic parser. It is format-agnostic on
purpose — embedded logs are rarely consistent — and recognises:

| Shape | Example |
| --- | --- |
| Bracketed / delimited levels | `[INFO]`, `<warn>`, `\|ERR\|`, `ERROR:` |
| logcat-style tags | `E/BluetoothAdapter: …` |
| syslog priority | `<3>usb 1-1: …` |
| Timestamps | ISO-8601, `12:34:56.789`, kernel uptime `[  12.345678]` |
| logfmt / key=value | `level=info caller=main.go:42 msg="agent started"` |
| `key: value` | `temperature: 25.5` |
| Whole-line JSON | `{"level":"warn","disk":{"used":91}}` → `disk.used` |
| Source locations | `main.go:42` → `file` + `line` |
| pid / tid | `[1841:1902]` |

Discovered keys become facets in the left panel — each key lists its values
alphabetically with counts, and ticking values filters the log. **Filter keys or
values** matches facet names and narrows each matching facet to only the value
checkboxes that match. Values of the same key OR together; different keys AND.
Keys with runaway cardinality are skipped, since they are identifiers rather
than categories.

When nothing explicit is found, the level falls back to scanning for words like
`failed`, `timeout` or `deprecated`, so unstructured lines still colour usefully.

Click any line to open the detail pane: it shows every extracted field as a chip
you can click to filter on.

## Search

- Substring by default; `.*` switches to regex, `Aa` to case-sensitive, `ab|` to
  whole-word. A half-typed regex matches nothing rather than erroring.
- Hits are highlighted in place, with the current one in amber. Enter /
  Shift+Enter step through them and scroll the match into view.
- **Only matches** turns search into a filter instead of a highlight.
- **Exclude** hides lines containing a pattern — the fastest way to mute a noisy
  subsystem.

## Export

- **Copy** — filtered or all, as displayed text, to the clipboard.
- **Download** — `.log` (text), `.json` (includes every parsed field), `.csv`,
  or raw (ANSI escapes preserved). Filtered and full scopes are separate items.
- **Rustpad** — exchange the same formats with a
  [rustpad](https://github.com/ekzhang/rustpad) document in one selected
  direction. See below.

## Rustpad one-way sync

Paste a document URL (`https://pad.example.com/#my-log`) and pick a format and
scope, exactly like Download. Without **Keep syncing**, the buttons perform one
operation and disconnect:

- **Push once** clears the Rustpad document, publishes the current local log,
  waits for acknowledgement, then disconnects.
- **Pull once** replaces the local log with the current Rustpad document, then
  disconnects without uploading anything.

Enable **Keep syncing** to keep the selected direction active until **Stop**:

- **Push sync** makes the local log authoritative. Later local changes are
  uploaded; if another client edits Rustpad, that edit is discarded by clearing
  the document and publishing the current local log again.
- **Pull sync** only receives. Every later remote edit atomically replaces the
  local log. Local changes are never uploaded.
  Pull updates preserve active filters and the selected detail when that line
  still exists in the new document.

Continuous mode keeps the WebSocket open and reconnects after a connection
loss. Serial bursts in push mode are debounced before upload.

If the URL has no `#id`, one is generated the way rustpad's own frontend does,
and the full URL is written back into the field so it can be opened or shared.
A sub-path deployment (`https://host/pad/#doc`) works — the socket endpoint is
resolved relative to the path, matching rustpad's client.

The selected format is used in that direction. Text and raw documents accept
arbitrary lines when pulled. JSON and CSV documents must follow the corresponding
exported schema; an invalid remote document stops pulling without replacing the
local log.

Some details that matter in practice:

- **Updates use OT.** The viewer keeps a mirror of the server's document.
  Ordinary local growth uses `retain(n) + insert(new text)`. In push mode, every
  remote edit instead produces `delete(all) + insert(local text)`. Pull mode
  applies remote operations to the mirror before replacing the local log.
- **Lengths are counted in Unicode code points**, which is what the server
  expects — an emoji is one character to rustpad but two to JavaScript. Getting
  this wrong silently corrupts every subsequent edit.
- **A document is capped at 262,144 characters** (measured against a live
  server; edits past it are dropped with no error at all). Oversized output is
  trimmed to the newest lines that fit, with a header saying how many were
  dropped. If the server ignores an edit anyway, the panel reports it after a
  10 s timeout instead of looking successful.
- The connection retries with backoff only while **Keep syncing** is checked,
  and reports the failure once it gives up.

## Other behaviour worth knowing

- The list is virtualised, so 100k lines scroll without lag. Beyond that a ring
  buffer drops the oldest lines and the status bar reports the count.
- The view follows the tail while it is pinned to the bottom; scroll up and it
  stops, with a **Follow tail** button to re-pin.
- Incoming bytes are batched per animation frame, so a device dumping at 3 Mbps
  will not cause one re-render per line.
- ANSI escape sequences are stripped for display and search, but the original
  bytes are kept for the raw export.
- Unplugging the device is detected and reported; the port list refreshes on
  hotplug.
- **Auto-reconnect.** Tick **Auto** in the toolbar and the viewer re-opens the
  same port on a fixed interval (2/5/10/30 s) after any unexpected loss, until
  the device comes back. It reports the first failure and then stays quiet, so
  a device that is away for an hour does not fill the log. The status shows
  which attempt is pending, and the button becomes **Stop retrying**.
  Disconnecting by hand always cancels the schedule — an explicit disconnect is
  never second-guessed.
- **Line faults are recoverable.** Web Serial reports a break condition,
  framing/parity error or buffer overrun by erroring the read stream, but the
  port stays usable — a fresh reader resumes it. Since a board being reset or
  power-cycled holds TX low for as long as it takes to come back, the viewer
  retries with a growing backoff for up to 30 seconds and logs the recovery,
  rather than dropping the session. Only if the fault outlasts that does it
  disconnect, and it always closes the port on the way out so **Connect** works
  again without reloading the page.
- `⌘F` / `Ctrl+F` focuses search, `⌘K` / `Ctrl+K` clears the log, `Esc` closes
  the detail pane.
- In `pnpm dev`, the store is exposed as `window.__uart3dbg` so you can push
  synthetic lines (`__uart3dbg.append(['[INFO] test'])`) without a device.

## Deployment

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every
push to `main`. `pnpm build` runs `vue-tsc` first, so a type error fails the
deploy instead of shipping a broken bundle.

Pages is configured with `build_type: workflow`, which means the custom domain
lives in the **repository settings, not in a `CNAME` file** — a `CNAME` in
`public/` would just be published as a static file and ignored. To change it:

```bash
gh api -X PUT repos/<owner>/<repo>/pages -f cname=your.domain
```

### DNS

For a subdomain, point a CNAME record at `<owner>.github.io` (not at the
`185.199.x.x` addresses — those are only for apex domains):

```
sdbg   CNAME   fywinds.github.io
```

**HTTPS is not optional here.** The Web Serial API only exists in a secure
context, so the site is useless over plain HTTP. GitHub issues a Let's Encrypt
certificate automatically, but it can only do so once the DNS record resolves
to GitHub directly. Behind a proxy (Cloudflare's orange cloud, for instance)
the validation never completes.

So on Cloudflare: create the record as **DNS only / grey cloud**, wait for the
certificate (usually a few minutes), then enforce HTTPS:

```bash
gh api -X PUT repos/<owner>/<repo>/pages -f https_enforced=true
```

Proxying can be turned back on afterwards, with the Cloudflare SSL mode set to
**Full (strict)**. Leaving it on *Flexible* would serve the page to browsers
over HTTPS while talking to GitHub over HTTP — which works, but any redirect
loop or mixed-content slip breaks the secure context the serial API depends on.
Grey cloud is the boring, reliable choice.

Check the current state with:

```bash
gh api repos/<owner>/<repo>/pages --jq '{cname, status, https_enforced}'
```

## Layout

```
src/
  serial/
    SerialConnection.ts  port lifecycle, read loop, control signals
    lineSplitter.ts      byte stream → lines (handles \r\n split across reads)
  log/
    parser.ts            heuristic level + key/value extraction
    highlight.ts         priority-ordered tokenizer + search-hit overlay
    store.ts             ingestion, ring buffer, facet index, filters, search
    export.ts            text / raw / JSON / CSV serialisation, clipboard
  sync/
    rustpad.ts           OT client: URL parsing, operations, ack state machine
  components/            ConnectionBar, SignalPanel, SearchBar, ActionBar,
                         FilterPanel, LogList, LogRow, LogDetail, SendBar,
                         SyncMenu
```
