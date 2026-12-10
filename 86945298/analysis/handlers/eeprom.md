# 86945298 SW12: EEPROM layout, check bytes, mirror and the write path

Source: `../full.asm` (task loop 0x096FEE and helpers 0x096742-0x0975E0), the block table copied to RAM at start-up (flash 0x025656 -> RAM 0xC1267E), `../../eeprom.bin` (ids 0x000-0x1F9 read over diagnosis). **Fact** = read from the listing or checked against the dump, **(guess)** = interpretation.

## 1. The part

1 KB, addressed like a 24C08: the I2C control byte is `0xA0 + 2 * (address >> 8)` (`0x096AC2`, `0x096742`), transfers of at most 100 bytes that do not cross a 256-byte page. **Main copy 0x000-0x1FF, mirror 0x200-0x3FF**: every low-level routine takes a flag (R11) that adds 0x200. Diagnostic job 06 mode 3 only reaches the main copy (start ids below 0x1FA).

## 2. Blocks and check bytes

The data area 0x000-0x1F3 is split into six blocks; each has a check byte in 0x1F4-0x1F9. Table (RAM 0xC1267E, 6-byte records: first id, last id, check id):

| Block | Ids | Check byte | This module: stored / computed |
|---|---|---|---|
| 1 | 0x000-0x07A | 0x1F4 | 0x4A / 0x3B **(mismatch)** |
| 2 | 0x07B-0x0F2 | 0x1F5 | 0xFF / 0xFF |
| 3 | 0x0F3-0x11A | 0x1F6 | 0x10 / 0x10 |
| 4 | 0x11B-0x156 | 0x1F7 | 0xA4 / 0xA4 |
| 5 | 0x157-0x18F | 0x1F8 | 0x79 / 0x79 |
| 6 | 0x190-0x1F3 | 0x1F9 | 0xFF / 0xFF |

**Check byte = 0xFF XOR every byte of the block, first to last id inclusive** (`0x096CE8`: `RL7 = 0xFF; RL7 ^= ram[i]`). Checked: blocks 2-6 match the dump. Block 1 does not (XOR difference 0x71): at the next start the firmware will reject block 1's main copy and load the mirror (section 3), or one byte in block 1 was written without its check (**open**, the mirror cannot be read over diagnosis).

Ids 0x1FA-0x1FF lie outside all blocks.

## 3. Start-up check (0x096D0C, per block)

1. Read the block and its check byte from the main copy into the RAM image (0xC128B5 + id).
2. Compute the check; equal: done.
3. Otherwise set 0xC0823D = 1 and read the block and check from the **mirror**; equal: done.
4. Otherwise restore the block from the defaults table at 0x036DC6 (records with id ranges).

The same scheme as SW11 (main + mirror + check), but per block instead of one checksum for ids 0-3.

## 4. The `eeprom` task and its API

The task (loop at 0x096FEE) takes messages from mailbox 0xC126A2 (message types listed after it: 0x64, 0x66, 0x68, 0x6A, 0x6C).

| Message | Sender | Handler | Does |
|---|---|---|---|
| 0x66 | `eeprom_write` (0x09745C: R8 = id, R9 = count, R10:R11 = data) | 0x09717C | writes into the RAM image and marks the block dirty (0xC126AE); ids are capped at 0x1FA; a cache of six block slots (0xC1267E, start, end, check id) |
| 0x68 | `eeprom_read` (0x09751E, same arguments) | 0x0972FC | reads from the RAM image |
| 0x6A | `0x0975E0` (no arguments) | 0x09707C | **flush**: for each dirty block, recompute the check, write block + check to the main copy (`0x096742`) and then to the mirror (`0x0968FC`) (`0x096EDA`) |
| 0x6C | | 0x09710A | not traced |
| 0x64 | | 0x097030 | not traced (replies with 0x65) |

So the firmware's own writes keep main, mirror and check bytes consistent, as long as the write is followed by a flush. Callers such as the camera job (`0x085462` / `0x085484`) do `eeprom_write` then `0x0975E0`.

## 5. Diagnostic write (job 07)

Job 07 (0x086228) goes to `0x084802` (or `0x09D8C8` when a flag is set). `0x084802` checks the length (at most 0x1E), calls `eeprom_write`, reads the bytes back with `eeprom_read` and replies. **It does not call the flush.** So a job-07 write reaches the RAM image at once, and the EEPROM only at the next flush. When the task flushes on its own (timer, power-down) is not found yet. **Do not treat a job-07 write as saved** until that is known; a power cut before the flush loses it, and the check byte is only recomputed at the flush.

## 6. Ids known so far

See `../DISASSEMBLY.md` section 9 (start-up settings 0x00-0x07, 0x27, 0x61, 0x63, 0xFF; picture 0x171-0x174; identification 0x54-0x5E), `io_chip.md` (hardware configuration 0x157-0x169) and `boot_memory_interrupts.md` section 7 (0x62, the camera / AV state).

## 7. Open

- When the task flushes without a 0x6A message.
- Why block 1's stored check differs on this module.
- Messages 0x64 and 0x6C.
- The defaults table at 0x036DC6 (per-block defaults, needed for an emulator's blank EEPROM).
