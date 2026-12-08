#!/usr/bin/env node
// Listen on the C165's TxD0 directly while probing over the I-Bus.
//   direct port (RX on C165 pin 20, GND): listen only, 9600 8N1, never written to
//   bus port (I-Bus adapter): optional wake 0x00, then the BSL 0x00
//
//   node dual.mjs [--direct /dev/cu.usbserial-A703XTEP] [--bus /dev/cu.usbserial-0001]
//                 [--baud 9600] [--wake 1500] [--listen 3000] [--nosend]
//
// --nosend only listens on both. One timeline, logged to ../runs/<time>-dual.log.
import { SerialPort } from "serialport";
import { mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const directPath = opt("direct", "/dev/cu.usbserial-A703XTEP");
const busPath = opt("bus", "/dev/cu.usbserial-0001");
const baud = Number(opt("baud", "9600"));
const wakeMs = Number(opt("wake", "1500"));
const listenMs = Number(opt("listen", "3000"));
const nosend = args.includes("--nosend");

const here = dirname(fileURLToPath(import.meta.url));
const runs = join(here, "..", "runs");
mkdirSync(runs, { recursive: true });
const logFile = join(runs, `${new Date().toISOString().replace(/[:.]/g, "-")}-dual.log`);
const t0 = Date.now();
const log = (s) => {
  const line = `${String(Date.now() - t0).padStart(6)} ms  ${s}`;
  console.log(line);
  appendFileSync(logFile, line + "\n");
};
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const open = (path) =>
  new Promise((ok, no) => {
    const p = new SerialPort({ path, baudRate: baud, dataBits: 8, parity: "none", stopBits: 1, autoOpen: false });
    p.open((e) => (e ? no(e) : ok(p)));
  });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const direct = await open(directPath);
const bus = await open(busPath);
log(`direct ${directPath} (C165 pin 20, listen only) + bus ${busPath}, ${baud} 8N1${nosend ? ", sending nothing" : ""} (log ${logFile})`);
let pin20 = [];
direct.on("data", (d) => {
  pin20.push(...d);
  log(`PIN20 rx ${hex(d)}`);
});
bus.on("data", (d) => log(`bus   rx ${hex(d)}`));
const send = async (b, what) => {
  await new Promise((r) => bus.write(Buffer.from([b]), () => bus.drain(r)));
  log(`bus   tx ${hex([b])} (${what})`);
};

await wait(300);
if (!nosend) {
  if (wakeMs > 0) {
    await send(0x00, "wake");
    await wait(wakeMs);
  }
  pin20 = [];
  await send(0x00, "BSL probe");
}
await wait(listenMs);
log(nosend ? `done; pin 20 sent ${pin20.length} bytes` : pin20.length ? `pin 20 answered the probe: ${hex(pin20)}` : "pin 20 stayed silent after the probe");
await Promise.all([direct, bus].map((p) => new Promise((r) => p.close(() => r()))));
