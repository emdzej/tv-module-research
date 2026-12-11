# Patching

How this module could be patched: the routes, the free flash, the known hook points, the method and recovery, and the first draft patch. Built on [Flash programming](/sw12/flash-programming), [Boot, memory and interrupts](/sw12/boot-memory), [EEPROM](/sw12/eeprom) and [I-Bus](/sw12/ibus).

::: danger Nothing here has been run
**Nothing has been written to this module**, and no patch has been applied or tested. Jobs **07 in a programming session, 0x11, 0x1B, 0x1C and 0x9C were not run.** Job 0x9C **writes EEPROM id 0x62 persistently**; job 0x1C can erase flash. Keep a verified full read before any write.
:::

## Routes

| Route | State |
|---|---|
| 1. Stock programming path (job 0x11 + job 07) | reaches only the staging slot and the last sector; **cannot patch** |
| 2. SDA 6000 bootstrap loader | **recommended**; can read, erase and write every sector |
| 3. A diagnostic RAM write to load code | **does not exist** (traced, see the table below) |
| External programmer | the alternative to route 2 |

### 1. The stock programming path {#the-stock-programming-path}

Job 0x11 opens a programming session; in it job 07 writes words at `CPU address = tester address + 0x0F0000` through the RAM-resident AMD / SST driver. An image laid out at its CPU addresses (application from 0x020000) is sent to CPU 0x110000 and up: a second-megabyte staging slot, absent or empty on this board. The lowest reachable target is CPU 0x0F0000-0x0FFFFF (program only, no erase). The boot sectors are out of reach, so a stock-path write cannot brick the module, but it cannot patch it either. Still do not send job 0x1C (erase / installer steps) until the installer path is traced. Details: [Flash programming](/sw12/flash-programming#the-write-target).

### 2. The bootstrap loader {#the-bootstrap-loader}

The SDA 6000 has the C16x bootstrap loader in on-chip ROM (manual section 6.8):

1. **P4.0 low at the end of reset** (pin 22; also address line A16, so pull it through a resistor and release it after the answer, see [Hardware](/sw12/hardware#bootstrap-loader-pins)).
2. Over **ASC0** (P3.10 TxD0, P3.11 RxD0) the host sends a zero byte, which sets the baud rate.
3. The chip answers **0xD5**.
4. The host sends 32 bytes of code that run from internal RAM and load the rest.

The same approach as the SW 11 boot-loader work (MiniMon-style), with SDA 6000 values: the BSL sets SYSCON 0x0C00, CP 0xFA00, SP and STKUN 0xFA40, STKOV 0xFA0C, S0CON 0x8001. A second-stage loader then needs the external bus and SDRAM set-up of the reset code ([Boot](/sw12/boot-memory#boot)) before it can reach the flash, and the flash commands of the firmware's driver (AMD or SST, through REDIR1, see [Flash programming](/sw12/flash-programming#flash-chip-identification)).

Why this route: it does not depend on the firmware, it reaches every sector, and **the module cannot be bricked through it** (the loader is in the chip). It needs the board opened once to reach P4.0, and ASC0 runs over the I-Bus transceiver, whose bit compare will probably block the loader's answer ([Hardware](/sw12/hardware#the-elmos-10020b-and-the-bootstrap-loader)).

## No RAM write over the I-Bus

Every diagnostic job was read to the end, looking for an arbitrary memory / RAM write (which would let a tester load code into the SDRAM copy and call the resident flash drivers). None exists:

| Job | What it writes | Arbitrary? |
|---|---|---|
| 0x06 | nothing (read) | — |
| 0x07 (no session) | EEPROM, by id | no (id + value only) |
| 0x07 (in session) | flash staging slot / last sector only | no |
| 0x0B, 0x0E, 0x0F, 0x14 | I/O-chip and decoder I2C registers (via 0x09751E) | no (device registers) |
| 0x11 | sets flag 0xC08068, sends message 0x197 | no |
| 0x1B | I/O-chip output drivers; reads SFR 0xF07C; sub-calls 0x0853CA / 0x085E3C | no |
| 0x1C | I/O-chip outputs; in session, flash erase | no |
| 0x30 | fixed test-mode bytes 0xC080CA, 0xC13F8D | no (fixed addresses, enum values 1 / 2 / 0xA / 0xE) |
| 0x9B | display / picture index (x5 table), sets 0xC13952, calls 0xE87C | no (fixed byte + index) |
| 0x9C | EEPROM id 0x62 + camera on / off | no |
| 0x9D | sets 0xC13952, calls 0xE87C | no (fixed byte) |
| 0x9F | diagnostic replies only | no |
| baud (0x0888C0) | S0CON / S0BG from a 1-4 code | no (fixed SFRs) |

So route 3 is closed: the stock firmware exposes no primitive to write code into RAM, and the only flash it will write through diagnosis is the staging slot (absent / empty here) and the blank tail of the last sector, neither of which can carry a hook into running code.

## Free flash for patch code

CPU address = file offset; physical = CPU - 0x10000 above 0x018000. Sector names assume the Am29F800BB.

| CPU range | Physical | Size | Note |
|---|---|---|---|
| 0x018000-0x01FFFF | 0x008000-0x00FFFF | 32 KB | **the whole sector SA3, blank**: can be erased and written on its own without touching code |
| 0x001200-0x003FFF, 0x004100-0x005FFF, 0x006200-0x007FFF | same | 11.5 + 7.75 + 7.5 KB | blank parts of the boot sectors SA0-SA2: avoid (the boot code and its flash driver live there) |
| 0x02018D-0x020FFF, 0x023048-0x023FFF, 0x024808-0x024FFF | 0x01018D-... | 3.6, 3.9, 2.0 KB | blank gaps in the first 64 KB application sector (shared with the boot stubs, the RTOS tables and the copy tables) |
| 0x0FF5D6-0x0FFFFF | 0x0EF5D6-0x0EFFFF | 2.5 KB | end of the last application sector |

External SDRAM (0x800000+) has room for code that the patch copies there at start-up, as the firmware itself does for the interrupt stubs.

## Hook points known so far

| Purpose | Where | Note |
|---|---|---|
| Keep the audio source (P4) | the `sound` task's `CALLS 0x09:0x79DC` at 0x09BEBC, or the requested source in RAM 0xC14037 | one call site ([I-Bus](/sw12/ibus#audio-source-cmd-0x4e)); draft below |
| Camera on / off from the I-Bus (trigger on demand) | add a case to `ibus_control`'s command switch at 0x06F956 (for example 0x13 reverse gear, or custom 0x4E codes), calling `camera_on` 0x06D612 / `camera_off` 0x06D55A **without** the EEPROM write that job 0x9C does | whether `camera_on` alone gives the same picture as the stock trigger wire is open ([I/O chip](/sw12/io-chip#the-camera-trigger-wire)) |
| Camera input / standard | `video_input_1_camera` 0x096174 (decoder input register 0x21 = 0x0401), `video_standard_set` 0x095CB2 (EEPROM id 0x01 bit 3) | |
| PDC overlay | the `osd` / `TVosd` tasks and the SDA 6000 display generator | not mapped yet ([Display generator](/sw12/display#for-a-pdc-overlay)) |
| Options | EEPROM blocks 0x157-0x18F or 0x190-0x1F3: free ids not checked | any option byte must be written through the firmware's path (cache + flush) or with its block check byte recomputed ([EEPROM](/sw12/eeprom#blocks-and-check-bytes)) |

## Patch method

Once a loader runs:

1. Read the whole flash twice through the loader and compare with `flash.bin`. This also gives the bytes of 0xE000-0xFFFF that diagnosis cannot read.
2. Put new code into sector SA3 (CPU 0x018000-0x01FFFF): erase SA3, program.
3. Hooks inside existing code, either:
   - (a) **clear-only word changes**: a `CALLS ss:off` can be turned into `CALLS 01:off` when `ss & 1` and `off` is 0x8000 or above, with the cave at CPU 0x01:off (the trick used for the SW 11 patches), or
   - (b) read, erase and rewrite the 64 KB sector that holds the hook.
4. **Integrity checks:** only the image marker `03 30 32 31` was found. It sits in the image header at CPU 0x020006 (`8E 55 01 00 00 00 03 30 32 31 03 30 32 31 0F 0F 0F 00`, aliased at 0x010006). **No whole-image checksum** was found in the boot code or the application; job 0x1C sub-jobs F0-F8 are programming-session steps, not checksums as on SW 11.
5. **Leave unchanged:** the boot sectors (CPU 0x000000-0x007FFF), the header (0x020000-0x0200FF), the interrupt stub table (0x021000-0x0211FF) and the version string (0x02FFF0-0x02FFFF).
6. **Never create a second marker** outside the primary range: the update installer (`0x09D6C2`, run on the shutdown / restart path and at start-up) rescans the banks and, when the image found lies outside CPU 0x020000-0x110000, erases 15 x 64 KB and copies that image over the primary.

::: warning Boot scan not fully understood
The boot scan reads a word pair at 0xFF:FFFC through REDIR1 for bank values 1-0x1F. How that address maps onto the header was not worked out (the CPU segment ends at xxFFFC do not hold the marker; 0x02FFF0 holds the version string "...ersion 1.12.00"). See also the open contradiction on [Boot, memory and interrupts](/sw12/boot-memory#bench-reads-of-the-mapping).
:::

## Recovery

- Through the BSL: always (on-chip ROM).
- Without it: the boot path this module takes copies the image from flash into SDRAM; a damaged image or marker would leave a module that does not start. Keep a verified full read before any write.

## Draft patch P4: keep the current audio source

::: warning Draft, not applied, not tested
Needs a working write route (the bootstrap loader) and should be tried in an emulator or on the bench first. Source: [`86945298/patches/p4-keep-audio-v0.md`](https://github.com/emdzej/tv-module-wiki/blob/main/86945298/patches/p4-keep-audio-v0.md).
:::

**What it does:** the module never asks the radio for TV sound (`3B 05 68 4E 01 ..`) any more; the radio keeps its current source when the TV screen opens. If the driver chooses TV as the source on the radio, the radio switches itself (it sends `68 .. .. 4E 01` and the module follows it). Other requests (navigation announcement, radio) are unchanged. No option byte in v0: always active.

**Where:** the only normal request is the `sound` task's `CALLS 0x09:0x79DC` at **CPU 0x09BEBC**, with the requested source in R8 (loaded from RAM 0xC14037 just before). `0x0979DC` sends `3B 05 68 4E <R8> ..` when R8 differs from the last source sent (0xC13950). The other caller (the CMD 0x02 handler at 0x06E454) re-sends the last source actually sent; since TV is never sent after the patch, it cannot re-request TV, so no change is needed there.

**Bytes** (CPU address = file offset in `flash.bin`; physical = CPU - 0x10000):

| What | CPU | Physical | Sector (Am29F800BB) | Old | New |
|---|---|---|---|---|---|
| cave | 0x018000-0x018009 | 0x008000-0x008009 | SA3 (0x008000-0x00FFFF, blank) | `FF` x 10 | `48 81 3D 01 DB 00 FA 09 DC 79` |
| hook | 0x09BEBC-0x09BEBF | 0x08BEBC-0x08BEBF | SA11 (0x080000-0x08FFFF) | `DA 09 DC 79` | `DA 01 00 80` |

Cave:

```
018000  4881       CMP     R8, #1          ; source = TV?
018002  3d01       JMPR    cc_NZ, 0x018006
018004  db00       RETS                    ; yes: do not ask the radio
018006  fa09dc79   JMPS    0x09:0x79DC     ; no: the original request
```

Hook: `09BEBC  da010080  CALLS 0x01:0x8000`.

**Writing it:**

- The cave goes into the blank sector SA3: program only, no erase.
- The hook is **not clear-only** (`79` -> `80` needs bit 7 set), so sector SA11 has to be read, erased and rewritten with the one word changed. Read it twice first and compare.
- Untouched: the boot sectors, the image header and marker, the stub table, the version string.
- Back to stock: rewrite SA11 with the original word (the cave can stay).

**Execution:** the module runs its application from an SDRAM copy made at every start (REDIR = 0x4004), so a hook written to flash takes effect at the next start. The cave at CPU 0x018000 lies below the redirected range (which starts at CPU 0x020000) and is fetched from flash sector SA3 directly.

**Open before use:**

- Confirm that CPU 0x018000 executes from flash SA3 (the mapping says CPU 0x018000-0x01FFFF = static 0x008000-0x00FFFF; not yet seen running). It is the one part of the patch outside the copied image.
- Test the TV screen, the AV screen and a navigation announcement with the radio on.
