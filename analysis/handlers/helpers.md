# Helpers, the second table at 0x12F2D, and the bus C protocol

Scope: the helpers and tables that earlier reviews left unread. Everything not marked (guess) was read from `full.asm` or from `dump-1.bin`. Addresses are logical. "Operand 0x8xxx" means the RAM address 0xCxxx (DPP2 = 3). Data pointers are `page * 0x4000 + (offset & 0x3FFF)`. Frame bytes are numbered as `rx_peek(i)`: 0 SRC, 1 LEN, 2 DST, 3 CMD, 4 data0.

## 0. Corrections to earlier notes

| Earlier note | What the code shows |
|---|---|
| 0x027018 "walks the 6-byte records at 0x12F2D" | It does not walk anything. It writes six bytes (one per OSD plane) at one cell. The walker is 0x029554 (section 3). |
| The table at 0x12F2D has 6-byte records | It has 4 entries of 69 bytes: a 3-byte cell address plus 11 records of 6 bytes. |
| 0x02ABAE has 3 callers in reset paths | It has 12 call sites. 6 are followed at once by `SRST`. See section 1.4. |
| 0x02BB1A has 37 callers | The listing shows 35 direct `CALLS`. |
| Bus C read form returns a frame of LEN + 2 bytes | It reads LEN + 1 bytes: the I-Bus frame without the final XOR byte (section 5.2). |
| P2.13 is a "coding strap" (diag job 0x1B sub 0x05) | Sub 0x05 samples P2.9, P2.11 and P2.13, which are the three input pins of bus C (SDA in, SCL in, and the poll-gate line). |

## 1. Helper entries

### 1.1 0x02AEB0 `preset_load(n)` and its twin 0x02AE9A `preset_store(n)`

| Item | Value |
|---|---|
| Role | Fact: reads EEPROM config id `0x119 + 2*n` with `cfg_read` (0x02A60E) and stores the byte in RAM 0x8454 (current channel). 0x02AE9A is the write twin: `cfg_write(0x119 + 2*n, 0x8454)`. |
| Arguments | R8 = n (byte). Valid n is 1..0x1E (the callers loop 1..0x1E). |
| State touched | 0x8454 (written). `cfg_read` may bump the EEPROM error counter id 0x1B. A second `cfg_read` argument is a stack status byte. |
| Callers | 0x01F834 (in 0x01F82E, first call), 0x022246 (in 0x02221C, loop n = 1..0x1E), 0x023580 and 0x023592 (in 0x02357A, 0 direct callers). 0x02AE9A is called from 0x01FA7C, 0x0225D4 and 0x0235A0. |
| Meaning | Fact: 0x02221C loops over all 30 slots, compares the slot value with the saved 0x8454 and the saved country 0x8442, and when both match it sets 0x8459 (slot number) to that slot. 0x8459 is the "current memory slot". So the 30 slots hold one channel number each. (guess) these are the station presets ("MEMO"), the 0x02357A loop copies or sorts them. |
| Note | Ids are 0x11B, 0x11D ... 0x155 (odd ids, stride 2). The even ids between them are not touched by these helpers. Id 0x11B is also the terminator value in the default tables (diag_jobs.md section 16); that is only a shared number. |

Why 0x01F82E calls it first: 0x01F82E(n) is "go to preset n". The channel comes from the slot (0x8454), then the country 0x8442 is clamped to 1..0xE0 and the band plan is looked up (peripherals.md section 4.3).

### 1.2 0x02ADDA `load_picture_profile`

| Item | Value |
|---|---|
| Role | Fact: loads one set of 30 picture or colour setting bytes from the EEPROM into RAM. The set is chosen by a profile index. |
| Arguments | None. Profile index is RAM 0x8462 when flag 0xFD00.13 is set, else 0x843E. |
| Table | Flash 0x135EA: four start ids `7B 99 B7 D5`. This is 0x7B + 30*k, so the four sets are ids 0x7B-0x98, 0x99-0xB6, 0xB7-0xD4, 0xD5-0xF2 (matches diag_jobs.md section 16). The index is not range-checked (an index above 3 reads the table bytes that follow). |
| Records | Flash 0x135EE, 12 bytes each, 30 records, terminator word 0x011B at 0x13756. Layout: `+0` id word, `+2` default, `+3` min, `+4` max, `+6` flags, `+8` far pointer to the RAM destination (offset16, page16). It is the same layout as the settings table at 0x1312E. |
| Behaviour | For record i it calls `cfg_read(start + i)`. If the read status is OK it stores the value to the destination, otherwise it stores the record default. The record's own id word is not used (only the terminator test). Records 23-25 carry ids 0x93, 0x94, 0x95 while the sequential ids would be 0x92, 0x93, 0x94, and record 26 repeats 0x95: a mismatch inside the table, cause unknown. |
| Destinations | RAM 0xCA78-0xCABF (scattered bytes, for example 0xCABA-0xCABF, 0xCAAE-0xCAB3, 0xCAA2-0xCAA7, 0xCA9C-0xCAA0). After the loop it copies 0xCAA0 to 0xCA82, 0xCAB1 to 0x851A and 0xCAB2 to 0x8519. |
| State touched | RAM 0xCA78-0xCABF, 0xCA82, 0x851A, 0x8519. Reads the EEPROM through bus A. No writes to the EEPROM. |
| Callers (7) | 0x02ABA2 (end of 0x02A9E8, the start-up settings load/integrity routine: after it unpacks the shadow bytes into flags and copies `0xBD47` to 0x8443), 0x0248AC (CMD 0x5B, after setting 0xFD00.13 from data0 bit 0 of a frame from SRC 0xD0), 0x025A46 (diag job 0x1C sub 0x26, right after `save_settings`), 0x033206, 0x033220, 0x03F47A, 0x03F490 (four small pieces that copy 0xFCDF or 0xBCDF into 0x843E or 0x8462, then call this and 0x027EA4). |
| Records | 30 records of 12 bytes at flash 0x135EE: `id16, default, min(0), max(0xFF), flags 0x0004, RAM-dest off16, page16 (3)`. Destinations are scattered through RAM 0xCA78-0xCABF (ids 0x7B-0x80 -> 0xCABA-0xCABF, 0x81-0x86 -> 0xCAAE-0xCAB3, 0x87-0x8C -> 0xCAA2-0xCAA7, 0x8D-0x91 -> 0xCA9C-0xCAA0, 0x93 -> 0xCA83, 0x94 -> 0xCA7B, 0x95 -> 0xCA7C and 0xCA78, 0x96-0x98 -> 0xCAA8-0xCAAA). Defaults in groups of six look like per-block register sets (e.g. 0x81-0x86 = FF 0F 0F 9C F5 FF). |
| Meaning | **Resolved (structure fact, purpose strong guess).** The RAM destinations are the source buffers of the 12 records at flash 0x12E82 (`field 0, row 3, column 0x14-0x1F`, data pointer page 3 offset 0x0A78-0x0ABF, 6 bytes each). 0x027EA4 walks that table and calls 0x027018, which writes six bytes (one per byte position) into one MEGATEXT cell: block 0 row 3, columns 20-31. Block 0 rows 3 and 6 hold the chip's display-register words as memory cells (`megatext_registers.md`), so **each profile set is a set of MEGATEXT display-register words** (screen position, colours, attributes of the OSD), 30 of the 72 bytes coming from the EEPROM and the rest fixed. The bytes 0xCAB1/0xCAB2 (column 0x15, positions 3 and 4) are also copied to 0x851A/0x8519 and split into nibbles by 0x027F1C (two 4-bit fields each). The earlier search missed all users because the code addresses this RAM as `EXTP #3` + offset 0x0Axx. Selection: 0x843E (diag job 0x1C sub 0x26) or 0x8462 when `0xFD00.13` is set by CMD 0x5B from SRC 0xD0 (light control module). In BMW I-Bus usage 0x5B from the LCM is the lamp status, so (guess) the four sets are day/night OSD display settings per mode, switched when the lights come on. |

### 1.3 0x0338B0 `apply_cmd15_params`

| Item | Value |
|---|---|
| Role | Fact: turns the data bytes of a CMD 0x15 frame into display setting bytes, then refreshes OSD items. |
| Arguments | None (reads the current frame). |
| Reads | `rx_peek(4)`: low nibble to 0x8528 (clamped: above 8 becomes 2), high nibble to 0x8611. `rx_peek(5)`, `(6)`, `(7)` to 0x8607, 0x8606, 0x8605. The previous 0x8607 and 0x8606 are kept in 0x8610 and 0x860F and XORed with the new ones: a change plus `0xBD47.4` set writes 0x10 to 0x8609. |
| Writes | 0x851C = byte at flash 0x17C16 + 2*0x8528 (page 5; values `00 08 01 09 01 09 03 08 04 08 01 09 02 0A 01 09 01 09 03 00 03 00 01 00`). If 0x851C changed: 0x852D = 0 and 0xFD0A.8, 0xFD0A.9 set. 0x851D = bit 0 of 0x8607. Cell tables: see below. |
| Cell tables | Via 0x033424, record `mask, value, offset, byte` (4 bytes, ends with mask 0), applied to a frame byte: if `(byte & mask) == value` then RAM[0xCC81 + offset] = byte. Table 0x179D6 (used with 0x8606): mask 0x03 to 0xCC87 (values 5,6,6,7 for 0..3), mask 0x0C to 0xCC86 (5,6,6,7 for 0,4,8,0xC), mask 0x10 to 0xCC83 (3 or 4). Table 0x17A02 (used with 0x8607): mask 0x02 to 0xCC84 (8 or 9), 0x20 to 0xCC81 (1 or 2), 0x10 to 0xCC85 (1 or 2), 0x40 to 0xCC82 (3 or 4). |
| Then | 0x033456 (refreshes OSD items 0x12 and 0x13 from 0x851D), 0x03349A (two more table-driven updates, flag 0xFD08.13), and `0x02C4B8` (weekday and clock redraw). |
| State touched | 0x8528, 0x8611, 0x860F, 0x8610, 0x8605-0x8607, 0x8609, 0x851C, 0x851D, 0x852D, 0xFD0A.8, 0xFD0A.9, 0xFD08.13, RAM 0xCC81-0xCC87, OSD (bus B). |
| Caller | Only CMD 0x15 at 0x021C28. CMD 0x15 calls it only when `0xBD47.1` is set and `0xBD47.0` is clear (the bus C navigation mode), as ibus_commands.md says. |
| Meaning | (guess) a display format or screen layout message from the nav computer. The frame meaning is not known. |

### 1.4 0x02ABAE `save_settings`

| Item | Value |
|---|---|
| Role | Fact: packs the live flag bits into the shadow bytes, then writes every settings record to the EEPROM and recomputes the checksums. |
| Arguments | None. |
| Step 1 | Packs flags into 0x843D (bits 0-1 from 0x84A3, bits 2-3 from 0x8490, bit 7 from 0xFD08.4), 0x8475 (bits 2, 3 from 0xFD00.2, 0xFD00.1), 0x8476 (bits 0-7 from 0xFD06.0, 0xFD06.1, 0xFD00.9, 0xFD00.7, 0xFD04.5, 0xFD02.0, 0xFD00.4, 0xFD02.4) and 0x8474 (bits 0-7 from 0xFD06.4, 0xFD04.8, 0xFD02.1, 0xFD02.14, 0xFD02.12, 0xFD02.9, 0xFD00.12, 0xFD0C.14). This is the inverse of the decode in `cfg_write`. |
| Step 2 | Walks the settings table at flash 0x1312E (12-byte records, same layout as in 1.2, 59 records, terminator 0x11B at 0x133F2). For records with flag bit 0 of `+6` set (57 of 59) it reads the RAM byte through the pointer at `+8`. If the value is below min or above max it writes the record default to the EEPROM (RAM is not corrected). Otherwise it writes the RAM value. Writes go through `cfg_write` (0x02A44C), which skips unchanged bytes. |
| Saved ids | 0 1 3 4 6 2 0x27-0x2C 0x52 0x16 0x17 0x26 0x25 0x2D-0x3D 0x4B-0x51 0x53 8 9 0xA 0xC 0xD 0xE 7 0x66-0x69 0x111 0x113-0x115. The first record (id 0) is stored from 0xC476 (0x8476); id 3 from 0xFD47 (0xBD47). |
| Step 3 | Calls 0x02A764: recomputes the checksums (ids 0x118, 0x119) and the backup copy at +0x200. |
| State touched | 0x843D, 0x8474, 0x8475, 0x8476 (written). EEPROM (bus A). Reads many setting bytes. |
| Callers (12 call sites) | 0x021C7E, 0x021C9C, 0x021CBA (CMD 0x15; each followed by `SRST`), 0x024382 (CMD 0x11, followed by `SRST`), 0x0243B8 and 0x0246A6 (CMD 0x11, no reset), 0x02475E, 0x024782, 0x0247A8 (CMD 0x02, BMBT type change; each followed by `SRST`), 0x024952 (piece 0x02492C: sets `0xBD47` bits 0-1, 0x8462 = 0x843E = 1, saves, `SRST`), 0x025A42 (diag job 0x1C sub 0x26), 0x035D78 (piece 0x035D34, no reset). |
| Note | A save before `SRST` is how the mode bits in 0xBD47 survive a reboot (RAM is not preserved by the reset path, the EEPROM copy is read at start-up). (guess) |

### 1.5 0x0249F0 `diag_reply_header(len, status)`

| Item | Value |
|---|---|
| Role | Fact: writes the first four bytes of a diagnostic reply into the I-Bus transmit buffer: RAM 0xC762 = 0xED, 0xC763 = R8, 0xC764 = 0x3F, 0xC765 = R9. |
| Arguments | R8 = LEN byte, R9 = first data byte (status). Seen: R9 = 0xA0 (OK, as in the loader's `A0 00`), 0xFF (unknown job), 0xB0 (parameter error, per diag_jobs.md). |
| State touched | 0xC762-0xC765 only. It does not send and does not write the XOR; the caller appends data and sends with `ibus_send_frame` (0x01DB58) or 0x01FD3E. |
| Callers | 92 call sites (53 in job 0x1C, plus the dispatcher at 0x024B8E and the other jobs). Also in job 0x1B (0x026190, 0x0261CC...). |

### 1.6 0x02CD78 `send_4f_cached(src, dst, d0, d1)`

| Item | Value |
|---|---|
| Role | Fact: sends a short video-control frame to the BMBT (DST 0xF0) or to the TV address (DST 0xBB), and drops repeats. |
| Arguments | R8 = SRC, R9 = DST, R10 = data0, R11 = data1. |
| Frame | A 7-byte template is copied from RAM 0xC501 onto the stack. Byte 0 = R8, byte 1 = 5 (4 if SRC is not 0xED), byte 2 = R9, byte 3 comes from the template (RAM 0xC501-0xC507 is initialised by the C start-up record at flash 0x3731C, `07 40 01 85 | 00 00 00 4F 00 00 00`, so byte 3 = 0x4F, confirmed), byte 4 = R10, byte 5 = data1 (length 5 only). |
| Gates | Returns without sending when `0xBD47.1` is set, or `0xFD06.5` is set, or DST is neither 0xF0 nor 0xBB. |
| DST 0xF0 | Length 4 (SRC not 0xED): sends only when data0 differs from the cache 0x8472. Length 5: sends only when data0 or data1 differs from 0x8472 / 0x846F. Sending needs `0xFD04.3` clear and power state 0x8447 non-zero. When 0x8447 is 0 on the length-4 path the cache 0x8472 is set to 0xFF. When `0xBD49 & 0xF` = 9 the SRC becomes 0xED, data1 comes from 0x844B, and (unless 0x8472 is 0xFF) only the cache is updated. |
| DST 0xBB | Sends a length-4 frame when data0 differs from 0x8527; blocked by `0xFD0A.3` or power state 0. |
| Send | Far pointer through the trampoline helper 0x30E6, then `ibus_send_frame` (0x01DB58). |
| State touched | 0x8472, 0x846F, 0x8527 (caches), reads 0x8447, 0x844B, 0xBD49, flags. I-Bus transmit. |
| Callers | 32 direct (0x02402A, 0x0268FC, 0x02BB5A, 0x02BB8A, CMD 0x47 at 0x035654 and 0x035666, and others, mostly via 0x02BB1A and 0x02BBD4 paths). |

### 1.7 0x02BB1A `screen_switch(code)`

| Item | Value |
|---|---|
| Role | Fact: switch on a screen code. Cases 0x1D, 0x28, 0x29 are special. Other codes go to the default. |
| Arguments | R8 = code. Seen: 0x0D (13 sites), 0x28 (8), 0x29 (8), 0x26 (1, at 0x037F70), and variables from 0x8514, 0x863D, 0x8639, 0x8691, 0x869B. |
| Code 0x28 | Cancels the callback 0x037F7E (via 0x01F1C6, pointer 0x7F7E page 3), clears 0xFD0C.7, `0x028AD0(7)`, `0x023C5E(1,0)`, sends `0x02CD78(0x3B, 0xBB, 0x11, 0)`, sets 0x851F = 0x27 and 0x844C = 1. |
| Code 0x29 | Same cancel, `0x02CD78(0x3B, 0xBB, 0x14, 0)`, `0x02BEBA(4)`, sets 0xFD04.12, `0x023C5E(4,0)`, clears 0xFD08.8, sets 0x851F = 0x29. |
| Code 0x1D | `0x02CCEC(0x139E8)` (sends the 6 bytes `3B 05 FF 20 02 0C` plus XOR) and `0x03A97E` (resets a menu state block at 0x869E-0x86A5). Note: no caller I found passes 0x1D as a constant. |
| Default | `0x023C5E(2,0)` then `0x02BBD4(code)`. |
| End | Always `0x01EB6E` (source refresh). |
| State touched | 0x851F (current screen id), 0x844C, 0xFD04.12, 0xFD08.8, 0xFD0C.7, the video mode through 0x023C5E, OSD. |
| Callers | CMD 0x4F (0x023BC6, 0x023BD0, 0x023BD8), diag job 0x1C (0x0258C4), the menu code 0x02D8A2-0x02E11C, 0x034B9E, 0x037D6E, 0x037F7E-0x03802E, 0x03A118, 0x03CE64, 0x03D952, 0x03EF12. |
| CMD 0x4F use | When `0xBD47.1` is clear, the low nibble of data0 selects: 1 gives code 0x28, 4 gives 0x29, 2, 8 and 9 give 0x0D, others nothing. |
| Meaning | (guess) "close the current menu or overlay and show screen X". 0x28/0x29 are the two TV screens and 0x0D the exit. |

### 1.8 0x01EE04 `start_source_settle_timer`

| Item | Value |
|---|---|
| Role | Fact: sets 0x8417 = 1 and schedules the callback 0x01EDEE with the scheduler 0x01F106: delay R10 = `(0x8416 & 0x7F) * 2` ticks, R11 = 0x0A, R12 = 0x1E. |
| The callback | 0x01EDEE clears 0x8417, cancels itself (0x01F1C6) and calls 0x01EB6E. 0x01EB6E returns at once while 0x8417 = 1. So the source or audio routing update is held back until the timer expires. |
| Setting | 0x8416 is the RAM shadow of EEPROM id 7 (default 1, saved by `save_settings`). Bit 7 is tested in CMD 0x4E, bits 0-6 are the delay. |
| State touched | 0x8417, scheduler table 0xC6CC etc. |
| Callers | 0x023C42 (CMD 0x4E, data0 low 3 bits = 1, when the state is not already 1 and 0xFD00.3 or 0x8416.7 is set), 0x02DA50 (menu code, together with 0x01ED04). |
| Meaning | (guess) a mute or settle delay when switching to input state 1. |

### 1.9 0x02D7A2 `parse_date_weekday`

| Item | Value |
|---|---|
| Role | Fact: parses the date text received in a CMD 0x24 frame, computes the weekday, stores it in 0x8510, and redraws with 0x02C4B8. |
| Input | RAM text at 0xCAD6-0xCAE0, filled by the caller from frame bytes 6..15 (the loop at 0x021BBC copies `rx_peek(6+i)` to 0xCAD7+i, i = 0..9, then sets 0xCAD6 = 0x20). It splits three 2-character fields (at 0xAD7, 0xADA, 0xADD) with the copy helper 0x01FF52 and converts them with `atoi` 0x02FEB2. Which field is day, month and year is not named in the code. |
| Weekday | 0x02C6DA computes a day count from the three numbers (year below 0x5D is 2000+, otherwise 1900+; days per month from the table at flash 0x139C0; leap-year terms), then returns `(count mod 7) + 1`. So the result is 1..7. |
| Redraw | 0x02C4B8 (skips when 0x851F = 0x27 or 0xBD49 = 1) draws two strings by OSD address and then the weekday name from a pointer table at flash 0x13866, indexed by `0x851C*32 + 0x8510*4` (0x851C is a language or format index). |
| State touched | 0xCAD6-0xCAE0 (text and scratch), 0xCBAA, 0x8510, OSD. |
| Caller | CMD 0x23/0x24/default handler 0x021AB8 at 0x021BF0, only for CMD 0x24 (the test is `CMD + 0xDC = 0`), when `0xBD47.1` is set and `0xBD47.0` is clear. |
| Meaning | Fact: a date field is converted to a weekday for the on-screen clock. The text format (DD.MM.YY or other) is not proven. |

## 2. Other helpers seen on the way

| Address | Name | Role (facts) |
|---|---|---|
| 0x02CCEC (108 callers) | `send_3B_frame(ptr)` | Starts a frame (0x01FD28), pushes 0x3B, then pushes `ptr[0]` bytes starting at `ptr[0]` itself (so LEN, DST, CMD, data), then `ibus_tx_send` (0x01FD3E). The module sends these as SRC 0x3B. |
| 0x01F1C6 (28 callers) | `sched_cancel(fptr)` | Removes the callback with that far code pointer from the scheduler table at 0xC6CC. |
| 0x02FEB2 | `atoi` | Skips non-digits, handles + and -, parses decimal. |
| 0x01FF52, 0x01FF30 | `copy_n`, `strcpy_far` | Copy R12 bytes (stop at 0 in the source), or copy a string, between far pointers. |

## 3. The second table at flash 0x12F2D

Walker: 0x029554 (at 0x0295B0), called with a state index R13 (0..10). The first loop of 0x029554 handles the 12-byte records at 0x12D1C (register writes per state, peripherals.md section 4.4). The second loop handles this table and calls 0x027018 once per entry.

**Format (fact).** Entries of 69 bytes, end byte 0xFF in the first byte of an entry (at 0x13041). Entry = `field, y, x` (3 bytes) + 11 records of 6 bytes (one record per state 0..10). The code steps the pointer by 0x45 per entry and uses `entry + 3 + 6*state` as the data pointer. A record is the byte for OSD planes 0..5 of one cell.

0x027018(R8 = field, R9 = y, R10 = x, R11:R12 = pointer to 6 bytes):

- It builds the OSD bus B frame `[6, 0x44, 0x30, A1, A2, A3, data]` in RAM 0xC88A, six times, for planes 0..5. The address is the "form P" layout of osd_format.md: `sel = 1 << plane`, `A1 = sel >> 2`, `A2 = ((sel & 3) << 6) | ((field & 7) << 3) | ((y & 0x1C) >> 2)`, `A3 = ((y & 3) << 6) | (x & 0x3F)`. The data byte is `ptr[plane]`. Each frame is sent with 0x01E42A.
- Callers (7): 0x027E8C (walker 0x027E62 over 9-byte records at flash 0x13086, `field, y, x` + 6 bytes), 0x027F04 (walker 0x027EA4 over 8-byte records at 0x12E82 with a data pointer, 16 callers), 0x027FA6, 0x02925E, 0x029344, 0x0295E4 (this table), 0x029EA2.

**Entries (fact, from the dump).** All four are field 0, y 3.

| Entry at | x | Meaning of planes (guess) | Values per state 0..10 (planes 0-5) |
|---|---|---|---|
| 0x12F2D | 0 | plane 1 is the only plane that changes between 0x2E, 0x76, 0x78, 0x7A; plane 3 is 0 or 1 | `00 78 00 01 00 00`, `00 78 00 01 00 00`, `00 2E 00 00 00 00`, `00 78 00 01 00 00`, `00 2E 00 00 00 00`, `00 2E 00 00 00 00`, `00 76 00 01 00 00`, `00 7A 00 01 00 00`, `00 78 00 01 00 00`, `00 2E 00 00 00 00`, `00 78 00 01 00 00` |
| 0x12F72 | 1 | plane 1 = 0x12, 0x14, 0x08 or 0, plane 2 = 0 or 0xE8, plane 3 = 0x18 or 0x19 | `00 12 00 19 00 00`, `00 14 00 19 00 00`, `00 08 E8 18 00 00`, `00 14 00 19 00 00`, `00 00 00 18 00 00`, `00 00 E8 18 00 00`, `00 12 00 19 00 00`, `00 12 00 19 00 00`, `00 14 00 19 00 00`, `00 08 E8 18 00 00`, `00 14 00 19 00 00` |
| 0x12FB7 | 2 | plane 1 = 0, 0x80 or 0xC4, plane 2 = 0x09, 0xBB, 0xC1, 0xC2, 0, 0x0A, plane 4 = 4 only in state 4 | `00 00 09 00 00 00`, `00 80 BB 00 00 00`, `00 C4 C1 00 00 00`, `00 80 C2 00 00 00`, `00 00 BB 00 04 00`, `00 00 C2 00 00 00`, `00 80 00 00 00 00`, `00 80 0A 00 00 00`, `00 80 BB 00 00 00`, `00 C4 C1 00 00 00`, `00 80 C2 00 00 00` |
| 0x12FFC | 7 | plane 0 = 0x20 for all states, plane 1 = 0 or 0xC0, plane 2 = 0x7E or 0x70, plane 3 = 0xA0 or 0x80 | `20 00 7E A0 00 00`, then `20 C0 7E A0 00 00` x3, `20 C0 70 80 00 00` x2, `20 00 7E A0 00 00` x2, `20 C0 7E A0 00 00` x3 |

Meaning: these four cells in row 3 of the display memory (field 0) are rewritten for each video state (state 0..10 is the index used by 0x029396 and the 0x12D1C table). The cells are not text: plane 0 is the character plane in the text writers, but here plane 0 is 0 except for x = 7 (a space, 0x20). The values look like per-state control or attribute bytes for the OSD chip. (guess) The chip's real meaning of these cells is not known; osd_format.md section 4.5 already notes that the chip memory holds control cells. After the loop, 0x029554 calls 0x0292CA when `0xFD08.4` is set, then writes OSD register 0x52 = 0x10 and 0x52 = 4.

## 4. Bus C: what is read from the code

### 4.1 Pins and line routines (facts)

| Signal | Pin | Direction (DP2 set to 0x15xx at 0x01BE8E: bits 8, 10, 12 are outputs) |
|---|---|---|
| SDA out | P2.10 | output |
| SDA in | P2.9 | input |
| SCL out | P2.12 | output |
| SCL in | P2.11 | input |
| (poll gate) | P2.13 | input |

(P2.8 is bus A's SCL out and is an output as well.) A "1" on SDA out or SCL out releases the line (it is open-drain style: the code sets the output bit to release and clears it to pull low; whether the pins are configured open-drain is not read here).

| Routine | Role |
|---|---|
| 0x02B034 | START. Services the watchdog, pulls SDA low, waits about 30 NOPs, pulls SCL low, waits. It does not first release both lines, so it expects an idle bus. |
| 0x02B0BE | STOP. SDA low, SCL high (waits for P2.11 high, up to 0xFFFF polls through 0x02B3A6), SDA high. If SDA in is still low it runs the recovery 0x02B142 (clocks P2.12 up to 0xFF times). |
| 0x02B3E2(R8) | Write one byte MSB first, wait for SCL in high after each clock edge (clock stretching is honoured, timeout returns 2), then release SDA and sample P2.9 up to 6 times for the ACK. Returns 0 = ACK, 2 = clock timeout, 5 = NACK. |
| 0x02B4B2(R8:R9 dest, R10 nack flag) | Read one byte MSB first (with clock-stretch wait, timeout returns 1), store it at the pointer, then drive SDA low (ACK) when R10 = 0 or leave it high (NACK) when R10 is non-zero. Returns 0 or 1. |
| 0x02AED6(R8:R9 buffer, R10 = last index, R11 = slave byte) | Transfer, see 4.2. |
| 0x02AFC0(R8:R9 data pointer, R10 = last index, R11 = slave byte) | Write transfer from a RAM or flash pointer, see 4.2. |

### 4.2 The two transfer routines (facts)

0x02AFC0 (write): START, send R11, if NACK then STOP and return 6. If bit 0 of R11 is set it goes straight to STOP (it never reads). Otherwise it sends bytes `data[0..R10]` (R10 + 1 bytes), stops at the first NACK/timeout (returns that code after STOP), then STOP and returns 0. Callers: three in 0x0355C8 (CMD 0x47), always with R11 = 0x92 and R10 = 4: five bytes each.

0x02AED6: START, send R11, NACK gives STOP and 6.
- **Write form (R11 bit 0 clear):** sends the bytes `rx_peek(0 .. R10)` of the current I-Bus request frame (not from R8:R9). With R10 = LEN that is SRC, LEN, DST, CMD, data, and not the final XOR byte. STOP, returns 0, or the first error code.
- **Read form (R11 bit 0 set):** reads into `[R9:R8]`, advancing the pointer. It starts with a counter of 0x28. After the second byte it replaces the counter with that byte (LEN); if LEN is 0 or above 0x27 it uses 2. It sends NACK on the last byte and ACK on all others. Total bytes read = LEN + 1. R10 is not used.

Facts about the frame format on the wire (the slave side is not visible): `SRC, LEN, DST, CMD, data...` with LEN = number of bytes after LEN including the XOR that is **not** sent on bus C. Evidence: the module's own bus C writes are `ED 04 3B 47 02` (5 bytes, LEN = 4), and 0x01FBFA stores `buf[1] + 1` into the I-Bus length 0x8480 and has `ibus_tx_send` append the XOR.

### 4.3 When the slave is polled and written (facts)

| Direction | Where | Conditions |
|---|---|---|
| Read (slave 0x93) | Main loop 0x023B1E calls 0x01FBFA | `0xBD47.1` set, `0xBD47.0` clear, and P2.13 low (`JB P2.13` skips the call when high). |
| Write (slave 0x92), copy of I-Bus traffic | 0x01D9CC `ibus_dispatch` calls 0x01FBA2 at 0x01DA04 (after every diagnostic frame, SRC 0x3F) and 0x01DA88 (frames whose DST is 0x68, 0x7F, 0xBF, 0xC8, 0xE7, 0xFF, or 0x3B except CMD 0x48 and 0x49 when `0xFD44` = 2) | `0xBD47.1` set, `0xBD47.0` clear, and `0xFD04.2` set. |
| Write (slave 0x92), module events | CMD 0x47 (0x0355C8) via 0x02AFC0 | `0xBD47.1` set, `0xBD47.0` clear. |

`0xFD04.2` is set at the end of every successful 0x01FBFA read cycle (0x01FCFC) and is cleared only by the init routine 0x013F18 (power-up state reset). So (fact) the module does not write copies to the slave until it has completed one read cycle since the last reset. I did not find any other clear.

Retries (facts): 0x01FBA2 writes the frame up to 5 times; codes 2, 5 and 6 count as one retry, 6 also increments EEPROM counter id 0x11; any other non-zero code aborts. 0x01FBFA reads up to 5 times; code 1 (read timeout) retries and increments counter id 0x12, code 6 (address NACK) also increments counter 0x12 and ends the loop.

Pin sampling (fact): diag job 0x1B sub 0x05 returns one byte with bit 0 = P2.13, bit 1 = P2.9, bit 2 = P2.11 (after setting P2.10, P2.12, P2.13 high).

### 4.4 What the module does with a frame read from the slave (facts)

The frame lands in the I-Bus transmit buffer 0xC762 and is sent on the I-Bus at once with 0x01FD3E. So the slave can make the module transmit any I-Bus frame (with the XOR added by the module). Then, if DST (byte 2) is 0xBB or 0x68:
- CMD 0x4E: `data0 & 7` = 1 gives 0x844C = 1 and clears 0xFD00.3; 4 gives 0x844C = 2 and sets 0xFD00.3; 0 gives 0x844C = 0 and clears 0xFD00.3 (same as the I-Bus handler 0x023C10); then 0x01EB6E.
- CMD 0x4F: cancels the callback 0x02:0x495C, sets or clears `0xFD00.8` from the power state 0x8447. With `0xFD06.5` set (overlay on): clears 0xFD00.8, `0x028DC2`, 0xBD49 = 0xFF, `0x023C5E(2,0)`, `0x0356D6`. Otherwise, if power state non-zero and data0 non-zero: `0x028AD0(7)`, `0x024184(0)`, 0xBD49 = 0xFF, `0x023C5E(data0, data0)`.
- Any other CMD: nothing more. In all cases `0xFD04.2` is set.

### 4.5 What the module writes to the slave (facts)

| Frame (bytes, no XOR) | When |
|---|---|
| `ED 04 3B 47 02` (flash 0x1B806) | CMD 0x47 data0 bit 1 set (overlay on), bus C mode. |
| `ED 04 3B 47 00` (flash 0x1B72C) then `80 04 FF 11 00` (flash 0x1B862) | CMD 0x47 data0 bit 1 clear (overlay off), bus C mode. The module then sends `ED 03 80 10` (ignition status request) on the I-Bus. |
| The received I-Bus frame, bytes 0..LEN | Copies listed in 4.3. |

The three blocks have SRC 0xED (this module's address in the loader and diagnostics), SRC 0x80 (the IKE address in the usual table). The third one looks like a broadcast ignition status `11 00`.

### 4.6 The slave: what it is (judgement)

Facts:
- 8-bit slave bytes 0x92 (write) and 0x93 (read), so the 7-bit I2C address is 0x49.
- The read stream is a length-prefixed I-Bus frame without checksum, and a read always returns a whole frame (there is no register address or command byte before the read).
- The module polls only in the navigation-like mode `0xBD47.1` set and `0xBD47.0` clear, and only while P2.13 is low.
- In that mode the module forwards diagnostic requests and frames addressed to the radio (0x68), 0x7F, 0xBF, the telephone (0xC8), 0xE7, broadcast (0xFF) and 0x3B to the slave.
- In the other mode (`0xBD47.1` clear) the module itself sends the equivalent frames as SRC 0x3B (CMD 0x47 handler, 0x02BB1A cases 0x28 and 0x29, 0x02CCEC). In the bus C mode it never sends those itself (0x02CD78 returns when `0xBD47.1` is set) and instead sends `ED 04 3B 47 xx` to the slave.
- Frames read from the slave are re-transmitted on the I-Bus, and 4E/4F frames to 0xBB/0x68 also act on the module.

Judgement:
- (guess) The slave stands in for the navigation computer (address 0x3B) and is attached to this module over a private I2C link instead of the I-Bus. It sees the I-Bus traffic the nav computer would see, answers as a nav computer, and its replies are put on the I-Bus by the TV module. This is the best fit for all the facts above.
- (guess) It is most likely a microcontroller that implements an I2C slave and a frame buffer (a companion or bridge MCU). The reasons are the frame-shaped reads with no register address and the P2.13 line that looks like a "frame ready" output. A plain I2C peripheral chip does not return I-Bus frames.
- (guess) P2.13 is the slave's "data ready" or interrupt line, active low. It is only ever read (never driven; the one `BSET P2.13` in job 0x1B is on an input pin).
- Not supported by the code: an ADC (address 0x49 is in the PCF8591 range 0x48-0x4F, but an ADC does not return length-prefixed frames), a second I-Bus transceiver chip (nothing about the bus electrical layer is visible), or an I2C EEPROM.
- Cannot tell: who builds the slave, whether it is on this board or in another unit, what firmware it runs, and whether the 0x93 read ever returns "no frame" (the code reads whatever the slave returns, LEN is bounded to 1..0x27 only, otherwise 2).
- To settle it: a logic analyser on P2.9-P2.13 while the unit runs in the `0xBD47.1` = 1, `0xBD47.0` = 0 mode, or the board netlist.

## 5. What I could not determine

- RESOLVED: RAM 0xC501-0xC507 (the 7-byte template in 0x02CD78) is initialised from flash 0x3731C to `00 00 00 4F 00 00 00`, so the frame is `R8 05 R9 4F R10 data1`.
- RESOLVED (see 1.2): the four profile sets of 0x02ADDA are MEGATEXT display-register word sets (block 0 row 3 columns 20-31), switched by the LCM lamp status (guess for the purpose). Still open: why the ids 0x92 is skipped and 0x95 appears twice in its table (likely a table bug: 0xCA78 and 0xCA7C both get id 0x95).
- The frame format of CMD 0x15 and CMD 0x24 beyond the bytes used.
- The meaning of the 0x12F2D cell values in OSD chip terms.
- The nine callers of 0x02BB1A with variable arguments (0x8514, 0x863D, 0x8639, 0x8691, 0x869B, RL5) were not followed.
