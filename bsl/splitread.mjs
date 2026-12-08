#!/usr/bin/env node
// Read the TV module's flash through the C165 boot loader over a SPLIT link:
//   send:    the I-Bus adapter (the bus reaches RxD0 fine through the transceiver)
//   receive: a TTL adapter's RX on C165 pin 20 (TxD0), because the transceiver's
//            bit compare blocks the C165's replies from reaching the bus
//            (2026-12-08: `b5` seen on pin 20, never on the bus).
// Uses the NORMAL MiniMon pair (LOAD.HEX + MINIMON.HEX from the local MiniMon
// v2.30 install), not PROBE's K-line pair: LOADK waits to hear its own echo,
// which this link never gives it. Protocol and client are PROBE's
// (probe/packages/nfs/bootmode, imported read-only from its dist).
//
// Read-only: no flash driver, no flash command, no bus register written.
//
//   node splitread.mjs look  [--wake 1500]
//   node splitread.mjs dump --base 0x040000 --size 0x40000 -o dump-1.bin [--wake 1500] [--attached]
//     --attached: MiniMon is still running from an earlier run; skip wake and handshake.
// Options: --bus /dev/cu.usbserial-0001, --rx /dev/cu.usbserial-A703XTEP, --baud 9600, --id 0xb5.
// Each run needs a fresh power-up with the boot pad shorted through the wake byte.
import { writeFileSync, readFileSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const BOOT = "/Users/mjaskols/Projects/my/bimmerz/probe/packages/nfs/bootmode";
const MINIMON = "/Users/mjaskols/Downloads/minimon_v230/extracted";
const core = await import(`${BOOT}/dist/index.js`);
const node = await import(`${BOOT}/dist/node.js`);

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const num = (s) => Number(s);
const busPath = opt("--bus", "/dev/cu.usbserial-0001");
const rxPath = opt("--rx", "/dev/cu.usbserial-A703XTEP");
const baud = num(opt("--baud", "9600"));
const id = num(opt("--id", "0xb5"));
const wakeMs = num(opt("--wake", "1500"));

const here = dirname(fileURLToPath(import.meta.url));
const runs = join(here, "..", "runs");
mkdirSync(runs, { recursive: true });
const logFile = join(runs, `${new Date().toISOString().replace(/[:.]/g, "-")}-split-${cmd}.log`);
const t0 = Date.now();
const log = (s) => {
  const line = `${String(Date.now() - t0).padStart(6)} ms  ${s}`;
  console.log(line);
  appendFileSync(logFile, line + "\n");
};
const h = (n, w = 4) => n.toString(16).padStart(w, "0");
const hex = (b) => [...b].map((x) => h(x, 2)).join(" ");

if (cmd !== "look" && cmd !== "dump") {
  console.log("usage: node splitread.mjs look|dump [--base A --size N -o file] [--wake 1500] [--bus P] [--rx P] [--baud 9600] [--id 0xb5]");
  process.exit(2);
}

/** Writes go out on the bus adapter (its echo is thrown away); reads come from pin 20. */
class SplitTransport {
  constructor() {
    this.tx = new node.NodeBootmodeTransport({ device: busPath, baud, defaultTimeoutMs: 3000, hasAdapterEcho: false });
    this.rx = new node.NodeBootmodeTransport({ device: rxPath, baud, defaultTimeoutMs: 3000, hasAdapterEcho: false });
  }
  async open() {
    await this.tx.open();
    await this.rx.open();
  }
  async close() {
    await this.tx.close();
    await this.rx.close();
  }
  async write(data) {
    await this.tx.write(data);
    this.tx.flushInput(); // our own echo, and anything else on the bus
  }
  read(count, timeoutMs) {
    return this.rx.read(count, timeoutMs);
  }
  flushInput() {
    this.tx.flushInput();
    this.rx.flushInput();
  }
}

const hexFile = (name) => core.flattenIntelHex(core.parseIntelHex(readFileSync(join(MINIMON, name), "utf8")));
const primary = hexFile("LOAD.HEX");
const secondary = hexFile("MINIMON.HEX");
log(`LOAD.HEX ${primary.length} bytes, MINIMON.HEX ${secondary.length} bytes (sha256 ${createHash("sha256").update(secondary).digest("hex").slice(0, 16)}…)`);

const t = new SplitTransport();
await t.open();
log(`send ${busPath}, receive ${rxPath} (pin 20), ${baud} 8N1, BSL id expected 0x${h(id, 2)} (log ${logFile})`);

try {
  const attached = args.includes("--attached");
  if (attached) log("--attached: MiniMon should already be running; skipping the wake byte and handshake");
  if (!attached && wakeMs > 0) {
    await t.write(new Uint8Array([0x00]));
    log(`tx 00 (wake), waiting ${wakeMs} ms`);
    await new Promise((r) => setTimeout(r, wakeMs));
    let heard = new Uint8Array(0);
    try { heard = await t.read(1, 50); } catch { /* silence, as wanted */ }
    if (heard.length) throw new Error(`pin 20 answered the wake byte (0x${h(heard[0], 2)}): the BSL took it, or the firmware booted. Power-cycle and try again.`);
  }
  if (!attached) await core.performHandshake(t, {
    expectedIdByte: id,
    primaryLoader: primary,
    secondaryLoader: secondary,
    onProgress: (stage, b, n) => {
      if (b === n) log(`${stage} loader sent (${n} bytes)`);
    },
  });
  if (!attached) log("MiniMon started (ID, 0x01, 0x03 all seen on pin 20)");
  const mm = new core.MinimonClient(t);
  await mm.testComm();
  log("MiniMon answers test-comm");

  if (cmd === "look") {
    const regs = [
      ["SYSCON", 0xff12], ["BUSCON0", 0xff0c], ["BUSCON1", 0xff14], ["BUSCON2", 0xff16],
      ["BUSCON3", 0xff18], ["BUSCON4", 0xff1a], ["ADDRSEL1", 0xfe18], ["ADDRSEL2", 0xfe1a],
      ["ADDRSEL3", 0xfe1c], ["ADDRSEL4", 0xfe1e], ["RP0H", 0xf108],
    ];
    for (const [n, a] of regs) log(`${n.padEnd(8)} @${h(a, 6)} = ${h(await mm.readWord(a))}`);
    for (const a of [0x000000, 0x008000, 0x010000, 0x020000, 0x030000, 0x040000, 0x080000, 0x0c0000, 0x100000]) {
      log(`@${h(a, 6)}: ${hex(await mm.readBlock(a, 32))}`);
    }
    log("look done: nothing was written. A copy of the flash shows the same bytes at two aliases.");
  } else {
    const base = num(opt("--base", "0x040000"));
    const size = num(opt("--size", "0x40000"));
    const out = opt("-o", `dump-${Date.now()}.bin`);
    const buf = new Uint8Array(size);
    const B = 1024;
    for (let off = 0; off < size; off += B) {
      const len = Math.min(B, size - off);
      let got, ok = false;
      for (let tries = 0; tries < 3 && !ok; tries++) {
        got = await mm.readBlock(base + off, len);
        const again = await mm.readBlock(base + off, len);
        ok = got.every((b, i) => b === again[i]);
        if (!ok) log(`reads differ @${h(base + off, 6)} (try ${tries + 1})`);
      }
      if (!ok) throw new Error(`block @${h(base + off, 6)} failed 3 times`);
      buf.set(got, off);
      if ((off & 0x3fff) === 0) log(`read ${h(base + off, 6)} (${Math.round((off / size) * 100)}%)`);
    }
    writeFileSync(join(here, "..", out), buf);
    log(`wrote ${out}: ${size} bytes, sha256 ${createHash("sha256").update(buf).digest("hex")}`);
  }
} catch (e) {
  log(`FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  await t.close();
}
