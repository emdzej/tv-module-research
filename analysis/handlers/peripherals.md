> **Update:** sections 2.2 and 2.3 are superseded where `datasheet_decode.md` (decoded with the TDA8376 and TEA6420 datasheets) differs: the TEA6420 first byte selects output 2, not output 1, and the TDA8376 registers and the six standard classes are decoded.

# Peripherals on the software buses, tuning flow and table selectors

Scope: every chip the firmware talks to over software bus A (I2C) and software bus C (I2C), what is written to it, how a channel or video standard change flows, and the table selectors that earlier notes left open. Bus B (OSD chip 0x44) is covered in `hardware_layer.md` section 2 and only touched here where the video-mode code writes to it.

Everything not marked (guess) was read from `full.asm` or from `dump-1.bin`. Addresses are logical flash addresses. RAM `0xC4xx` is written as the operand address `0x84xx` (DPP2 = 3). Data far pointers are `off16, page16` (address = page * 0x4000 + (off & 0x3FFF)). Exception found here: the display-list pointer in screen records (section 6.2) is `off16, segment16` and is used with `EXTS`.

I do not have a TDA837x or TEA6420 datasheet in this session. Chip register meanings below are either tied to menu items through the code (fact) or marked (guess).

## 0. Corrections to earlier notes

| Earlier note | What the code shows |
|---|---|
| "The application has no JMPI/CALLI" (DISASSEMBLY.md section 7) | `full.asm` contains 15 `JMPI` (at 0x00C93E, 0x01F8B2, 0x01F986, 0x021E8A, 0x0265B6, 0x028EE4, 0x02941A, 0x030B56, 0x0385E4, 0x0391B6, 0x039278, 0x03945C, 0x03A3F6, 0x03C43A, 0x03D43E). The jump tables behind them (JMPR or JMPA entries) and the case bodies are not in the listing. Example: the case bodies at 0x01F8D2-0x01F8FB and 0x01F9A6-0x01F9BF (tuner standard switch) and 0x029440-0x02953D (video-mode switch) are undecoded. I decoded those two by hand (sections 4.3 and 5.3). The other 13 sites are not checked. |
| 0x022AA2, 0x03ABEC are the only readers of the 22-byte label records | The same 22-byte item (5 language pointers, then column, row) is also walked by 0x02139C and 0x021596 (section 6.1). |
| 0x1C076 and 0x1C0A0 consumers not found | Found (section 6.4 and 6.5). |
| 0x011520 holds "country lists" | The country names end at 0x1152C. What follows from 0x1152E is eight pointer lists of menu screens (section 6.6). The country table is at 0x10228 (section 4.2). |
| 0x126E0 record has "ids/flags" in a 6-byte header | The record starts at 0x126E4. It is a 44-byte menu page descriptor (section 6.3). |

## 1. Chip census

| Bus | Slave byte (write / read) | Chip | Confidence | Talker routines |
|---|---|---|---|---|
| A | 0x8A / 0x8B | TDA8376 (TDA837x family TV processor) | address plus 23 sub-address registers fit; the board has a TDA8376H (notes.md) | 0x01E592 (write all), 0x01E9FA, 0x01E8E8 (status) |
| A | 0x98 | TEA6420 audio/video matrix | address plus 2-byte traffic fit; chip is on the board | 0x01EC6C |
| A | 0xC6 or 0xC4 (probed) | tuner PLL, first synthesizer | guess from the address range; write format is 2 data bytes | 0x01FADA probe, 0x01F6C6 write, 0x01F688 read |
| A | 0xC0 | second tuner PLL, optional | guess; present only if it acknowledges | 0x01F73C write |
| A | 0x70 / 0x71 | PCF8574A expander | notes.md: PCF8574AT on board | write 0x020000, read 0x0200E4 |
| A | 0x72 / 0x73 | PCF8574A expander | same | write 0x02002A, read 0x020126 |
| A | 0x74 / 0x75 | PCF8574A expander (diag only) | same | write 0x02006A, read 0x020168 |
| A | 0x76 / 0x77 | PCF8574A expander (diag only) | same | write 0x02008E, read 0x0201AA |
| A | 0xA0, 0xA2, 0xA4, 0xA6 (+1 read) | one I2C EEPROM, 1 KB (24C08 class) (guess) | the four bytes are four 256-byte blocks of one part (guess); id is 10 bits | 0x02A2A6 read, 0x02A3A8 write |
| A | any | raw access from diagnostics | fact | job 0x1C sub 0x00 (0x01E13C), job 0x1B sub 0x00 |
| C | 0x92 / 0x93 | companion controller exchanging I-Bus frames | unidentified, guess | 0x02AED6, 0x02AFC0 |
| B (not I2C) | 0x44 / 0xC4 | OSD chip (SDA5273 guess) | see hardware_layer.md | 0x0278D6 etc. |

No PCF8574 (non-A) addresses 0x40-0x4E are used. No other slave byte is passed to the bus A write primitives (census in section 2.1).

## 2. Bus A

### 2.1 Call-site census (facts)

Callers of the byte writer 0x01DE10 (30 call sites) and of its wrappers 0x01E542 (9), 0x01F7B2 (9), 0x0200B2 (4), 0x0201EC (4), 0x01E13C (1). The slave byte is the first byte written after START.

| Caller | Slave byte(s) | Note |
|---|---|---|
| 0x01E592 -> 0x01E542 | 0x8A | immediate, then sub-address 0x00 and data |
| 0x01E9FA, 0x01E8E8 -> 0x01E542 | 0x8B | immediate |
| 0x01E4D0 -> 0x01E542 | 0x8A | 0 callers, writes two bytes (R8, R9) |
| 0x01EC6C -> 0x01DE10 (2 transactions) | 0x98 | immediate |
| 0x01FADA -> 0x01F7B2 | 0xC6, 0xC4, 0xC0 | probe |
| 0x01F6C6 -> 0x01F7B2 | byte in RAM 0x8418 (0xC4 or 0xC6) | divider or control word |
| 0x01F73C -> 0x01F7B2 | 0xC0 | second PLL word |
| 0x01F688 -> 0x01DE10 | `0x8418 | 1` | PLL status read |
| 0x020000 / 0x02002A / 0x02006A / 0x02008E -> 0x0200B2 | 0x70 / 0x72 / 0x74 / 0x76 | expander writes |
| 0x0200E4 / 0x020126 / 0x020168 / 0x0201AA -> 0x0201EC | 0x70 / 0x72 / 0x74 / 0x76 (+1 inside) | expander reads |
| 0x02A2A6, 0x02A3A8 -> 0x01DE10 | 0xA0 / 0xA2 / 0xA4 / 0xA6 built from id bits 8-9 | EEPROM |
| 0x025EA4 (job 0x1B) -> 0x01DE10 | any, from the request | raw read |
| 0x0255D2 (job 0x1C) -> 0x01E13C | any, from the request | raw write |
| 0x01E1AA -> 0x01DE10 / 0x01DF74 | from arguments | 0 callers |

So the full list of fixed slave bytes is 0x8A, 0x8B, 0x98, 0xC0, 0xC4, 0xC6, 0x70-0x77, 0xA0-0xA7.

### 2.2 TDA8376 at 0x8A / 0x8B

**Register-file write 0x01E592(R8 = mode)** (19 callers). Facts:

1. Up to 5 tries. A try is skipped when the status byte (0x01E9FA, read from 0x8B) has bit 7 set (guess: power-on-reset flag).
2. START, 0x8A, sub-address 0x00, then one byte per table record without STOP (auto-increment), until the record index byte is 0x17. STOP. After the last try it calls 0x01EAE2.
3. Table at flash 0x1011E, 8-byte records `idx, default, type, 0, ram_off16, ram_page16`. Type 0: send the constant. Type 3: send the RAM byte. Type 1: send the RAM byte, but when R8 = 0 first store `default` into the RAM byte. On success with R8 = 1 it copies 0x847C to 0x846E and 0x8445 to 0x8452 (saved copies).
4. R8 = 0 is used at start-up (0x0238EA and 0x0239C2). R8 = 1 is used by every setter.

| Reg | Default | Type | RAM | What sets the RAM byte (fact) | Meaning |
|---|---|---|---|---|---|
| 0x00 | 0x03 | 1 | 0xC445 | 0x01E78A (mode), 0x01E826 path (OR 0x30/0xC0/0xF0) | input / mode select (guess) |
| 0x01 | 0x92 | 1 | 0xC47C | 0x01E726 (standard, from the high nibble of 0x8481), 0x01E826, job 0x1C sub 0x55 (top bits) | colour standard / decoder mode (guess) |
| 0x02 | 0x20 | 3 | 0xC441 | menu item "Farbton" (handler 0x23352, setters 0x23370 and 0x233C6), job 0x1C sub 0x51 req[8], 0x01E70E clamp | hue / tint (guess, label is a fact) |
| 0x03 | 0x27 | 3 | 0xC482 | job 0x1C sub 0x52 | unknown |
| 0x04-0x07 | 0x1F | 0 | constant | none | unknown |
| 0x08 | 0x1F | 1 | 0xC449 | bit 7 set or cleared by 0x01E8A8 (tune: set; after lock: clear), job 0x1C sub 0x53 | bit 7 looks like a video mute or blank during tuning (guess) |
| 0x09 | 0x29 | 0 | constant | none | unknown |
| 0x0A | 0x9F | 1 | 0xC465 | bit 6 set by 0x01E8C8(0), cleared by 0x01E8C8(1) (called at start-up with 0 and from 0x024184) | unknown |
| 0x0B, 0x0C, 0x0E | 0x1F | 0 | constant | none | unknown |
| 0x0D | 0x5F | 0 | constant | none | unknown |
| 0x0F | 0x86 | 3 | 0xC47A | job 0x1C sub 0x54 | unknown |
| 0x10 | 0x1F | 3 | 0xC456 | menu item "Helligkeit" (handler 0x231D6, up 0x231F4, down 0x23224), 0x01E6F6 clamp | brightness (guess, label is a fact) |
| 0x11 | 0x1F | 3 | 0xC46A | menu item "Farbe" (handler 0x23294, up 0x232B2, down 0x23308), 0x01E6C6 clamp; bits 7-6 forced to 11 by 0x01E78A(1) and cleared by other modes | colour saturation (guess, label is a fact) |
| 0x12 | 0x1F | 3 | 0xC450 | menu item "Kontrast" (handler 0x23110, up 0x2312E, down 0x23184), 0x01E6DE clamp | contrast (guess, label is a fact) |
| 0x13-0x16 | 0x00 | 0 | constant | none | unknown |

The menu-item to RAM mapping comes from the screen records (section 6.3): record id 0x09 handler 0x23110 (uses 0x8450, first label "Kontrast"), id 0x0A handler 0x231D6 (0x8456, "Helligkeit"), id 0x0B handler 0x23294 (0x846A, "Farbe"), id 0x0C handler 0x23352 (0x8441, "Farbton"). Each handler step is +/- the amount in 0x849E, limit 0x28 for contrast, 0x30 for brightness and 0x3F for the other two, then it calls the 0x01E6xx clamp and so 0x01E592(1). The clamp helpers (0x01E6C6, 0x01E6DE, 0x01E6F6, 0x01E70E) do not store their result; the RAM byte was already updated by the caller.

The sub-address meanings of the TDA837x family are not known to me in detail. Do not take the "(guess)" column as a datasheet reading.

**Mode setters (facts):**

- 0x01E726(R8 = 0x8481): index = high nibble of R8, clamped to 0..5. Writes RAM 0xC47C from the 6-byte list in the record at 0x1010A: `{0x92, 0x55, 0x95, 0x93, 0x51, 0x91}`. The record list ends at 0x10114 (pointer 0xC4E9 = sentinel). Then calls 0x01E592(1). Called after every country or standard change (0x01F878, 0x01F96E), by the mode code 0x023DB0 and others (9 callers).
- 0x01E78A(R8 = mode 0..5, 5 = no change): restores 0x8445 and 0x847C from the saved copies 0x8452 and 0x846E, stores the mode in 0x8458. For mode 1 it forces bits 7-6 of 0x846A to 1 and loads RAM 0xC445 from the record at 0x100F6: `{0x03, 0x5B, 0xF3, 0x03, 0x03, 0x03}` (index 1, or index 2 when `0xFD04.8` is set). For modes 0, 2, 3, 4 it clears bits 7-6 of 0x846A. If `0xFD04.3` is set it then ORs 0x30 / 0xC0 / 0xF0 into 0x8445 depending on 0x845E (1 / 2 / 3) and may set 0x847C to 0x92 or 0x51 (by `0xFD02.14`). Ends with 0x01E592(1). Callers pass 0, 1 or 3. Meaning of the modes, from the callers in `0x023C5E` (`ibus_commands.md`): 1 = TV (source nibble 1), 0 = GT picture passed through (source 2, 8, 9), 3 = external picture (source 4, and the navigation-mode variant of 2, 8, 9). Modes 2 and 4 have no caller with a constant.
- 0x01E8A8(R8): bit 7 of 0x8449 set (R8 != 0) or cleared, then 0x01E592(1).
- 0x01E8C8(R8): bit 6 of 0x8465 cleared (R8 != 0) or set, then 0x01E592(1).

**Status reads:** 0x01E9FA reads one byte from 0x8B. 0x01E8E8 reads two bytes from 0x8B (first with ACK, second with NACK), repeats 0x8407 times and counts how often bit 4 of the first byte is set. It returns 0x10 when the count reaches 0x8406. When 0x8418 = 0xC4 it takes a different path (single pass per loop). Used by the search routine 0x01F9DA and by 0x01EA4C. Bit 4 meaning (guess): "locked / AFC window" from the TDA837x status byte.

### 2.3 TEA6420 at 0x98

0x01EC6C writes two separate transactions (5 retries each, STOP after each):

1. START, 0x98, byte `(0x8468 | 0x843B | 0x20)`, STOP.
2. START, 0x98, byte `(0x8468 | 0x843F)`, STOP.

RAM state (facts): 0x843B and 0x843F are input codes, 0x8468 is 0x18 or 0. Init at 0x01EB4A: 0x843B = 3, 0x843F = 5, 0x8468 = 0x18, 0x844C = 0, clears `0xFD00.3`.

Byte format (guess, from my memory of the TEA6420 datasheet and not verifiable here): bits 2-0 = input code, bits 4-3 = gain or fade field, bits 6-5 = output number. Under that reading transaction 1 sets output 1 (the 0x20 bit) to input 0x843B and transaction 2 sets output 0 to input 0x843F. Input code 5 is used as the "mute" step: before changing, 0x01EB9E/0x01EC46 first writes 5 to 0x843B and calls 0x01EC6C, then the new values (guess: 5 = mute, because that is how it is used).

Selector 0x01EB9E (called from the wrapper 0x01EB6E, 25 callers; the wrapper skips work when nothing changed). Inputs: 0x844C (source state), flags `0xFD04.8`, `0xFD00.11`, `0xFD02.7`, `0xFD00.3`, mode byte `0xBD47` (bits 0 and 1), PLL id 0x8418 and 0x8481.

| Value | Rule (fact) |
|---|---|
| 0x843F (output 0) | 2 if `0xFD04.8`; else 5 if `0xFD00.11` or `0xFD02.7`; else 0. Independent of 0x844C. |
| 0x843B (output 1), 0x844C = 1 and `0xFD00.3` clear | same rule as 0x843F: 2 / 5 / 0 |
| 0x843B, 0x844C = 0 or 2, or 0x844C = 1 with `0xFD00.3` set | 1 if `0xBD47.1` = 0; otherwise 1 if `0xBD47.0` = 1, else 3 |
| 0x8468 | 0x18, but 0 when 0x844C = 1 with `0xFD00.3` clear, 0x8418 != 0xC4 and the high nibble of 0x8481 is neither 0 nor 3 |

Who sets the state:

| Setter | Effect (fact) |
|---|---|
| CMD 0x4E (0x023C10), data byte 1 (index 4) bits 0-2 = 1 | 0x844C = 1, clear `0xFD00.3` |
| same, value 4 | 0x844C = 2, set `0xFD00.3` |
| same, value 0 | 0x844C = 0, clear `0xFD00.3` |
| job 0x1C sub 0x04 req[5] = 1 / 2 / 3 / 4 | 1: 0x844C = 2, set `0xFD00.3`. 2: 0x844C = 1, clear FD04.8, FD02.7, FD00.11 (outputs 0 / 0). 3: 0x844C = 1, set FD04.8 (outputs 2 / 2). 4: 0x844C = 1, clear FD04.8, set FD02.7 and FD00.11 (outputs 5 / 5). Then 0x01EB6E. |
| tuning 0x01F2EC | sets `0xFD02.7` (mute) and calls 0x01EB6E; the lock callback 0x01F660 clears FD02.7, sets FD00.11 (when 0x8466 != 3) and calls 0x01EB6E again |
| job 0x1C sub 0x60 | writes 0x843B = req[5], 0x843F = req[6] directly and calls 0x01EC6C |
| job 0x30 (output test) | saves 0x843B/0x843F, sets both to 4, restores later |

Which physical input (tuner, AV, telephone, nav) each code means is not visible in the code.

### 2.4 Tuner PLL at 0xC6 / 0xC4 and optional 0xC0

**Probe 0x01FADA** (one caller, start-up 0x023774): up to 5 tries of START + write 0xC6; on ACK 0x8418 = 0xC6. Otherwise STOP, START + 0xC4; on ACK 0x8418 = 0xC4. If neither answers, 0x8418 = 0xC4 (default). Then up to 3 tries on 0xC0; ACK sets `0xFD00.0` (second PLL present). 0x845B and 0x847F are set from the result.

**Writes:** 0x01F6C6(R8 = word) sends 2 data bytes (high, low) to the address in 0x8418. 0x01F73C sends 2 data bytes to 0xC0. 0x01F688 reads one byte from `0x8418 | 1` and returns 1 when bit 6 is set (lock flag, guess).

**Word formats (facts and guess).** Two kinds of word go to the PLL:

- A control word `0x842C`. First byte has bit 7 set (0x88 for chip 0xC6, 0x8E for chip 0xC4). This looks like a TSA55xx-style "control byte + band-switch byte" pair (guess). During tuning bit 14 of the word is set (`OR 0x842C, #0x4000`) so the first byte is 0xC8 or 0xCE; the lock callback clears it again (`AND 0xBFFF`). (guess: bit 6 of the control byte is the charge-pump "fast" bit.)
- A divider word `0x841E`. First byte has bit 7 clear. 

**Tune routine 0x01F2EC** (11 callers; channel number in 0x8454, band plan = `0x8481 & 0x0F`, clamped to 14):

1. `0x01E8A8(1)`: sets TDA reg 8 bit 7 (mute, guess). Sets `0xFD02.7`. Calls 0x01EB6E (TEA6420 mute path).
2. 0x841A = 0x8800 (control word for the second PLL). Table pointer = 0x10874 when 0x8418 = 0xC6, else 0x1090A.
3. `0x842C |= 0x4000`. If a second PLL is present, send 0x841A to 0xC0. Send 0x842C to the main PLL.
4. Walk the band record (below) to compute the divider 0x841E.
5. Compute the new control word R13 (below) and send it through 0x02002A (it also changes bit 2 of expander 0x72, section 2.5). Store it in 0x842C. Remember if the high nibble of the new control word changed in 0x847D.
6. Schedule callback 0x01F592 with a delay of 10 ticks (scheduler 0x01F106, 12 = id).

**Callback chain (facts):**

- 0x01F592: sends the divider 0x841E with 0x01F6C6; sends 0x8436 to 0xC0 (when `0xFD00.0`); sets bit 14 of 0x842C; schedules 0x01F5F4.
- 0x01F5F4: polls the lock bit with 0x01F688. If locked: clears bit 14 of 0x842C and sends it again (plus 0x841A to 0xC0). If 0x8466 is 1 or 2 (search up or down) it schedules the search step 0x01F9DA after 0x19 ticks. It schedules 0x01F660 after 0x14 ticks.
- 0x01F660: `0xFD02.7` cleared and `0xFD00.11` set (unless 0x8466 = 3), `0x01E8A8(0)` (unmute video), 0x01EA4C, 0x01EB6E (unmute audio).

**Band record format (decoded).** 15 records of 10 bytes at 0x10874 (chip 0xC6) and 0x1090A (chip 0xC4), indexed by `0x8481 & 0x0F` (0..14):

| Offset | Size | Field |
|---|---|---|
| +0 | 4 | data pointer (off16, page16) to a segment list |
| +4 | 1 | last channel number (0x46 = 70, 0x54 = 84, 0x3F = 63) |
| +5 | 1 | 0 |
| +6 | 2 | control word (little endian). Hi byte is sent first. Low byte is the band byte before the OR described below |
| +8 | 2 | word sent to the second PLL (0xC0) as 0x8436 (looks like a divider, e.g. 0x0372) |

Segment list: 4-byte entries `first_channel, step, base16`. For channel c the divider is `base + (c - first_channel) * step` for the entry whose range holds c. An entry with `step = 0` (base 0x467B) is a limit marker: it makes the search or direction logic (0x8466: 1 = up, 2 = down) jump to the neighbouring segment. The list ends with `first_channel = 0xFF`. Steps seen: 140, 160 and 120. If the unit is 50 kHz these are 7, 8 and 6 MHz (guess, but it matches the 4/5 scale below). For chip 0xC4 the divider is converted with `(value * 4) / 5` (0x01F44C), so the table unit is 50 kHz and the 0xC4 chip uses 62.5 kHz steps (guess).

Band records (same segment lists in both tables; only the control words differ):

| Idx | Segment list | Last ch | 0xC6 control hi,lo | 0xC4 control hi,lo | +8 word | Segments (first ch : step -> base) |
|---|---|---|---|---|---|---|
| 0, 4, 13, 14 | 0x10770 | 70 | 88 02 / 88 04 / 88 04 / 88 00 | 8E 20 / 8E A0 / 8E A0 / 8E 00 | 0x0372 / 0x0386 / 0x0386 / 0x035E | 1:140 0x0693, 2:140 0x06CF, 5:140 0x10BB, 10:140 0x1377, 12:140 0x148F, 13:0 (limit), 21:160 0x27DB |
| 1, 7 | 0x10790 | 70 | 88 08 / 88 00 | 8E 80 / 8E 00 | 0x0368 / 0x035E | 1:160 0x069D, 4:160 0x10BB, 13:160 0x165B, 14:0 (limit), 21:160 0x27DB |
| 2 | 0x107C0 | 70 | 88 01 | 8E B0 | 0x0000 | 1:160 0x0625, 4:160 0x0765, 5:160 0x10CA, 9:160 0x134A, 11:160 0x11D3, 12:0 (limit), 21:160 0x27DB |
| 3, 12 | 0x109A0 | 84 | 88 04 | 8E A0 | 0x0386 | 1:120 0x06E3, 5:120 0x0913, 7:120 0x10BB, 13:120 0x138B, 14:120 0x27DB |
| 5 | 0x107F8 | 84 | 88 04 | 8E A0 | 0x0386 | 1:120 0x0A2B, 2:120 0x0AA3, 4:120 0x106B, 8:120 0x1223, 11:120 0x138B, 12:120 0x1403, 13:0 (limit), 14:120 0x27DB |
| 6 | 0x1081C | 70 | 88 02 | 8E 20 | 0x0372 | 1:140 0x0783, 3:140 0x09C7, 4:140 0x0A7B, 6:140 0x10BB, 10:140 0x1363, 12:140 0x06A7, 13:140 0x0DD7, 14:0 (limit), 28:140 0x2C3B |
| 8 | 0x107E0 | 70 | 88 02 | 8E 20 | 0x0372 | 1:160 0x0A03, 5:160 0x106B, 10:160 0x138B, 11:0 (limit), 21:160 0x27DB |
| 9 | 0x101EE | 63 | 88 00 | 8E 00 | 0x035E | 1:160 0x06ED, 4:160 0x0913, 6:160 0x102F, 7:160 0x10CF, 13:160 0x27DB, 25:160 0x327B |
| 10 | 0x1020A | 70 | 88 00 | 8E 00 | 0x035E | 1:160 0x06ED, 2:160 0x07AB, 3:160 0x0913, 6:160 0x10BB, 12:160 0x147B, 13:0 (limit), 21:160 0x27DB |
| 11 | 0x10844 | 70 | 88 02 | 8E 20 | 0x0372 | 1:140 0x073D, 2:140 0x07E7, 3:140 0x0977, 4:140 0x10BB, 5:140 0x1165, 6:140 0x120F, 7:140 0x12C3, 8:140 0x1377, 10:140 0x148F, 11:0 (limit) |

The idx 0/4/13/14 row groups four records that share one segment list and differ only in the control and +8 words (listed in the order 0, 4, 13, 14). Index 3 and 12 are identical.

**Band-bit rules (facts):**

- Chip 0xC6: low byte of the control word gets `| 0x30` when the divider is above 0x25FB, `| 0x90` when it is 0x10BB..0x25FB, `| 0xA0` when it is below 0x10BB.
- Chip 0xC4: low byte gets `| 0x03` above 0x1E62, `| 0x06` above 0x0D62, else `| 0x05`.
- Special case band plan 2 with channel < 5: control word = `(R13 & 0xFFF0) | 0x8809` for 0xC6, or `(R13 & 0xFF0F) | 0x8E10` for 0xC4. In that case bit 2 of expander 0x72 is cleared; in all other cases it is set (code at 0x01F4CC-0x01F51E).
- (guess) These are the VHF-low / VHF-high / UHF band-switch bits of a TSA5511-class synthesizer.

### 2.5 PCF8574A expanders (0x70, 0x72, 0x74, 0x76)

RAM shadows: 0x70 = `0x845C | 0x847E`, 0x72 = 0x847B, 0x74 = 0x8478, 0x76 = 0x8477. 0x845C is set to 0xC0 at start-up, so bits 6 and 7 of the 0x70 write are always high. Both 0x70 and 0x72 are written with 0xFF at reset (0x023754-0x023760). 0x74 and 0x76 are only reached from diagnostic jobs (1C sub 0x40, 1B sub 0x40); the normal code never writes or reads them.

Bits that code sets or clears (facts), with the reading as (guess):

| Port | Bit | Where used | Reading (guess) |
|---|---|---|---|
| 0x70 | 0 | cleared in the endless shutdown loops (0x023960, 0x020232, 0x027848); set at start-up (0x02379C) | power-hold or enable line |
| 0x70 | 4 | set only in the "all on" video routing states (below) | routing enable |
| 0x70 | 5 | cleared at start-up (0x0237A8); set by CMD 0x18 (speed) handler 0x024232 (vehicle moving) | inhibit or blank when driving |
| 0x70 | 6, 7 | set one after the other at start-up (0x0237B8, 0x0237C4); output test job 0x30 toggles them | outputs, unknown |
| 0x72 | 0, 1, 3, 4 | video routing by 0x020246 (below) and start-up | two 2-bit selector pairs: (bit 4, bit 3) and (bit 1, bit 0) |
| 0x72 | 2 | tuner (section 2.4) | band or IF switch |
| 0x72 | 5, 6, 7 | 0x02697A(R8 = 1, 2, 3) sets or clears them (bit 5, 6, 7) | unknown outputs |

**Routing function 0x020246** (8 callers, called after video-mode changes). It selects a case from `0xFD49 & 0x0F` (2, 9 -> 0x020420; 4 -> 0x02057C; 8 -> 0x0205E4; 1 -> by 0xBD48: 4 -> 0x0202FC, 5 -> 0x020338, 6 -> 0x020374, 7 -> 0x0203AA) or, when `0xFD04.3` is set, by `0xFD02.14` (0x02024E or 0x02028A). Each case ends in one of these states (extracted from the code with a small script, all blocks listed):

| State | 0x72 bit 4 | bit 3 | bit 1 | bit 0 | 0x70 bit 4 | Block addresses |
|---|---|---|---|---|---|---|
| A | 1 | 0 | 1 | 0 | 0 | 0x02024E, 0x0202FC |
| B | 1 | 0 | 1 | 1 | 0 | 0x02028A, 0x020374 |
| C | 1 | 0 | 0 | 1 | 0 | 0x020338 |
| D | 0 | 1 | 1 | 1 | 0 | 0x0203B2, 0x020508 |
| E | 0 | 1 | 0 | 1 | 0 | 0x0203E6 |
| F | 1 | 1 | 1 | 1 | 1 | 0x02044C, 0x0205EC |
| G | 0 | 0 | 1 | 1 | 0 | 0x020480 |
| H | 0 | 0 | 0 | 0 | 0 | 0x0204BA |
| I | 0 | 1 | 0 | 0 | 0 | 0x02053C |
| J | 1 | 1 | 1 | 1 | 0 | 0x020584, 0x0205B4 |

Start-up (0x0237CC-0x0238C4) picks a state from `0xBD47`: bits 1 and 0 set -> state F; bit 1 set, bit 0 clear -> state H; bit 1 clear and bit 3 set -> state D; otherwise state I. (The same flags drive the TEA6420 selector.)

(guess) The board has a HEF4052BT dual 4-channel analog mux (notes.md). Two 2-bit select pairs fit two such muxes, with 0x70 bit 4 as enable. This fits "video source routing" but is not proven.

### 2.6 EEPROM at 0xA0-0xA6

See `diag_jobs.md` section 15 for the accessors and the id map. Facts: control byte = 0xA0 | (id bits 9-8) * 2, word address = id low byte, ACK polling up to 0x1FFF tries before each access, 6 tries with read-back on writes. Nothing in the tuning code uses it directly; stored settings (country index 0x8442, picture controls) go through `cfg_write` with the ids in `diag_jobs.md` section 16.

### 2.7 Dead or diagnostic-only bus A code

0x01E4D0 (writes 0x8A + two bytes, 0 callers), 0x01E1AA (0 callers), 0x01E13C (job 0x1C sub 0x00 only), 0x01DB98 (0 callers, not a bus routine).

## 3. Bus C (P2.9-P2.12)

Pins (re-checked in 0x02B034 and 0x02B3E2): SDA out P2.10, SDA in P2.9, SCL out P2.12, SCL in P2.11. P2.13 is read as an input and gates polling (below).

| Routine | Role (facts) |
|---|---|
| 0x02B034 (2 callers: 0x02AED6, 0x02AFC0) | START: `BCLR P2.10`, delay of about 30 NOPs, `BCLR P2.12`, delay |
| 0x02B3E2 (4 callers) | write byte MSB first (bit mask 0x80 shifted), clock P2.12, wait for P2.11 high (return 2 on timeout), then read the ACK on P2.9. Returns 0 ACK, 2 clock timeout, 5 NACK |
| 0x02B4B2 (1 caller) | read byte, sends ACK/NACK from R10 |
| 0x02B0BE (7 callers) | STOP, calls 0x02B142 when SDA stays low |
| 0x02B142 (1 caller) | bus recovery: up to 0xFF clock pulses |
| 0x02AED6(R8:R9 buffer, R10, R11 = slave byte) (2 callers 0x01FBA2, 0x01FBFA; 0x03AEB8 and 0x03AEC8 call a different function at 0x03AED6) | write form (R11 = 0x92): send R10+1 bytes of the current request frame, each from `rx_peek`. Read form (R11 = 0x93): read into [R9:R8]; counter starts at 0x28 and is replaced by the second byte when it arrives (2 if the value is 0 or above 0x27); NACK with the last byte. Returns 6 on address NACK |
| 0x02AFC0(R8:R9 data, R10 = last index, R11) (3 callers, all in 0x0355C8) | write R10+1 bytes from a table, STOP |

Protocol: START, 0x92 or 0x93, then I-Bus-format bytes `SRC LEN DST CMD data...` (the length byte drives the read length, XOR checksum not sent in the table frames). The slave is therefore a second node that talks I-Bus frames (guess: a companion controller or bridge; the chip is not identified).

Callers and what they exchange:

| Caller | Direction | What (facts) |
|---|---|---|
| main loop 0x023B1E -> 0x01FBFA | read from 0x93 | Runs when `0xBD47.1` is set, `0xBD47.0` clear and P2.13 is low (P2.13 acts as a "data ready" line, guess). Reads a frame into the I-Bus transmit buffer 0xC762, sets the length from byte 1 + 1 and sends it at once on the I-Bus with 0x01FD3E (relay). Then, when DST (byte 2) is 0xBB or 0x68, it handles CMD (byte 3) 0x4E (sets 0x844C from data bits 0-2, as the I-Bus handler does) or 0x4F (mode change through 0x023C5E with byte 4). Sets `0xFD04.2` when done. Error codes from 0x02AED6 are counted in config id 0x12 (0x02:0x4A1E(0x12)) |
| 0x01D9CC dispatcher -> 0x01FBA2 (two sites) | write to 0x92 | Only when `0xBD47.1` is set and `0xBD47.0` is clear and `0xFD04.2` is set. Site 0x01DA04: every SRC 0x3F (diagnostic) frame is also copied to the slave after `diag_dispatch` ran. Site 0x01DA88: frames whose DST (byte 2) is 0x68, 0x7F, 0xBF, 0xC8, 0xE7 or 0xFF (decoded from the cumulative `ADDB` chain at 0x01DA44-0x01DA6E), and DST 0x3B unless `0xFD44` = 2 and the CMD is 0x48 or 0x49. Up to 5 tries; errors are counted in config id 0x11 |
| CMD 0x47 handler 0x0355C8 | write to 0x92 | Data byte index 4 bit 1 set (enter overlay state): writes 5 bytes from flash 0x1B806 = `ED 04 3B 47 02`. Bit 1 clear (leave): writes 5 bytes from 0x1B72C = `ED 04 3B 47 00`, then 5 bytes from 0x1B862 = `80 04 FF 11 00` (an ignition-status frame from the cluster, ignition 0), then sends `ED 03 80 10` (ignition status request to the cluster) on the I-Bus from 0x1B85C. Also sets or clears `0xFD06.5` |

(guess) The `80 04 FF 11 00` frame is injected so that the companion controller sees an ignition-off message when the TV overlay ends; I cannot confirm that.

## 4. Tuning and video standard control

### 4.1 State variables (facts)

| RAM | Meaning |
|---|---|
| 0x8442 | country / standard index, 1..0xE0 (clamped); stored in the EEPROM (guess, via the settings table) |
| 0x8481 | code from the country table: low nibble = band plan 0..14 (clamped), high nibble = standard class |
| 0x8454 | channel number in the band plan |
| 0x8466 | search direction state: 1 up, 2 down, 3 initial search |
| 0x844A | channel at the start of a search |
| 0x8418 | PLL address (0xC4 or 0xC6) |
| 0xBD48, 0xFD49 | video mode ids (see 4.3, 5.3) |

### 4.2 Country and standard table (decoded)

- Table at flash 0x10228, 224 records of 6 bytes: `code, 0, name_ptr (off16, page16 = 4)`. The name pointer goes to a NUL-terminated string in the text area 0x10AA7..0x1152C (13-byte slots, reverse alphabetical order; "Afghanistan" is at 0x11520).
- Records 0..206 are country names (for example 69 = "Germany" 0x3A, 48 = "Deutschland" 0x00, 65 = "Frankreich" 0x32, 193 = "USA" 0x00, 98 = "Japan" 0x43, 95 = "Italien" 0x0B, 171 = "Spain" 0x01, 9 = "Austria" 0x06). Records 207..223 are the 17 standards, shown with the numbered names at 0x109B5-0x10AA6 ("PALBG 1", "PALI 2", ... "NTSC-N 17", 13-byte NUL-terminated slots):

| Idx | Name | Code |
|---|---|---|
| 207 | PALBG 1 | 0x00 |
| 208 | PALI 2 | 0x00 |
| 209 | PALAUS 3 | 0x01 |
| 210 | PALMAR 4 | 0x06 |
| 211 | PALCHI 5 | 0x08 |
| 212 | PALDK 6 | 0x09 |
| 213 | PALITA 7 | 0x0E |
| 214 | SECAMBG 8 | 0x0B |
| 215 | SECAMFRA 9 | 0x30 |
| 216 | SECFRA-U 10 | 0x32 |
| 217 | SECAMEAST 11 | 0x37 |
| 218 | NTSC-MAME 12 | 0x3A |
| 219 | NTSC-MEUR 13 | 0x43 |
| 220 | NTSC-MJAP 14 | 0x44 |
| 221 | PAL-M 15 | 0x45 |
| 222 | PAL-N 16 | 0x14 |
| 223 | NTSC-N 17 | 0x2D |

The code is used as `0x8481`. Low nibble = row in the band tables of section 2.4. High nibble = index into the six-value list `{0x92, 0x55, 0x95, 0x93, 0x51, 0x91}` that becomes TDA reg 1 (section 2.2). The code values seen are in the high nibbles 0, 1, 2, 3, 4. What a standard "is" (PAL/SECAM/NTSC) for each high nibble is not proven here.

### 4.3 Flow of a country or standard change (facts)

1. Menu or diagnostics set 0x8442 (job 0x1C sub 0x10 stores req[6] there and calls 0x01F82E(req[5])). Menu steps use 0x01F7EC / 0x01F80E (adjust 0x8459, then 0x01F82E). 0x01F82E first calls 0x02AEB0(R8) (not read), clamps 0x8442 to 1..0xE0 and reads the record at `0x10228 + 6 * 0x8442`.
2. If its code equals 0x8481 nothing changes except the retune (0x01F910 calls 0x01F2EC). Otherwise 0x8481 = code (low nibble clamped to 14), then 0x01E726(0x8481) updates TDA regs.
3. A switch on the low nibble (JMPI at 0x01F8B2, table 0x01F8B4, case bodies decoded by hand): plans 3, 4 and 5 force `0xBD48 = 6` if it is not already 6. All other plans (0-2, 6-14) change `0xBD48 = 6` into 5 when `0xFD02.4` is set, else 4. If `0xBD48` changed it calls 0x023C5E(1, 0) (video mode 1) with `0xBD49 = 0xFF`. A second copy of this logic is at 0x01F918 / 0x01F986 (used at power-up, no mode call).
4. 0x01F2EC retunes the PLL (section 2.4).

So the band plan decides whether the TV mode id is 6 (plans 3, 4, 5, which use 6 MHz-step lists: "NTSC-like", guess) or 4/5 (7/8 MHz lists).

A channel step is 0x01F7D8 (8454 - 1, tune) / 0x01F7E2 (8454 + 1, tune). Search start 0x01FA14 stores 0x844A = 0x8454, 0x8466 = 3, 0x8459 = 0x15, steps and schedules 0x01FA44. 0x01F9DA is the per-step search poll: lock detect 0x01E8E8 bit 4, direction 0x8466.

### 4.4 Video source selection (what is known)

Several independent mechanisms act together. None of them is a single "RGB switch".

1. Expander routing bits (section 2.5): 0x020246, chosen from `0xFD49 & 0x0F` and `0xBD48`.
2. TEA6420 audio matrix (section 2.3): from 0x844C and the flags.
3. TDA reg 0 / reg 1 (section 2.2): 0x01E78A (mode) and 0x01E726 (standard).
4. OSD chip registers on bus B: `0x029396(R8 = state 0..0xC)`, which maps the requested state through the byte table 0x12CE0 and then reads a 4-byte record from 0x12D76 (index * 4: values stored in 0xBD46, 0x8446, 0x8455 and 0xFD43). Then a jump table (JMPI at 0x02941A, table 0x02941C) selects display code for state 0..8 (targets 0x029440, 0x02953E, 0x029456, 0x02953E, 0x02946A, 0x02947E, 0x029492, 0x0294A6, 0x0294F2). Then `0x029554` writes per-mode values to the OSD chip: the list at 0x12D1C has 12-byte records `reg, value for state 0..10`. Registers seen: 0x71, 0x72, 0x73, 0x74 (the last through 0x028516), 0x55, plus 0x52 (written 0x10 then 4 at the end) and 0x53 (0x029620). The 6-byte records at 0x12F2D (end byte 0xFF) are walked with 0x027018.

   The table at 0x12D1C (values per state 0..10):

   | Reg | Values |
   |---|---|
   | 0x71 | 04 08 08 08 04 04 04 04 04 04 04 |
   | 0x72 | 14 1C 18 1C 00 00 14 14 14 10 14 |
   | 0x73 | E1 E0 C0 C0 FE C0 E1 E1 E1 E1 E1 |
   | 0x74 | 48 27 27 67 48 08 18 48 08 08 48 |
   | 0x55 | 0C 0C 08 0C 08 08 0C 0C 0C 08 0C |

   The 4-byte records at 0x12D76 are (BD46, 0x8446, 0x8455, FD43): `08 07 0E 00`, `0C 0B 09 00`, `11 0C 0D 02`, `0C 0A 0B 00`, `0A 0C 07 00`, `0A 0D 0C 00`, `08 08 0F 00`, `08 07 0C 00`, `0C 0B 09 00`, `11 0C 0D 02`, `0C 0A 0B 00`. The byte table 0x12CE0 is `00 00 06 00 01 02 03 04 05 00 00 00 00 08 09 0A`.

(guess) The OSD chip registers 0x71-0x74 and 0x55 hold per-source switch and blanking values (RGB/CVBS, fast-blank, sync), because they change with the video state. I did not find any evidence for the exact function.

`0x023C5E(mode, arg)` (30 callers) is the central mode switch. Low nibble of `mode`: 1 = TV (0x023CEA path), 2 / 8 / 9 = path at 0x023E12, 4 = path at 0x023DEA, other values are ignored. It writes `0xFD49` and `0xBD48`, calls 0x029396, 0x020246, 0x01E78A, 0x01E726, 0x01F062 and 0x01EB6E. Job 0x30 calls it with (2, 0) and (1, 0); CMD 0x4F calls it from 0x023C08 with byte 4 of the frame; the bus C relay also calls it.

## 5. Other facts needed for the flow

### 5.1 Start-up order on the buses (0x02374A)

1. `0x01BE72` sets ports and timers. 0x847B and 0x847E = 0xFF, write both expanders.
2. 0x01FADA probes the tuner PLL. 0x02A9E8 checks the settings. 0x01EB4A initialises the TEA6420 state and writes it.
3. 0x845C = 0xC0. Expander 0x70 is sequenced (bit 0 on, bit 5 off, bits 6 and 7 on), then the video routing state from `0xBD47` (section 2.5).
4. After the wait loop: `0x01E592(0)` loads the TDA defaults and sends them, `0x01E78A(0)`, `0x01E8C8(0)`.

### 5.2 Frame lists sent by the module

The list at 0x1511E (read by 0x02DB90 / 0x02DB4A) points to canned I-Bus frames that are sent with SRC 0x3B: `3B 03 80 10` (ignition status request), `3B 05 80 41 01 01`, `3B 05 80 41 02 01` (OBC data requests) and `3B 03 80 14`. 0x02DB90 sends an entry only if its DST byte matches a device that is flagged present in 0x853A (0x80 for bit 0, 0x6A for bit 1, 0xC8 for bit 2, 0x68 for bit 3).

### 5.3 JMPI tables decoded by hand

| Site | Table | Result |
|---|---|---|
| 0x01F8B2 | 0x01F8B4, 15 `JMPR` entries (0x0D xx) | cases 0-2 and 6-14 -> 0x01F8D2, cases 3-5 -> 0x01F8EE (section 4.3) |
| 0x01F986 | 0x01F988, 15 `JMPR` entries | same layout, no mode call; end `RETS` at 0x01F9C0 |
| 0x02941A | 0x02941C, 9 `JMPA` entries | targets listed in 4.4, bodies call display routines (0x9DA4, 0x7AA4, 0x9644, 0x7AE2, 0x7C60, 0x9C8C, 0x9F68, 0x99FA, 0x9EAA) |

## 6. Table selectors

### 6.1 The 24-byte records at 0x014000-0x0154FF and the 22-byte item records

**Format (facts):**

| Offset | Size | Field |
|---|---|---|
| +0x00 | 20 | five data pointers (off16, page16), languages German, English, French, Italian, Spanish; index = byte 0x851C (0x8498 in some paths) |
| +0x14 | 1 | column (R9 of 0x03D95E) |
| +0x15 | 1 | row / position (R10 of 0x03D95E) |
| +0x16 | 1 | attribute, passed to 0x03DB78 as flag |
| +0x17 | 1 | unused (0) |

The two bytes at +0x14, +0x15 are what earlier notes called "id, flags". A list ends with a record whose +0x15 byte is 0 (for the 0x02DAEC drawer: whose +0x14 byte is 0). The all-zero records at 0x14048 and 0x140A8 are list terminators.

**Readers (facts):**

- 0x02DA78(R8:R9 = list) (6 callers): for each record calls 0x03D95E(R8 = 0x852E row base, R9 = +0x14, R10 = +0x15) and then 0x03DB78(string, R10 = +0x16). It calls the I-Bus dispatcher 0x01D9CC between records when the frame counter is not zero. The 24-byte stride is `ADD R14, #0x18` at 0x02DAC4.
- 0x02DAEC(R8:R9 = list) (2 callers): same walk, but draws with 0x03DE12 and ends on +0x14 = 0.
- Called from the screen drawer 0x02DC56 (section 6.2) with the list pointers at +0x0A and +0x0E of the screen record, and directly from 0x03ECDE, 0x03EFA6 (R8:R9 = 0x7:0x0EA8, i.e. flash 0x1CEA8), 0x03F1FC, 0x03F39A.

The 22-byte variant (pointers, then column, row; no trailer) is walked by 0x02139C (+0x14 column, +0x15 row, loop stops on column 0, `ADD R14, #0x16`) and 0x021596 (draws at row 2, column - 2; used for titles). It is the same data the earlier notes described as "key, tag, then pointers" when read from a different start offset: a record `04 0A | 5 pointers` at 0x12600 is the tail of one record and the head of the next.

### 6.2 Screen records (0x150F2 type) and the sequence table at 0x15052

Screen drawer 0x02DC56(R8:R9 = record) draws one screen. Record format (22 bytes, facts from the code):

| Offset | Size | Field |
|---|---|---|
| +0x00 | 4 | data pointer to a RAM flag byte (set to 1 after the screen was drawn, tested at the start) |
| +0x04 | 2 | row base, stored in 0x852E |
| +0x06 | 4 | pointer to a list of frame pointers, sent by 0x02DB90 when `0xFD0A.13` is set |
| +0x0A | 4 | pointer to a 24-byte item list (0x02DA78) |
| +0x0E | 4 | pointer to a second 24-byte item list (0x02DAEC) |
| +0x12 | 4 | display-list pointer `off16, segment16`, used with `EXTS` by 0x02857C (for example `b6 70 00 00` = 0x0070B6, inside the OSD region 0x4000-0x9DFF) |

Example: the record at 0x150F2 is `3C 05 03 00 | 0D 00 | C8 05 05 00 | 56 0A 05 00 | 00 00 05 00 | B6 70 00 00`: flag at RAM 0xC53C, row 0x0D, frame list at 0x145C8, item lists at 0x14A56 and 0x14000, display list at 0x0070B6. The record at 0x14FF8 has the same shape (22-byte stride, next record at 0x1500E).

The sequence function 0x02DD2A (1 caller) walks the pointer table at flash 0x15052 (R14 = 0x1052, page 5) with index 0x852D (a byte counter, +1 per call). The table has 39 far pointers to screen records (some in 0x14xxx-0x15xxx, some in 0x18xxx-0x1Axxx) and ends with a null pointer at 0x150EE. A first call (`0xFD0A.11` set) first sends the frame list at 0x1511E, then resets 0x852D. Special cases, only when `0xBD47.4` is set: a record pointer 0x1878C is replaced by 0x18394 (0x02DD80), and a record pointer 0x1A04C is replaced by 0x19B76 (0x02DDA4). At the end of the table it clears `0xFD0A.8-.13` and calls 0x0297B2.

So the region 0x014000-0x0154FF mixes three kinds of data: 24-byte item lists, 22-byte screen records and 22-byte label lists (plus text at 0x15458 on).

### 6.3 Menu page records (0x126E4 type), page lists at 0x11520, and the record at 0x0126E0

Selector 0x0208C4(R8 = page id) (14 callers) picks a page. It chooses one of eight lists of far pointers (null terminated), by the flags `0xFD08.4`, `0xFD04.8` and `0xFD06.14`:

| FD08.4 | FD04.8 | FD06.14 | List | Pages (ids in order) |
|---|---|---|---|---|
| 0 | 0 | 0 | 0x116C8 | 00 08 04 05 06 07 01 09 0A 0B 0D 02 03 |
| 0 | 0 | 1 | 0x11552 | 00 08 04 05 06 07 01 09 0A 0B 0C 0D |
| 0 | 1 | 0 | 0x116A8 | 00 06 01 09 0A 0B 0D |
| 0 | 1 | 1 | 0x1152E | 00 06 01 09 0A 0B 0C 0D |
| 1 | 0 | 0 | 0x115AA | 00 08 04 05 06 07 01 10 09 0A 0B 0D 02 03 |
| 1 | 0 | 1 | 0x11660 | 00 08 04 05 06 07 01 10 09 0A 0B 0C 0D |
| 1 | 1 | 0 | 0x11586 | 00 10 06 01 09 0A 0B 0D |
| 1 | 1 | 1 | 0x11638 | 00 10 06 01 09 0A 0B 0C 0D |

It walks the list, compares the first byte of each record with the id, and on a match: stores the id in 0x849A (unless `0xFD06.15`), copies the +0x12 pointer to 0x848A:0x848C and the +0x0E pointer to 0x8486:0x8488, reads two bytes from the 13-byte navigation record, calls 0x02139C (+0x06), 0x021596 (+0x0A) and then the record's handler (+0x02) through the trampoline 0x30E0.

**Menu page record, 44 bytes (facts):**

| Offset | Size | Field |
|---|---|---|
| +0x00 | 1 | page id (byte compared by 0x0208C4); +1 unused |
| +0x02 | 4 | code pointer (off16, segment16): page handler (draw routine), called after drawing |
| +0x06 | 4 | pointer to the 22-byte item list (labels) |
| +0x0A | 4 | pointer to the title list (22-byte records; here it points into +0x16 of the same record) |
| +0x0E | 4 | data pointer into RAM (page 3), stored in 0x8486:0x8488 (values of the items, guess) |
| +0x12 | 4 | pointer to 13-byte navigation records (`MULU #0xD`); bytes +0x0A, +0x0B go to 0xFCC4-0xFCC7 (cursor position), byte +0x0C is the next page id (0x020A8E) |
| +0x16 | 22 | embedded title record (5 language pointers, column, row) |

The record at 0x126E4 (the "0x126E0 record" of earlier notes) is `01 00 | 56 2F 02 00 | AA 25 04 00 | FA 26 04 00 | E2 09 03 00 | FA 2A 04 00 | title ptrs | 04 04`: page id 1, handler 0x22F56, item list 0x125AA, title at 0x126FA, RAM 0xC9E2, navigation records 0x12AFA, title position (4, 4). The first label in its item list is "Kontrast". The six bytes before 0x126E4 belong to the previous padding, not to this record.

Decoded pages (id, record, handler, first label in the item list, items RAM): 0x00 at 0x11D46 (0x21D7A, "Programm"), 0x01 at 0x126E4 (0x22F56, "Kontrast") and 0x128FA (0x22DBC), 0x03 at 0x11DE0 (0x2267E), 0x04 at 0x11BA0 (0x2214E, "Suchlauf"), 0x05 at 0x1202C (0x225C0), 0x06 at 0x11ED6 (0x21F98), 0x07 at 0x1209A (0x220AE), 0x08 at 0x119F2 (0x223B8, "Autostore"), 0x09 at 0x12A42 (0x23110, "Kontrast"), 0x0A at 0x12726 (0x231D6, "Helligkeit"), 0x0B at 0x12594 (0x23294, "Farbe"), 0x0C at 0x1293C (0x23352, "Farbton"), 0x0D at 0x127EE (0x235CC, "TV Norm") and 0x12952 (0x23410), 0x10 at 0x120B0 (0x22A12, "Display"). Names are the first (German) label in the item list; the title field is not reliable for several records.

The page pointers at 0x11520+ therefore are lists of menu pages, not country data.

### 6.4 Event dispatch records at 0x01C076 (6 bytes)

Consumer: 0x02D07C (4 call sites, all in 0x02CECA, which the I-Bus dispatcher 0x01D9CC calls at 0x01DAE0). Record: `key1, key2, handler (off16, seg16)`. The walk ends at a record whose `key2` is 0.

- A record matches when `key1` equals the frame SRC byte (byte 0) or is 0xFF (any source), and `key2` equals the selector R10.
- On a match the handler is called through the trampoline 0x30E0 and the walk stops.

The tables are reached through "event page records" (38 bytes), found by walking the pointer list at 0x13906 (16 far pointers: 0x175A8, 0x170EE, 0x18576, 0x19B50, 0x19B2A, 0x17114, 0x1C13A, 0x1C050, 0x1C114, 0x1C75C, 0x1C34E, 0x1C61A, 0x13C74, 0x192F0, 0x1B34E, 0x17C40). Loops: 0x02CF54 (text frames) and 0x02CFC4 (all other frames).

Event page record (facts from the field offsets the code reads; the record at 0x1C050 is the one that contains 0x1C076):

| Offset | At 0x1C050 | Field |
|---|---|---|
| +0x00 | `A3 06 03 00` | data pointer to RAM 0xC6A3 (page 3) |
| +0x04 | `15 00` | u16 0x0015 |
| +0x06, +0x0A, +0x0E | 0x2CBF0, 0x3AE1E, 0x2CBF0 | code pointers (0x2CBF0 is the no-op handler; others unread) |
| +0x12 | 0x1C0DC | data pointer (byte table) |
| +0x16 | 0x311E2 | code pointer |
| +0x1A | 0x13762 | 8-byte table (text frames, section below); here it is empty (all zero) |
| +0x1E | 0x1C640 | 6-byte table used for text frames CMD 0x23 / 0x24: `key2` is frame byte 4 (R10 from `rx_peek(4)`) |
| +0x22 | 0x1C076 | 6-byte table used for all other CMDs: `key2` is the CMD (frame byte 3) |

Global tables walked first: 0x137AE (8-byte kind) and 0x139CC (6-byte kind) for text frames, 0x13770 (6-byte kind) for other frames.

Frame filter in 0x02CECA: it runs only when `0xFD08.10` is set. For CMD 0x23 / 0x24 frames bit 1 of frame byte 5 sets or clears `0xFD04.9` (calls 0x032888 when it changes).

0x1C076 records (non-text CMDs): `C8 21 -> 0x3CFC2`, `C8 23 -> 0x3D0A0`, `C8 2C -> 0x3C98C`, `C8 A5 -> 0x3D3A4`, `C8 A6 -> 0x3D7A0`, `50 3B -> 0x3D8F8`, end record `00 00 -> 0x2CBF0`. SRC 0xC8 is the telephone and SRC 0x50 the steering-wheel module in the usual BMW address table (guess).

0x1C640 records (text frames, `key2` = byte 4): `C8 02 -> 0x3C72C`, `C8 52 -> 0x3C6A4`, `C8 53 -> 0x3C6A4`, `C8 61 -> 0x3C70E`, `C8 63 -> 0x3C678`, `C8 80 -> 0x3C6B6`, `C8 81 -> 0x3C68A`, `C8 82 -> 0x3C68A`, `C8 91 -> 0x3C7DC`, `C8 93 -> 0x3C8C4`, `C8 94 -> 0x3C928`, `C8 96 -> 0x3CE72`, `C8 97 -> 0x3CF46`, `C8 C0 -> 0x3C704`, `C8 40`, `C8 42` and `C8 43 -> 0x3D7B6`, end `00 00 -> 0x2CBF0`. 0x3C704 is one of the tiny functions in section 7.

8-byte kind (0x02CFFC): `src, field, destination pointer (off16, page16), max length`. It copies the text bytes of a CMD 0x23 frame into a RAM buffer with 0x02D0D0, or of other frames with 0x02D166.

### 6.5 Position records at 0x01C0A0

Consumers: 0x03BB56 (3 callers) and the same function again at 0x03C168 / 0x03C1C6. Record, 6 bytes: byte +0 = column (R9 of 0x03D95E, values 0x00 or 0x0F), byte +3 = row (R10: 05, 08, 0B, 0E, 11). Bytes +1, +2, +4, +5 are not read there. The same two values are passed to 0x02C328 (draw marker). 10 records (two columns of 5 rows). The routine draws item texts from RAM `0xD358 + 0x14A * x + 0x21 * i` (page 3) with 0x03DB78; `0x14A` is the size of one text page of 10 items (0x21 bytes each). The routine also clears one byte at RAM `0xD7F0 + 0x21 * i` (purpose not read). 0x1C0DC and 0x1C0E0 are separate byte tables (0x1C0DC is referenced from the page descriptor at 0x1C050 as its +0x0E field).

### 6.6 Summary

| Table | Where read | Format |
|---|---|---|
| 0x014000-0x0154FF 24-byte records | 0x02DA78, 0x02DAEC | 5 pointers, column, row, attr, 0 |
| 0x01C076 (and 0x01C640) | 0x02D07C | `src (or FF), key, handler` |
| 0x01C0A0 | 0x03BB56 | column at +0, row at +3 |
| 0x0126E4 | 0x0208C4 | 44-byte menu page |
| 0x011520+ lists | 0x0208C4 | null-terminated lists of page pointers |

## 7. Tiny functions (3 instructions or fewer, origin table or follow)

38 functions. Evidence used: pointers to the address in the data (searched the whole image for `off16, seg16`), the context of those pointers, the previous function's end, and the neighbouring pattern. Most pointers sit in 0x037000-0x037A60. That region is the second start-up table: `0x0002B4` copies it into RAM at start (DISASSEMBLY.md section 4). So these are RAM tables of handler pointers (called through 0x30E0), which makes them real code. The few pointers in 0x011A00 and 0x013xxx / 0x017xxx / 0x01Cxxx also sit next to other code pointers.

| Address | Insns | Origin | Verdict | Evidence |
|---|---|---|---|---|
| 0x00066A | 1 | table | data / not a function | `RET` inside the loader image 0x600-0x20FF (runs at 0xC56A, not here). The only match (0x12DE6, bytes `6A 06 00 00`) is the first record of an 8-byte table `ptr, 00 03 idx 00` whose other pointers are RAM page 3, so it is a data pointer. No caller |
| 0x0207B6 | 1 | table | real code (empty handler) | RETS; 19 pointers in 0x037xxx |
| 0x0207B8 | 3 | table | real | two CALLS then RETS; 6 pointers in 0x037xxx |
| 0x02120E | 3 | table | real, but the epilogue of 0x0210B2 | the previous function ends at 0x02120C without a return; 0x02120E is `MOVB [R1],RL4; ADD R0,#4; RETS`. The one pointer match (0x1C836) is inside a byte table |
| 0x0229F8 | 3 | table | real | pointer 0x0370B0 |
| 0x022A02 | 3 | follow | real | pointer 0x0370D4 (listed as follow, but it is table-referenced) |
| 0x022A0C | 3 | table | real | pointer 0x0370D8; sets `0xFD06.3`, clears `0xFD08.2` |
| 0x0241D4 | 3 | follow | probably real, unreferenced | `MOV R4,R8; JMPR +0; RETS` is the compiler pattern of "return the argument". No pointer, no caller |
| 0x02C1E0 | 2 | table | real | pointer 0x0377E0 |
| 0x02CBF0 | 1 | table | real (default no-op handler) | about 140 pointers in 0x013xxx-0x01Dxxx records and 0x037xxx; it is the default entry of the 6-byte event table |
| 0x02DF52 | 3 | table | real | pointer 0x03743A; `MOV R8,#0x28; CALLS 0x02BB1A` |
| 0x02DF78 | 3 | table | real | pointer 0x03744E; `MOV R8,#0xA; CALLS 0x02BB1A` |
| 0x030326 | 1 | table | real | RETS; pointer 0x037536 |
| 0x0308FE | 1 | table | real | RETS; pointer 0x011A00 (page record with code pointer then data pointer) |
| 0x030AAA | 3 | table | data | decodes as `ADD DPP0, 0x84A8`, which no compiler emits. The two pointer matches (0x13562, 0x13752) are the RAM address 0xCAAA (page 3), neighbours of 0xCAA9 |
| 0x030AAE | 2 | table | uncertain | `CALLS 0x03DE12; JMPR 0x030AFE` is plausible case-code inside a larger function (the jump target is inside 0x030ABA). The 16 pointer matches at 0x12DEE etc. are RAM address 0xCAAE (page 3) records `ae 0a 03 00 00 03 idx 00`, not code pointers. Treat as part of a larger function, not an independent one |
| 0x031150 | 3 | follow | real | pointer 0x037608 |
| 0x031176 | 3 | table | real | pointer 0x037604 |
| 0x032A12 | 1 | table | real | RETS; pointer 0x017E2C in a list of three code pointers |
| 0x03328E | 2 | table | real | pointers 0x037634, 0x03769C |
| 0x033294 | 1 | table | real | RETS; pointers 0x03763C, 0x0376A4 |
| 0x03341A | 3 | follow | real | pointers 0x037638, 0x0376A0 |
| 0x0338A0 | 3 | table | real | pointer 0x0376CC; `MOV R8,#0xC; CALLS 0x02BBD4` |
| 0x0338A8 | 3 | table | real | pointer 0x037658; `MOV R8,#0xA; CALLS 0x02BBD4` |
| 0x0342AE | 3 | table | real | pointer 0x03777A; `MOV R8,#0x13; CALLS 0x02BBD4` |
| 0x034A40 | 1 | table | real | RETS; pointer 0x013CA8 next to 0x02CBF0 |
| 0x035722 | 3 | table | real | pointer 0x0370FC; clears `0xFD06.12` and calls 0x0226FA |
| 0x03AE3E | 1 | table | real | RETS; pointer 0x01C716 (page descriptor field) |
| 0x03AE40 | 1 | table | real | RETS; pointer 0x01C6F0 |
| 0x03AE42 | 1 | table | real | RETS; pointer 0x01C6CA |
| 0x03AFF6 | 3 | table | real | pointers 0x03785C, 0x0378DC |
| 0x03B04E | 3 | table | real | pointers 0x037858, 0x0378F4 |
| 0x03B6B8 | 2 | table | real | pointer 0x03795A |
| 0x03C704 | 3 | follow | real | pointer 0x01C690 inside a 6-byte `src, cmd, handler` record (`C8 C0 04 C7 03 00`) |
| 0x03D95C | 1 | table | real | RETS; pointer 0x03783E |
| 0x03E8C4 | 3 | follow | doubtful (probably data or dead) | `ADD R8,#1; MOVB RL4,#0; RETS` looks like no common function, follows a bare RETS at 0x03E8C2, no pointer, no caller |
| 0x03F426 | 3 | follow | probably real, unreferenced | `MOV R8,#0x1E; CALLS 0x02BBD4; RETS` has the shape of 0x0338A0 / 0x0338A8 / 0x0342AE, which are table-referenced; no pointer to it found |
| 0x03F606 | 2 | table | real | pointer 0x037A46; `CALLS 0x03F5E8` |

Count: real 31, probably real 2 (0x0241D4, 0x03F426), uncertain 1 (0x030AAE), data or doubtful 3 (0x00066A, 0x030AAA, 0x03E8C4), tail of another function 1 (0x02120E; counted in "real").

## 8. Open items

- The meaning of the TDA reg 0 / 1 values and of the six standard classes (high nibble of the code) is not known. The sub-address table of the TDA8376 should be checked against the datasheet.
- The pins and function of TEA6420 inputs (what 0, 1, 2, 3, 5 are on the board) are not visible in the code. A bench measurement or the netlist is needed.
- The code behind the 13 other JMPI sites (section 0) is not decoded. Several are in the diagnostic jobs (0x0265B6) and the OSD drawing code.
- The bus C slave at 0x92 / 0x93 is not identified. The traffic shows it behaves like a second I-Bus node. P2.13 is its likely ready or interrupt line.
- 0x02AEB0 (called first in 0x01F82E), 0x02BB1A (37 callers, used by CMD 0x4F) and 0x01EE04 were not read.
- The second table at 0x12F2D (6-byte records, 0x027018) and the OSD register meanings are not decoded.
