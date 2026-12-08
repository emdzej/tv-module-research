#!/usr/bin/env node
// I-Bus ping-pong with the TV module, normal boot (boot pad OPEN).
// Sends "device status request" (0x01) to the TV module (0xED) and waits for
// its "device status ready" (0x02) reply. Normal I-Bus: 9600 8E1, frames are
// SRC LEN DST DATA... XOR, where LEN counts the bytes after itself.
//
//   node ping.mjs [--port /dev/cu.usbserial-0001] [--src 0x80] [--tries 3]
//
// The module sleeps until it hears the bus, so the first ping may only wake
// it: the script listens 1.5 s after each ping and repeats up to --tries.
// Sends nothing else. Logged to ../runs/<time>-ping.log.
import { SerialPort } from "serialport";
import { mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const portPath = opt("port", "/dev/cu.usbserial-0001");
const src = Number(opt("src", "0x80")); // IKE: the usual sender of status requests
const tries = Number(opt("tries", "3"));
const TV = 0xed;

const here = dirname(fileURLToPath(import.meta.url));
const runs = join(here, "..", "runs");
mkdirSync(runs, { recursive: true });
const logFile = join(runs, `${new Date().toISOString().replace(/[:.]/g, "-")}-ping.log`);
const t0 = Date.now();
const log = (s) => {
  const line = `${String(Date.now() - t0).padStart(6)} ms  ${s}`;
  console.log(line);
  appendFileSync(logFile, line + "\n");
};
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const frame = (s, d, data) => {
  const f = [s, data.length + 2, d, ...data];
  return [...f, f.reduce((a, b) => a ^ b, 0)];
};

const ping = frame(src, TV, [0x01]);
const port = new SerialPort({ path: portPath, baudRate: 9600, dataBits: 8, parity: "even", stopBits: 1, autoOpen: false });
await new Promise((ok, no) => port.open((e) => (e ? no(e) : ok())));
log(`open ${portPath} 9600 8E1, ping = ${hex(ping)} (log ${logFile})`);

let buf = [];
let replied = false;
port.on("data", (d) => {
  buf.push(...d);
  while (buf.length >= 2) {
    const len = buf[1];
    if (len < 3 || len > 36) { log(`skip ${hex([buf[0]])} (not a frame start)`); buf.shift(); continue; }
    if (buf.length < len + 2) break;
    const f = buf.slice(0, len + 2);
    if (f.reduce((a, b) => a ^ b, 0) !== 0) { log(`skip ${hex([buf[0]])} (bad xor)`); buf.shift(); continue; }
    buf = buf.slice(len + 2);
    const echo = hex(f) === hex(ping);
    let note = echo ? "(our ping, echoed)" : "";
    if (f[0] === TV && f[3] === 0x02) {
      note = `<- DEVICE STATUS READY from TV${f[4] === 0x01 ? " (first since reset)" : ""}${f[2] === src ? "" : `, to 0x${f[2].toString(16)}`}`;
      replied = true;
    } else if (f[0] === TV) note = "<- from TV";
    log(`rx ${hex(f)} ${note}`);
  }
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

await wait(500);
if (buf.length) log(`line not quiet before the first ping (${buf.length} bytes left over)`);
for (let i = 1; i <= tries && !replied; i++) {
  await new Promise((r) => port.write(Buffer.from(ping), () => port.drain(r)));
  log(`tx ${hex(ping)} (ping ${i}/${tries})`);
  await wait(1500);
}
log(replied ? "PONG: the TV module answers on the I-Bus through this adapter." : "no status reply from 0xED. Check: 12 V, bus pull-up, the pad OPEN, the adapter's bus wire on the module's bus pin.");
await new Promise((r) => port.close(() => r()));
process.exit(replied ? 0 : 1);
