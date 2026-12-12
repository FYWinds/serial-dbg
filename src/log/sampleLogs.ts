import type { LogStore } from './store'

export interface SeedEvent {
  source: 'rx' | 'tx' | 'sys'
  line: string
}

/**
 * Comprehensive multi-scenario embedded / UART session covering every parser
 * rule, highlight token kind, log level, source type, facet edge case, ANSI
 * escape stripping, long lines, and Unicode handling.
 */
export function buildSampleSession(): SeedEvent[] {
  const events: SeedEvent[] = [
    // ── System connection & boot banner (SYS + unknown + ANSI) ────────────
    { source: 'sys', line: 'Connected to USB 10C4:EA60 at 115200 8N1 (DTR=1 RTS=1)' },
    { source: 'rx', line: '====================================================================' },
    { source: 'rx', line: '   ESP32-S3 Telemetry Node Firmware v2.4.1 (build 2026-12-12)       ' },
    { source: 'rx', line: '====================================================================' },
    {
      source: 'rx',
      line: '\x1b[32m[   0.004120] [INFO] [boot] chip=ESP32-S3 rev=v0.2 cpu=240MHz flash=16MB mode=QIO\x1b[0m',
    },
    {
      source: 'rx',
      line: '\x1b[36m[   0.018402] [DEBUG] [hal] clock_init status=ok freq=240MHz vdd=3312mV temp=28.4°C\x1b[0m',
    },
    {
      source: 'rx',
      line: '[   0.031900] [TRACE] [hal] memmap iram=0x40370000 dram=0x3fc88000 heap_free=248KiB',
    },
    {
      source: 'rx',
      line: '[   0.042915] [DEBUG] [i2c] bus=i2c0 sda=8 scl=9 freq=400kHz devices=0x3c,0x76',
    },
    {
      source: 'rx',
      line: '[   0.067304] [INFO] [sensor] BME280 detected addr=0x76 chip_id=0x60 bus=i2c0 status=ok',
    },
    {
      source: 'rx',
      line: '[   0.089112] [INFO] [storage] mounted path=/mnt/nvme/telemetry fs=littlefs free=84%',
    },

    // ── Syslog priorities (<0>..<7>) & PID/TID & source locations ─────────
    {
      source: 'rx',
      line: '<6>2026-12-12T12:51:40.012Z [1841:1902] kernel: usb 1-1: new full-speed device addr=4 dev=/dev/ttyUSB0',
    },
    {
      source: 'rx',
      line: '<5>2026-12-12T12:51:40.145Z [1841:1908] netd: dhcp_bound ip=192.168.1.42 gw=192.168.1.1 mac=a4:cf:12:8b:4e:01 rssi=-54',
    },
    {
      source: 'rx',
      line: '<4>2026-12-12T12:51:40.310Z [1841:1911] wpa_supplicant: config=/etc/wpa_supplicant.conf msg="PMF optional; fallback enabled"',
    },
    {
      source: 'rx',
      line: '<3>2026-12-12T12:51:40.588Z [1841:1911] usb 1-1: bulk_in stall ep=0x81 caller=drivers/usb/ehci.c:412',
    },

    // ── Logcat style tags (V/ D/ I/ W/ E/ F/) ─────────────────────────────
    {
      source: 'rx',
      line: '12:51:41.004 V/HalSpi: cs=0 mode=0 freq=20MHz dma=true tx_bytes=64',
    },
    {
      source: 'rx',
      line: '12:51:41.092 D/BluetoothAdapter: adv_start interval=100ms mac=a4:cf:12:8b:4e:02 tx_power=4',
    },
    {
      source: 'rx',
      line: '12:51:41.210 I/MqttClient: connected broker=mqtts://broker.sdbg.fyw.fyi:8883 client_id=node-04 tls=true keepalive=30s',
    },
    {
      source: 'rx',
      line: '12:51:41.488 W/WifiDriver: beacon_missed count=3 rssi=-78 channel=6 ap=a4:cf:12:00:11:22',
    },
    {
      source: 'rx',
      line: '12:51:41.730 E/MqttClient: publish_failed topic=sensors/node-04/env err=ETIMEDOUT retries=2 broker=192.168.1.10:8883',
    },

    // ── Interactive TX command + key: value responses ─────────────────────
    { source: 'tx', line: 'status --verbose' },
    { source: 'rx', line: 'device: node-04' },
    { source: 'rx', line: 'firmware: v2.4.1' },
    { source: 'rx', line: 'temperature: 24.6°C' },
    { source: 'rx', line: 'humidity: 48.2%' },
    { source: 'rx', line: 'vbat_mv: 3742mV' },
    { source: 'rx', line: 'uptime_s: 142.8s' },

    // ── logfmt with quoted strings, escapes, source locations ─────────────
    {
      source: 'rx',
      line: 'level=info subsystem=scheduler caller=src/main.c:148 task=telemetry period=1000ms msg="periodic sampling started"',
    },
    {
      source: 'rx',
      line: 'level=debug subsystem=adc caller=drivers/adc.c:89 channel=ch_01 raw=0x0a4f mv=1842 gain=1.5',
    },
    {
      source: 'rx',
      line: 'level=warn subsystem=storage caller=src/flash.rs:312 wear_pct=84 sector=0x04f0 msg="approaching erase threshold (85%)"',
    },
    {
      source: 'rx',
      line: 'level=error subsystem=tls caller=src/net/tls.rs:88 host=10.0.4.12:443 err="certificate expired" verify=false',
    },

    // ── Delimited & bare level shapes (<warn>, |ERR|, (DEBUG), ERROR:) ────
    {
      source: 'rx',
      line: '<warn> pmic: vbat=3490mV threshold=3500mV subsystem=pmic action=throttle',
    },
    {
      source: 'rx',
      line: '|ERR| i2c: nack_timeout addr=0x3c bus=i2c0 retries=3 caller=drivers/oled.c:204',
    },
    {
      source: 'rx',
      line: '(DEBUG) dma: rx_ring used=128 cap=4096 overflows=0 latency=42µs subsystem=uart3',
    },
    {
      source: 'rx',
      line: 'NOTICE: ota_check url=https://sdbg.fyw.fyi/fw/node-04.bin sha256=9f86d081a2c49e10 available=true',
    },

    // ── Whole-line nested JSON payloads ───────────────────────────────────
    {
      source: 'rx',
      line: '{"level":"info","subsystem":"telemetry","node":"node-04","sensor":"bme280","env":{"temp_c":24.6,"humidity":48.2,"pressure_hpa":1013.4},"ok":true}',
    },
    {
      source: 'rx',
      line: '{"level":"warn","subsystem":"storage","node":"node-04","disk":{"used":91,"mount":"/data","ro":false},"tags":["nvme","wear"]}',
    },
    {
      source: 'rx',
      line: '{"level":"error","subsystem":"sensor","node":"node-04","sensor":"bme280","err":"crc_mismatch","raw":"0xdeadbeef","retry_ms":250}',
    },
    {
      source: 'rx',
      line: '{"level":"info","subsystem":"ota","node":"node-04","version":"2.4.2","artifact":{"url":"https://sdbg.fyw.fyi/fw/node-04.bin","size_kb":612},"note":null}',
    },

    // ── Unicode / CJK / Emoji + very long line (scroll & detail wrap test) ─
    {
      source: 'rx',
      line: '[   2.104550] [INFO] [ui] oled_render label="温度传感器 🌡️" locale=zh-CN frame_ms=11.4 status=ok',
    },
    {
      source: 'rx',
      line: '[   2.218900] [DEBUG] [telemetry] payload_dump subsystem=telemetry node=node-04 bus=i2c0 seq=1042 frames="0x7e 0x01 0x00 0x4a 0xff 0x12 0x9c 0x00 0x3b 0x81 0x24 0x55 0xaa 0x0d 0x0a" endpoint=https://sdbg.fyw.fyi/api/v1/ingest?node=node-04&fmt=cbor&compress=zstd status=ok',
    },

    // ── Weak fallback severity inference (no explicit level token) ────────
    {
      source: 'rx',
      line: 'spi0: transfer timed out waiting for DMA IRQ on /dev/spidev0.0 after 500ms',
    },
    {
      source: 'rx',
      line: 'legacy_cfg: using deprecated baud table fallback for uart3',
    },
    {
      source: 'rx',
      line: '00000000: 7f 45 4c 46 02 01 01 00 00 00 00 00 00 00 00 00  .ELF............',
    },

    // ── TX command + line fault recovery + ANSI error/fatal ───────────────
    { source: 'tx', line: 'i2c scan 0' },
    { source: 'rx', line: '[   2.890412] [INFO] [i2c] scan_complete bus=i2c0 found=2 addrs=0x3c,0x76 elapsed=14ms' },
    { source: 'sys', line: 'Line break / framing fault detected — retrying reader (attempt 1)' },
    { source: 'sys', line: 'Recovered from line fault after 180 ms' },
    {
      source: 'rx',
      line: '\x1b[1;33m[   3.412008] [WARN] [uart3] rx_fifo high_watermark=88% baud=115200 flow=none\x1b[0m',
    },
    {
      source: 'rx',
      line: '\x1b[1;31m[   3.812400] [FATAL] [watchdog] task_stuck task=ota_verify timeout=5000ms pc=0x40083c24 lr=0x40081f10 caller=src/wdt.c:61\x1b[0m',
    },
    {
      source: 'rx',
      line: '[   3.813004] [INFO] [boot] warm_reset reason=task_wdt crash_count=1 subsystem=pmic status=ok',
    },
  ]

  // ── Multi-channel sweep (48 distinct `channel` values) ─────────────────
  // Exercises facet value truncation (`+N more — narrow the filter`),
  // facet search, numeric collation (`ch_01`..`ch_48`), and virtualization.
  const subsystems = ['adc', 'sensor', 'telemetry', 'dma'] as const
  const statuses = ['ok', 'ok', 'ok', 'ok', 'warn', 'error'] as const

  for (let i = 1; i <= 48; i++) {
    const ch = `ch_${String(i).padStart(2, '0')}`
    const sub = subsystems[i % subsystems.length]
    const st = statuses[i % statuses.length]
    const mv = 1200 + ((i * 37) % 2100)
    const temp = (21.5 + ((i * 7) % 120) / 10).toFixed(1)
    const ts = (4 + i * 0.045).toFixed(6).padStart(10, ' ')
    const lvl = st === 'error' ? 'ERROR' : st === 'warn' ? 'WARN' : i % 5 === 0 ? 'DEBUG' : 'INFO'
    events.push({
      source: 'rx',
      line: `[${ts}] [${lvl}] [${sub}] sample channel=${ch} node=node-0${(i % 4) + 1} mv=${mv}mV temp=${temp}°C status=${st} seq=${1100 + i}`,
    })
  }

  events.push(
    { source: 'tx', line: 'telemetry flush' },
    {
      source: 'rx',
      line: '[   6.402180] [NOTICE] [telemetry] batch_uploaded count=48 bytes=4.2KiB latency=18ms ip=192.168.1.10 status=ok',
    },
  )

  return events
}

export function loadSampleSession(store: LogStore): void {
  const events = buildSampleSession()
  for (const ev of events) {
    if (ev.source === 'sys') store.appendSystem(ev.line)
    else if (ev.source === 'tx') store.appendSent(ev.line)
    else store.append([ev.line], 'rx')
  }
}

/**
 * Generates a high-volume synthetic stream to exercise virtual scrolling,
 * search stepping across thousands of rows, and facet performance.
 */
export function loadStressSession(store: LogStore, count = 2500): void {
  store.appendSystem(`Seeding ${count.toLocaleString()} synthetic UART lines for stress testing`)
  const subsystems = ['uart3', 'i2c0', 'spi1', 'wifi', 'mqtt', 'pmic', 'ota', 'adc']
  const nodes = ['node-01', 'node-02', 'node-03', 'node-04']
  const levels = ['TRACE', 'DEBUG', 'INFO', 'INFO', 'INFO', 'INFO', 'NOTICE', 'WARN', 'ERROR']
  const lines: string[] = new Array(count)

  for (let i = 0; i < count; i++) {
    const t = (i * 0.0042).toFixed(6).padStart(10, ' ')
    const sub = subsystems[i % subsystems.length]
    const node = nodes[i % nodes.length]
    const lvl = i % 250 === 249 ? 'FATAL' : levels[i % levels.length]
    const latency = ((i * 13) % 180) + 1
    const hex = `0x${((0x40080000 + i * 16) >>> 0).toString(16)}`
    if (i % 7 === 0) {
      lines[i] =
        `{"level":"${lvl.toLowerCase()}","subsystem":"${sub}","node":"${node}","latency_ms":${latency},"addr":"${hex}","ok":${lvl !== 'ERROR' && lvl !== 'FATAL'}}`
    } else {
      lines[i] =
        `[${t}] [${lvl}] [${sub}] node=${node} seq=${i + 1} latency=${latency}ms addr=${hex} rssi=${-48 - (i % 38)} status=${lvl === 'ERROR' || lvl === 'FATAL' ? 'failed' : 'ok'}`
    }
  }

  store.append(lines, 'rx')
}
