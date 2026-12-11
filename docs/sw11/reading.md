# Reading the flash

The 256 KB flash has been read three times, by two independent routes, with identical results. No board work beyond
the boot pad is needed for the first route, and none at all for the second. Nothing was written to the module.

| Read | Route | Result |
|---|---|---|
| `dump-1.bin` | C165 bootstrap loader, MiniMon, split link | 262,144 bytes |
| `dump-2.bin` | same, from a separate power-up | byte-identical to `dump-1.bin` |
| I-Bus read | diagnostic job 06 mode 2, stock firmware running | byte-identical to `dump-1.bin` |

**sha256 `55c0b0c8da18527979f88ae0cf8f2ba5e416c5c4c12a878dbeb47ff3182cfb67`.** The image starts `FA 00 00 02`
(`JMPS 0x0200`, the reset vector). It contains the Loewe firmware: TV standards, the country list, teletext and the
OBC-style overlay texts, but no plain version string. The dumps are on [Downloads](/downloads).

::: warning Back up before writing anything
The C165 has no internal program memory. A bad flash leaves the board unable to start until it is recovered through
the bootstrap loader or a programmer. Keep both identical reads in two places before any write.
:::

## Route 1: the C165 bootstrap loader

The C165 has a bootstrap loader (BSL) in ROM. It runs on ASC0, the same UART that drives the I-Bus through the ELMOS
transceiver, and is entered by holding P0L.4 low while the chip leaves reset.

### Why a split link

The bus side of the transceiver passes the host's bytes to the C165 fine (the same way Bosch ME7 ECUs are flashed
in BSL mode over the K-line), but its bit-compare logic blocks the C165's replies, which come too soon after a
received byte. See [Hardware: bit compare](/sw11/hardware#bit-compare-blocks-the-loader-replies). So:

- **Send** on an ordinary I-Bus / K-line adapter connected to the module's bus pin and GND.
- **Receive** with a 5 V TTL USB-UART adapter, its RX on C165 pin 20 (TxD0) and its GND on board ground. The
  transceiver's input is only a second listener on that pin, so there is no conflict. Never use RS-232 levels.

The bus is single-wire and half-duplex: every byte sent comes back as an echo on the bus adapter, which the tool must
ignore.

### Set-up

- The module alone on the adapter, **not** on a car bus: other modules' traffic breaks the handshake, and the
  loader's bytes would land on their bus.
- 12 V from a bench supply with a current limit (about 0.5 A). Pull the bus up to 12 V through about 1 kΩ unless the
  adapter does.
- Boot pad shorted to its neighbouring ground before power-on, kept shorted through the wake byte (a soldered
  jumper is more reliable than a hand-held one).
- 9600 baud, 8N1. The bootstrap loader ignores framing differences; normal I-Bus traffic is 8E1.

### Sequence

1. **Wake:** send one `0x00` and wait about 1.5 s. The module is asleep until it hears the bus, and the C165 leaves
   reset only after that byte.
2. **Handshake:** send `0x00`. The C165 answers its ID byte **`b5`** on pin 20.
3. **Loaders:** send the 32-byte primary loader and then the secondary loader. The read used the normal MiniMon pair
   (`LOAD.HEX`, 32 bytes, and `MINIMON.HEX`, 392 bytes) from MiniMon v2.30, not the K-line variant (the K-line
   loader waits to hear its own echo, which the split link never gives it). MiniMon runs from internal RAM.
4. **Look:** read the bus configuration and a few probe addresses (nothing is written).
5. **Dump:** read 256 KB from the flash alias at 0x040000. One full read took about 9.5 minutes at 9600 baud.

The second read was done from a fresh power-up, and the two files compared.

### What the look step showed

With the reset bus configuration the flash is readable without touching any register:

| Register | Value |
|---|---|
| SYSCON | 0x0E00 |
| BUSCON0 | 0x0680 |
| BUSCON1-4, ADDRSEL1-4 | 0x0000 |
| RP0H | 0x007F |

| Address | Content |
|---|---|
| 0x000000 | the C165 boot ROM (`5c 15 db 14 ...`), which covers segment 0 in BSL mode |
| 0x040000, 0x080000, 0x0C0000, 0x100000 | the flash (`fa 00 00 02 ff ff ff ff fa 00 00 17 ...`), aliased every 0x40000 because only A0-A17 reach the chip |

### The scripts

The Node scripts in [`bsl/`](https://github.com/emdzej/tv-module-wiki/tree/main/bsl) did this. They use the
MiniMon protocol client of the [PROBE](https://github.com/emdzej/probe) suite and a local MiniMon install by
absolute path, so they need adjusting on another machine.

| Script | What it does |
|---|---|
| `bsl.mjs listen` | sends nothing, shows whether the module talks (proves wiring and transceiver) |
| `bsl.mjs probe [--wake 1500]` | one `0x00`, expects the echo and then the ID; never writes |
| `dual.mjs` | listens on the bus and on pin 20 at once; this is how `b5` was found on pin 20 only |
| `splitread.mjs look [--wake 1500]` | split-link handshake, then reads the bus registers and probe addresses |
| `splitread.mjs dump --base 0x040000 --size 0x40000 -o dump-1.bin [--attached]` | the dump; `--attached` reuses a MiniMon session that is still running |
| `tvread.mjs` | the earlier single-adapter version with the K-line MiniMon pair (reads each block twice and compares); superseded by `splitread.mjs` once the bit compare was found |
| `ping.mjs`, `echo3.mjs`, `lines.mjs`, `listen8e1.mjs` | bench helpers used while finding the wake and echo behaviour |

The bench logs are in [`runs/`](https://github.com/emdzej/tv-module-wiki/tree/main/runs).

### Writing (not done)

The same route can program the flash: the MiniMon install has an AM29F200B driver (`A29F200B.hex`). This has not
been used and needs the owner's go.

## Route 2: over the I-Bus with diagnostic job 06

The running firmware has a memory-read job with no authentication. Mode 2 reads any address from 0 to 0x7FFFF, up to
20 bytes per request:

```
3F 08 ED 06 02 a1 a2 a3 nn XOR       request: mode 2, 24-bit address a1 a2 a3, count nn (max 0x14)
ED (nn+3) 3F A0 data... XOR          reply
```

Example: `3F 08 ED 06 02 04 00 00 14 CE` reads 20 bytes at 0x040000.

- The address is a plain big-endian 24-bit value, masked to 19 bits. (An earlier reading of the code had the shifts
  off by one; a request built that way for 0x8C returned the bytes at 0x10C, which settled it.)
- A count of 0 gets `ED 03 3F B0`; counts above 0x14 are clamped.
- The full read used the flash alias at **0x040000-0x07FFFF**, 20 bytes per request, and took about 18 minutes with
  the stock firmware running. In normal running the low alias has RAM in the 0xC000-0xFFFF window of segment 0, so
  the low addresses do not all return flash.
- The result was byte-identical to `dump-1.bin`.

Mode 3 of the same job reads the EEPROM (`3F 08 ED 06 03 00 hi lo nn XOR`, ids 0-0x3FF); see
[Diagnostic jobs](/sw11/diagnosis#job-0x06-read-memory).

The script that drove this read is not in the repository.

## Checksums to compare against

| Checksum | Value | Source |
|---|---|---|
| sha256 of the 256 KB image | `55c0b0c8da18527979f88ae0cf8f2ba5e416c5c4c12a878dbeb47ff3182cfb67` | both BSL reads, the I-Bus read |
| Loader / job 1C `F1`: 16-bit byte sum of 0x0000-0x3FFF (boot sector) | 0xAB66 | computed by replaying the routine on the dump |
| Loader / job 1C `F0`: 16-bit byte sum of 0x4000-0x3FFFF | 0x3F57 | computed; the SRAM-shadowed window is blank flash, so this is the plain byte sum |

The two 16-bit sums have not yet been compared with a reply from a real module. Job 0x1C sub 0xF0 / 0xF1 returns
them from the running application (`3F 04 ED 1C F0 3A`) without entering the loader; see
[Diagnostic jobs](/sw11/diagnosis#job-0x1c-control-and-service-functions).

## Writing over the I-Bus

The firmware also contains a RAM flash loader, entered with diagnostic job 0x11, that can erase and program the
application sectors with I-Bus-framed commands. It is described on
[Firmware architecture](/sw11/firmware#the-ram-flash-loader). No tool drives it yet, and it has not been used.
