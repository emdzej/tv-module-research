# EEPROM

Layout, check bytes, mirror and the write path of the SW 12 EEPROM, from the `eeprom` task (loop 0x096FEE, helpers 0x096742-0x0975E0), the block table copied to RAM at start-up (flash 0x025656 -> RAM 0xC1267E) and the dump (ids 0x000-0x1F9). Interpretations are marked **(guess)**.

## The part

1 KB, addressed like a 24C08: the I2C control byte is `0xA0 + 2 * (address >> 8)` (`0x096AC2`, `0x096742`), transfers of at most 100 bytes that do not cross a 256-byte page.

| Range | Contents |
|---|---|
| 0x000-0x1FF | main copy |
| 0x200-0x3FF | mirror: every low-level routine takes a flag (R11) that adds 0x200 |

Diagnostic job 06 mode 3 only reaches the main copy (start ids below 0x1FA).

## Blocks and check bytes

The data area 0x000-0x1F3 is split into six blocks; each has a check byte in 0x1F4-0x1F9. Table at RAM 0xC1267E, 6-byte records (first id, last id, check id):

| Block | Ids | Check byte | This module: stored / computed |
|---|---|---|---|
| 1 | 0x000-0x07A | 0x1F4 | 0x4A / 0x3B **(mismatch)** |
| 2 | 0x07B-0x0F2 | 0x1F5 | 0xFF / 0xFF |
| 3 | 0x0F3-0x11A | 0x1F6 | 0x10 / 0x10 |
| 4 | 0x11B-0x156 | 0x1F7 | 0xA4 / 0xA4 |
| 5 | 0x157-0x18F | 0x1F8 | 0x79 / 0x79 |
| 6 | 0x190-0x1F3 | 0x1F9 | 0xFF / 0xFF |

**Check byte = 0xFF XOR every byte of the block, first to last id inclusive** (`0x096CE8`: `RL7 = 0xFF; RL7 ^= ram[i]`). Blocks 2-6 match the dump. Block 1 does not (XOR difference 0x71): either the firmware rejects block 1's main copy at start-up and loads the mirror, or one byte in block 1 was written without its check. **Open**; the mirror cannot be read over diagnosis.

Ids 0x1FA-0x1FF lie outside all blocks.

## Start-up check

Per block (0x096D0C):

1. Read the block and its check byte from the main copy into the RAM image (0xC128B5 + id).
2. Compute the check; equal: done.
3. Otherwise set 0xC0823D = 1 and read the block and check from the **mirror**; equal: done.
4. Otherwise restore the block from the defaults table at 0x036DC6 (records with id ranges).

The same scheme as SW 11 (main + mirror + check), but per block instead of one checksum for ids 0-3.

## The `eeprom` task and its API

The task takes messages from mailbox 0xC126A2:

| Message | Sender | Handler | Does |
|---|---|---|---|
| 0x66 | `eeprom_write` (0x09745C: R8 = id, R9 = count, R10:R11 = data) | 0x09717C | writes into the RAM image and marks the block dirty (0xC126AE); ids are capped at 0x1FA; a cache of six block slots (0xC1267E: start, end, check id) |
| 0x68 | `eeprom_read` (0x09751E, same arguments) | 0x0972FC | reads from the RAM image |
| 0x6A | `0x0975E0` (no arguments) | 0x09707C | **flush**: for each dirty block, recompute the check, write block + check to the main copy (`0x096742`) and then to the mirror (`0x0968FC`) (`0x096EDA`) |
| 0x6C | | 0x09710A | not traced |
| 0x64 | | 0x097030 | not traced (replies with 0x65) |

The firmware's own writes keep main, mirror and check bytes consistent, as long as the write is followed by a flush. Callers such as the camera job (`0x085462` / `0x085484`) do `eeprom_write` and then `0x0975E0`.

## Diagnostic write (job 07)

Job 07 (0x086228) goes to `0x084802` (or to the flash writer `0x09D8C8` in a programming session). `0x084802` checks the length (at most 0x1E), calls `eeprom_write`, reads the bytes back with `eeprom_read` and replies. **It does not call the flush.**

::: warning Not run, and not saved immediately
Job 07 has not been run on this module. A job-07 write reaches the RAM image at once, but the EEPROM only at the next flush. When the task flushes on its own (timer, power-down) is not found yet. Until it is, do not treat a job-07 write as saved: a power cut before the flush loses it, and the check byte is only recomputed at the flush.
:::

## Ids known so far

Loaded at start-up by `settings_load` (0x06D120):

| Id | RAM | This module | Use found so far |
|---|---|---|---|
| 0x00 | 0xC13928 | 0x1F | bit 0 tested near `video_setup` (NCS MULTIFUNCTION_1) |
| 0x01 | 0xC1392A | 0x00 | bit 3: camera video standard ([I/O chip and camera](/sw12/io-chip#video-standard-in-camera-mode)); bit 4: driving lock uses the IKE sensor frame ([I-Bus](/sw12/ibus#ibus-control-command-handlers)); NCS MULTIFUNCTION_2 (country) |
| 0x03 | 0xC1392D | 0x1B | bit 5: **monitor type** (0x4F frames to 0xF0 or 0x46, display timings in `video_setup`); bits 2-3 both set or 0xFF -> reset to 0x10 and saved; bit 1 tested at start-up |
| 0x04 | 0xC1392C | 0x00 | |
| 0x05 | 0xC1394E | 0x00 | NCS WIDESCREEN_MODI |
| 0x06 | 0xC1392E | 0x86 | |
| 0x07 | 0xC0805B | 0x20 | |
| 0x27 | 0xC1395A | 0x01 | |
| 0x61 | 0xC1394D | 0x06 | |
| 0x63 | 0xC0805F | 0x00 | |
| 0xFF | 0xC1394F | 0x08 | |

Other ids:

| Id | Use |
|---|---|
| 0x50, 0x51 | read on the LCM day / night frame ([I-Bus](/sw12/ibus#ibus-control-command-handlers)) |
| 0x54-0x5E | identification, as on SW 11 (RAM 0xC13F66...) |
| 0x62 | camera / AV state, written by job 0x9C and restored at every start. This module: 0 |
| 0x157-0x169 | I/O chip hardware configuration ([I/O chip](/sw12/io-chip#hardware-configuration-in-eeprom)) |
| 0x171-0x174 | picture settings (RAM 0xC08288-0xC0828B), clamped to 100 in `video_setup` |

The NCS coding file is the same as for SW 11 (TV2.C02, ids 0x00, 0x01, 0x05), but the meaning of the bits in this firmware is not yet traced beyond the uses above. NCS country coding of id 0x01 never sets bit 3.

## Open

- When the task flushes without a 0x6A message.
- Why block 1's stored check differs on this module.
- Messages 0x64 and 0x6C.
- The defaults table at 0x036DC6 (per-block defaults, needed for an emulator's blank EEPROM).
