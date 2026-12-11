# 86945298 SW12: how this module can be patched

Summary of the routes, the free space, the known hook points and the recovery. Built on `flash_programming.md`, `boot_memory_interrupts.md`, `eeprom.md` and `ibus.md`. **Nothing here has been run on the module.**

## 1. The stock programming path: target not settled, do not use

Job 0x11 opens a programming session; in it job 07 writes words at `CPU address = tester address + 0x0F0000` (bank base 0xC080D5 + request byte 5, address bytes 6-7) through the RAM-resident AMD / SST driver (`flash_programming.md`). So an image laid out at its CPU addresses (application from 0x020000) is sent to CPU 0x110000 and up.

**Traced 2026-12-11 (`flash_programming.md` section 4b):** the driver maps CPU addresses exactly like the reads, and job 07 writes to `logical + 0x0F0000`: a normal update lands in a second-megabyte staging slot (physical 0x100000+, absent or empty here), and the lowest reachable target is CPU 0x0F0000-0x0FFFFF (program only, no erase). The boot sectors are out of reach, so a stock-path write cannot brick the module, but it cannot patch it either. Still do not send job 0x1C (erase / installer steps) until the installer path is traced.

## 2. The bootstrap loader (recommended)

The SDA 6000 has the C16x bootstrap loader in on-chip ROM (manual section 6.8): **P4.0 low at the end of reset** (pin 22, which is also address line A16, so it is probably pulled through a resistor on the board, like the boot pad of the SW11 module), then over **ASC0 (P3.10 TxD0, P3.11 RxD0)**: the host sends a zero byte (sets the baud rate), the chip answers **0xD5**, the host sends 32 bytes of code that run from internal RAM and load the rest. The same approach as the SW11 BSL work (`../../../bsl/`, MiniMon), with SDA 6000 values: BSL sets SYSCON 0x0C00, CP 0xFA00, SP and STKUN 0xFA40, STKOV 0xFA0C, S0CON 0x8001. A second-stage loader then needs the external bus and SDRAM set-up of the reset code (`boot_memory_interrupts.md` section 2) before it can reach the flash, and the flash commands of `flash_programming.md` section 5 (AMD or SST, through REDIR1).

Why this route: it does not depend on the firmware, it can read, erase and write every sector, and **the module cannot be bricked through it** (the loader is in the chip). Needs the board opened once to reach P4.0 and the ASC0 lines (where ASC0 goes on the connector, I-Bus transceiver or a test pad, is not known yet).

## 3. Free flash for patch code

| CPU range | Physical | Size | Note |
|---|---|---|---|
| 0x018000-0x01FFFF | 0x008000-0x00FFFF | 32 KB | **the whole Am29F800BB sector SA3, blank**: can be erased and written on its own without touching code |
| 0x001200-0x003FFF, 0x004100-0x005FFF, 0x006200-0x007FFF | same | 11.5 + 7.75 + 7.5 KB | blank parts of the boot sectors SA0-SA2: avoid (the boot code and its flash driver live there) |
| 0x02018D-0x020FFF, 0x023048-0x023FFF, 0x024808-0x024FFF | 0x01018D-... | 3.6, 3.9, 2.0 KB | blank gaps in the first 64 KB application sector (shares it with the boot stubs, the RTOS tables and the copy tables) |
| 0x0FF5D6-0x0FFFFF | 0x0EF5D6-0x0EFFFF | 2.5 KB | end of the last application sector |

External SDRAM (0x800000+) has room for code that the patch copies there at start-up, as the firmware itself does for the interrupt stubs.

## 4. Hook points known so far

| Purpose | Where | Note |
|---|---|---|
| Keep the audio source (P4) | the `sound` task's `CALLS 0x09:0x79DC` at 0x09BEBC, or the requested source in RAM 0xC14037 | one call site (`ibus.md` section 3) |
| Camera on / off from the I-Bus (P2-style trigger, on demand) | add a case to `ibus_control`'s command switch at 0x06F956 (for example 0x13 reverse gear, or our own 0x4E codes), calling `camera_on` 0x06D612 / `camera_off` 0x06D55A **without** the EEPROM write that job 0x9C does | whether `camera_on` alone gives the same picture as the stock trigger wire is open (`io_chip.md`) |
| Camera input / standard | `video_input_1_camera` 0x096174 (decoder input register 0x21 = 0x0401), `video_standard_set` 0x095CB2 (EEPROM id 0x01 bit 3) | |
| PDC overlay | the `osd` / `TVosd` tasks and the SDA 6000 display generator | not mapped yet (frame buffer, graphic accelerator lists) |
| Options | EEPROM block 0x157-0x18F or 0x190-0x1F3 have free ids? not checked; any option byte must be written through the firmware's path (cache + flush) or with its block check byte recomputed (`eeprom.md`) | |

## 5. Patch method once a loader runs

1. Read the whole flash twice through the loader and compare with `../../flash.bin` (also gives the bytes of 0xE000-0xFFFF that diagnosis cannot read).
2. Put new code into sector SA3 (CPU 0x018000-0x01FFFF): erase SA3, program.
3. Hooks inside existing code: either (a) clear-only word changes (a `CALLS ss:off` can be turned into `CALLS 01:off` when `ss & 1` and `off` is 0x8000 or above, with the cave at CPU 0x01:off, the SW11 v4 trick), or (b) read, erase and rewrite the 64 KB sector that holds the hook.
4. **Integrity checks found:** only the image marker `03 30 32 31`. It sits in the image header at CPU 0x020006 (`8E 55 01 00 00 00 03 30 32 31 03 30 32 31 0F 0F 0F 00`, aliased at 0x010006). The boot scan reads a word pair at 0xFF:FFFC through REDIR1 for bank values 1-0x1F; how that address maps onto this header was not worked out (the CPU segment ends at xxFFFC do not hold the marker; 0x02FFF0 holds the version string "...ersion 1.12.00"), and on the bench the module runs from the SDRAM copy with REDIR = 0x4004, the value the boot code sets only on its "no marker found" fallback (`boot_memory_interrupts.md`), so the scan probably does not find it. **No whole-image checksum was found** in the boot code or the application: job 0x1C sub-jobs F0 / F2 / F4 / F6 / F8 are programming-session steps (F0 reaches the erase path through 0x09DA46 / 0x09D7A6), not checksums as on SW11. Rule for patches: leave the boot sectors (CPU 0x000000-0x007FFF), the header (0x020000-0x0200FF), the interrupt stub table (0x021000-0x0211FF) and the version string (0x02FFF0-0x02FFFF) unchanged.
5. **The update installer** (`0x09D6C2`, called from `0x09CDB4`, the shutdown / restart path, and at start-up through 0x022FA8): it rescans the banks (`0x098FF0`) and, when the image found lies outside CPU 0x020000-0x110000, erases 15 x 64 KB and copies that image over the primary. A patch must never create a second marker outside the primary range, or the module would try to install it.

## 6. Recovery

- Through the BSL: always (on-chip ROM).
- Without it: the boot path that this module takes copies the image from flash into SDRAM; a damaged image or marker would leave a module that does not start. Keep a verified full read before any write.

## 7. Can the firmware be made to write RAM over the I-Bus? No (traced 2026-12-11)

Every diagnostic job was read to the end, looking for an arbitrary memory / RAM write (which would let a tester load code into the SDRAM copy and call the resident flash drivers). None exists:

| Job | What it writes | Arbitrary? |
|---|---|---|
| 0x06 | nothing (read) | — |
| 0x07 (no session) | EEPROM, by id | no (id + value only) |
| 0x07 (in session) | flash staging slot / last sector only (section 1) | no |
| 0x0B, 0x0E, 0x0F, 0x14 | I/O-chip and decoder I2C registers (via 0x09751E) | no (device registers) |
| 0x11 | sets flag 0xC08068, sends msg 0x197 | no |
| 0x1B | I/O-chip output drivers; reads SFR 0xF07C; sub-calls 0x0853CA / 0x085E3C | no |
| 0x1C | I/O-chip outputs; in session, flash erase (section 1) | no |
| 0x30 | fixed test-mode bytes 0xC080CA, 0xC13F8D | no (fixed addresses, enum values 1/2/0xA/0xE) |
| 0x9B | display/picture index (x5 table), sets 0xC13952, calls 0xE87C | no (fixed byte + index) |
| 0x9C | EEPROM id 0x62 + camera on/off | no |
| 0x9D | sets 0xC13952, calls 0xE87C | no (fixed byte) |
| 0x9F | diagnostic replies only | no |
| baud (0x0888C0) | S0CON / S0BG from a 1-4 code | no (fixed SFRs) |

So **route 3 is closed**: the stock firmware exposes no primitive to write code into RAM, and the only flash it will write through diagnosis is the staging slot (absent/empty here) and the blank tail of the last sector, neither of which can carry a hook into running code. The bootstrap loader (section 2) remains the way to patch; an external programmer is the alternative.
