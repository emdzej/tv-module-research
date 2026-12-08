# TV module boot loader through the bench I-Bus adapter

Goal: read the whole 256 KB AM29F200 through the C165's boot loader (BSL) without desoldering anything. Write nothing to the flash until two identical reads are saved.

## Wiring (the module alone on the adapter)

- **The bus:** the adapter's I-Bus line and GND go to the module's bus pin and GND. **Not on the bench car bus**: other modules' traffic would break the handshake, and our bytes would land on their bus.
- **Power:** 12 V to the module, through a bench supply with a current limit (~0.5 A). Pull the bus up to 12 V through ~1 kΩ, unless the adapter already does that.
- **Boot pad:** the pad next to ground (to C165 pin 47, P0L.4, through 8.2 kΩ). Short it before power-on or a reset, and keep it shorted until the ID byte arrives.
- **Reset:** a power cycle is enough. Or use TL7702B pin 2 to ground (if that chip is what we think).

## Steps

1. **`listen` first, with the pad open:** `node bsl.mjs listen --secs 10`. It sends nothing, and shows whether the module talks (I-Bus frames at 8E1 look garbled at 8N1, which is fine). It proves the wiring and that the transceiver passes bytes.
2. **`probe`, with the pad shorted, then power on:** `node bsl.mjs probe`. It sends one 0x00 and expects the echo `00`, then the ID (C165 believed `b5`). Nothing is written to the module.
   - No ID: try 4800, then 19200, then the direct 5 V method 2 in ../notes.md.
3. **`tvread.mjs look`** (fresh power-up, pad shorted): uses [PROBE](https://github.com/emdzej/probe)'s MiniMon (probe/packages/nfs/bootmode: LOADK + MINIMONK, MiniMon v2.30, the code PROBE uses on MS42 over K-line; it runs from internal RAM 0xFA40–0xFBEA, which the C165 also has). It handshakes, then reads SYSCON, BUSCON0–4, ADDRSEL1–4 and RP0H, plus 32 bytes at 0, 0x8000 … 0x100000. In BSL mode the boot ROM may cover segment 0. With the reset bus setup, chip select 0 covers everything outside the windows, so the flash should show at an alias (e.g. 0x040000) where only A0–A17 reach it. Nothing is written.
   - Pass `--id 0xNN` if `bsl.mjs probe` showed a different ID than b5.
4. **`tvread.mjs dump --base <alias> --size 0x40000 -o dump-1.bin`**: reads every 256-byte block twice and compares. Then a second run to dump-2.bin, from a fresh power-up, and `cmp` the two. Expect the C166 reset vector at 0 (often FA xx yy yy, a JMPS).
5. **Writing:** only later, with the backup saved in two places and your go. The flash driver (A29F400B) is for the bigger chip; the AM29F200 needs its own sector map.

## Safety

- The probe and listen commands never write to the module.
- Every run is logged in ../runs/.
- The bench I-Bus rule still applies: ask before sending anything on the car bus.

## 2026-12-08: the wake theory (picked up from NavX)

With the pad open, the module is silent until it hears a byte, and its first frame comes ~700 ms after our first
0x00 (runs/echo3-kline-1796684333.log). So it sleeps, and bus activity wakes it (the ELMOS transceiver probably
switches the 5 V or the reset). The pad-shorted probe sent a single 0x00: that byte woke the module, the C165 came
out of reset into the BSL afterwards, and no second 0x00 ever came. That fits "echo, no ID, then silence".

Note: the echo comes from the K-line cable itself, so it doesn't prove the module heard anything.

1. Meter check, nothing sent: pad shorted, 12 V on. Measure 5 V (TL7702 pin 8 to pin 4). 0 V means the board is
   asleep until the bus wakes it. Then send one byte (echo3.mjs) and measure again.
2. `node bsl.mjs probe --wake 1500`: one 0x00 to wake it, 1.5 s wait, then the BSL 0x00. It stops after the wake
   byte if anything answers (an ID, or I-Bus frames meaning the pad didn't take).
3. If that gives b5: `node tvread.mjs look --wake 1500`. The open question then is whether the board stays awake
   in BSL with no firmware holding it on; keep traffic going (the dump does) and watch for it dropping out.
