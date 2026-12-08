#!/usr/bin/env node
// Read the TV module's flash through the C165 boot loader, with PROBE's
// MiniMon client (probe/packages/nfs/bootmode, MiniMon v2.30 LOADK + MINIMONK,
// which run from internal RAM at 0xFA40..0xFBEA: the C165 has the same IRAM).
// Read-only: no flash driver is loaded, no flash command is sent, and no
// bus register is written.
//
//   node tvread.mjs look [--id 0xb5]
//     Handshake, then read the bus registers and 32 bytes at a few addresses
//     to find where the flash shows (in BSL mode the boot ROM may cover 0).
//   node tvread.mjs dump --base 0x040000 --size 0x40000 -o dump-1.bin [--id 0xb5]
//     Read size bytes from base in 1 KB blocks, each block read twice and compared.
//
// Each run needs a fresh power-up with the boot pad shorted.
// Options: --port /dev/cu.usbserial-A6000001, --baud 9600, --wake 1500 (send one
// 0x00 first to wake the sleeping module, wait, and require silence before the
// real BSL probe; see bsl.mjs).
import { writeFileSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const BOOT = "/Users/mjaskols/Projects/my/bimmerz/probe/packages/nfs/bootmode";
const core = await import(`${BOOT}/dist/index.js`);
const node = await import(`${BOOT}/dist/node.js`);

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const num = (s) => Number(s);
const port = opt("--port", "/dev/cu.usbserial-A6000001");
const wakeMs = num(opt("--wake", "0"));
const baud = num(opt("--baud", "9600"));
const id = num(opt("--id", "0xb5"));

const here = dirname(fileURLToPath(import.meta.url));
const runs = join(here, "..", "runs");
mkdirSync(runs, { recursive: true });
const logFile = join(runs, `${new Date().toISOString().replace(/[:.]/g, "-")}-tvread-${cmd}.log`);
const log = (s) => {
  console.log(s);
  appendFileSync(logFile, s + "\n");
};
const h = (n, w = 4) => n.toString(16).padStart(w, "0");
const hex = (b) => [...b].map((x) => h(x, 2)).join(" ");

if (cmd !== "look" && cmd !== "dump") {
  console.log("usage: node tvread.mjs look|dump [--base A --size N -o file] [--id 0xb5] [--port P] [--baud 9600]");
  process.exit(2);
}

const transport = new node.NodeBootmodeTransport({ device: port, baud, defaultTimeoutMs: 3000, hasAdapterEcho: true, echoTimeoutMs: 600 });
await transport.open();
log(`open ${port} ${baud} 8N1, BSL id expected 0x${h(id, 2)} (log ${logFile})`);

try {
  const bundle = node.createNodeBundleLoader();
  await core.assertBundleIntegrity(bundle);
  const blob = async (n) => core.flattenIntelHex(core.parseIntelHex(new TextDecoder().decode(await bundle.getBlob(n))));
  if (wakeMs > 0) {
    transport.flushInput();
    await transport.write(new Uint8Array([0x00])); // echo consumed by the transport
    log(`tx 00 (wake), waiting ${wakeMs} ms`);
    await new Promise((r) => setTimeout(r, wakeMs));
    let heard = new Uint8Array(0);
    try { heard = await transport.read(1, 50); } catch { /* silence, as wanted */ }
    if (heard.length) throw new Error(`module answered the wake byte (0x${h(heard[0], 2)}): an ID means the BSL took it, frames mean it booted normally. Power-cycle and use bsl.mjs probe --wake to see which.`);
    log("silence after the wake byte; starting the handshake");
  }
  await core.performHandshake(transport, {
    expectedIdByte: id,
    primaryLoader: await blob("LOADK.hex"),
    secondaryLoader: await blob("MINIMONK.hex"),
    onProgress: (stage, b, t) => {
      if (b === t) log(`${stage} loader sent (${t} bytes)`);
    },
  });
  const mm = new core.MinimonClient(transport);
  await mm.testComm();
  log("MiniMon answers");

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
    log("look done: nothing was written. A copy of the flash should show the same bytes at two aliases.");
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
        if (!ok) log(`checksum mismatch @${h(base + off, 6)} (try ${tries + 1})`);
      }
      if (!ok) throw new Error(`block @${h(base + off, 6)} failed 3 times`);
      buf.set(got, off);
      if ((off & 0x3fff) === 0) log(`read ${h(base + off, 6)} (${Math.round((off / size) * 100)}%)`);
    }
    writeFileSync(join(here, "..", out), buf);
    log(`wrote ${out}: ${size} bytes, sha256 ${createHash("sha256").update(buf).digest("hex")}`);
  }
} finally {
  await transport.close();
}
