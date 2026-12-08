#!/usr/bin/env node
// C165 bootstrap loader (BSL) over the bench I-Bus adapter.
// The adapter's transceiver passes bytes through, so the module's ASC0 sees
// what we send; the single-wire bus echoes every byte back, which we strip.
//
//   node bsl.mjs probe [--wake 1500] [--port /dev/cu.usbserial-A6000001] [--baud 9600]
//     Sends one 0x00 and waits for the BSL's ID byte. Writes nothing to the
//     module: the BSL then just waits for its 32 bytes; a power cycle (with
//     the boot pad open) returns it to normal.
//   node bsl.mjs listen [--port …] [--secs 10]
//     Sends nothing; logs what the module says (normal boot = I-Bus frames).
//
// The module must be ALONE on the adapter's bus (not on the bench car bus).
// Every run is logged to ../runs/<time>-<cmd>.log.
import { SerialPort } from "serialport";
import { mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const IDS = {
  0x55: "8xC166",
  0xa5: "C167 (old)",
  0xb5: "C165",
  0xc5: "C167 derivatives",
  0xd5: "C161/C163/C164 (some)",
};

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const portPath = opt("port", "/dev/cu.usbserial-A6000001");
const baud = Number(opt("baud", "9600"));

const here = dirname(fileURLToPath(import.meta.url));
const runs = join(here, "..", "runs");
mkdirSync(runs, { recursive: true });
const logFile = join(runs, `${new Date().toISOString().replace(/[:.]/g, "-")}-${cmd}.log`);
const t0 = Date.now();
const log = (s) => {
  const line = `${String(Date.now() - t0).padStart(6)} ms  ${s}`;
  console.log(line);
  appendFileSync(logFile, line + "\n");
};
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");

if (cmd !== "probe" && cmd !== "listen") {
  console.log("usage: node bsl.mjs probe|listen [--port P] [--baud 9600] [--secs N]");
  process.exit(2);
}

// The BSL measures the 0x00 byte's start bit + 8 data bits; framing is 8N1.
const port = new SerialPort({ path: portPath, baudRate: baud, dataBits: 8, parity: "none", stopBits: 1, autoOpen: false });
await new Promise((ok, no) => port.open((e) => (e ? no(e) : ok())));
log(`open ${portPath} ${baud} 8N1 (log ${logFile})`);

let rx = [];
port.on("data", (d) => {
  log(`rx ${hex(d)}`);
  rx.push(...d);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const close = async (code) => {
  await new Promise((r) => port.close(() => r()));
  process.exit(code);
};

if (cmd === "listen") {
  await wait(Number(opt("secs", "10")) * 1000);
  log(`heard ${rx.length} bytes`);
  await close(0);
}

// probe: let the line settle, drop anything already there, then send 0x00.
await wait(300);
// --wake <ms>: the module sleeps until it sees bus activity (pad-open run
// 2026-12-07: first frame ~700 ms after our first byte), so a lone 0x00 is
// spent waking it while the C165 is still in reset. Send one 0x00, wait, and
// see what comes back: an ID means the BSL took that byte (stop, it's in BSL);
// I-Bus frames mean the firmware booted (pad not effective); silence means the
// C165 was asleep, so the normal 0x00 below goes to a BSL that is now up.
const wakeMs = Number(opt("wake", "0"));
if (wakeMs > 0) {
  rx = [];
  await new Promise((r) => port.write(Buffer.from([0x00]), () => port.drain(r)));
  log(`tx 00 (wake), waiting ${wakeMs} ms`);
  if (wakeMs >= 3000) {
    await wait(1000);
    log(">>> RELEASE THE BOOT PAD NOW <<<");
    await wait(wakeMs - 1000);
  } else await wait(wakeMs);
  const w = rx[0] === 0x00 ? rx.slice(1) : rx.slice();
  if (w.length && IDS[w[0]]) {
    log(`ID ${w[0].toString(16).padStart(2, "0")} after the wake byte: ${IDS[w[0]]}. The BSL already took it; nothing more is sent.`);
    await close(0);
  }
  if (w.length) {
    log(`after the wake byte the module sent ${w.length} bytes (${hex(w.slice(0, 16))}…): the firmware booted, so the boot pad did not take. Nothing more is sent.`);
    await close(1);
  }
  log("silence after the wake byte; sending the BSL probe now");
  rx = []; // drop the wake byte's echo, so it isn't reported as line noise
}
if (rx.length) log(`line not quiet before the probe (${rx.length} bytes): is the module alone on the bus, and in BSL mode?`);
rx = [];
await new Promise((r) => port.write(Buffer.from([0x00]), () => port.drain(r)));
log("tx 00");
await wait(500);

// Strip our echo (the bus returns the 0x00); the next byte is the ID.
const got = rx.slice();
const rest = got[0] === 0x00 ? got.slice(1) : got;
if (got[0] === 0x00) log("echo 00 seen (single-wire bus)");
if (!rest.length) {
  log("no ID byte. Check: boot pad shorted before reset release, 12 V + bus pull-up, the module alone on the bus, the baud.");
  await close(1);
}
const id = rest[0];
log(`ID ${id.toString(16).padStart(2, "0")}: ${IDS[id] ?? "unknown"}${rest.length > 1 ? ` (+${rest.length - 1} more: ${hex(rest.slice(1))})` : ""}`);
log("The BSL now waits for 32 bytes. Nothing more is sent; power-cycle with the boot pad open to boot normally.");
await close(0);
