# Video, audio and I/O

The C165 has no hardware I2C. The firmware bit-bangs three buses: **bus A** (I2C: TV processor, audio matrix, tuner,
expanders, EEPROM), **bus B** (the SDA 5273's 3-wire M3L mode, see [OSD and MEGATEXT](/sw11/osd#bus-b-the-m3l-link))
and **bus C** (I2C to an unidentified companion). Facts are from the listing; register meanings marked "datasheet"
were decoded with the TDA8376 and TEA6420 datasheets in the repository; interpretations are marked **(guess)**.

Detailed notes:
[`hardware_layer.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/hardware_layer.md),
[`peripherals.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/peripherals.md),
[`datasheet_decode.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/datasheet_decode.md),
[`helpers.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/helpers.md).

## Bus A: software I2C

| Signal | Pin |
|---|---|
| SCL out | P2.8 |
| SCL in | P6.7 (clock-stretch wait) |
| SDA out | P6.6 |
| SDA in | P6.5 |

Idle level is high; writing 1 releases a line.

| Routine | Callers | Role |
|---|---|---|
| 0x01DBDC | 28 | START (also the repeated start). Calls the recovery first if SDA is held low |
| 0x01DCB8 | 1 | bus recovery: up to 0xFE clock pulses until SDA comes free |
| 0x01DE10 | 27 | write byte, MSB first. Returns 0 = ACK, 2 = SCL stuck low, 3 = NACK |
| 0x01DF74 | 10 | read byte; R10 = 0 sends ACK (more to come), non-zero sends NACK |
| 0x01E0B8 | 63 | STOP |
| 0x01E542, 0x01E566, 0x01F7B2 | 9, 5, 9 | write / read wrappers that STOP on an error |
| 0x0200B2(addr, data) | 4 | write one data byte to a slave |
| 0x0201EC(addr, ptr) | 4 | read one byte from a slave |
| 0x01E13C | 1 | write a `[count, bytes...]` buffer, 5 retries (diagnostic job 0x1C sub 0x00) |

Most chip routines retry up to 5 times.

### Chips on bus A

| Slave byte (write / read) | Chip | Routines |
|---|---|---|
| 0x8A / 0x8B | TDA8376 TV processor | 0x01E592 (write the register file), 0x01E9FA and 0x01E8E8 (status) |
| 0x98 | TEA6420 audio matrix | 0x01EC6C |
| 0xC6 or 0xC4 (probed) | tuner PLL | 0x01FADA probe, 0x01F6C6 write, 0x01F688 status |
| 0xC0 | optional second tuner PLL | 0x01F73C write |
| 0x70, 0x72 | PCF8574A expanders | write 0x020000 / 0x02002A, read 0x0200E4 / 0x020126 |
| 0x74, 0x76 | PCF8574A expanders, diagnostics only | write 0x02006A / 0x02008E, read 0x020168 / 0x0201AA |
| 0xA0, 0xA2, 0xA4, 0xA6 | one 1 KB EEPROM, four 256-byte blocks (24C08 class, guess) | 0x02A2A6 read, 0x02A3A8 write |

No other fixed slave byte is passed to the write primitives; no PCF8574 (non-A) address is used.

## TDA8376 (0x8A / 0x8B)

### Register file

`0x01E592(mode)` (19 callers) skips the write while status byte 0 bit 7 (POR) is set, then sends 0x8A, subaddress
0x00 and one byte per record without a stop (auto-increment) up to index 0x17, with 5 tries. The table is at flash
**0x1011E**, 8-byte records `idx, default, type, 0, ram_off16, ram_page16`: type 0 sends the constant, type 3 sends
the RAM byte, type 1 sends the RAM byte but first loads it with the default when mode = 0 (the start-up call).

| Sub | Default | Source | Datasheet function | Firmware use |
|---|---|---|---|---|
| 0x00 | 0x03 | RAM 0xC445 | source select INA INB INC IND FOA FOB XA XB. Default: internal CVBS (tuner), XA XB = 11 = 3.6 MHz crystal on pin 33 and 4.4 MHz on pin 34 | set by the mode setter 0x01E78A |
| 0x01 | 0x92 | RAM 0xC47C | decoder mode FORF FORS DL STB POC CM2-CM0. Default: forced 50 Hz, interlace, normal (not standby), forced PAL 4.4 MHz | chosen by the TV standard |
| 0x02 | 0x20 | RAM 0xC441 | **hue** (centre) | menu "Farbton" (tint) |
| 0x03 | 0x27 | RAM 0xC482 | horizontal shift | job 0x1C sub 0x52 |
| 0x04-0x07 | 0x1F | constant | E-W width, parabola, corner, trapezium (mid values) | |
| 0x08 | 0x1F | RAM 0xC449 | vertical slope; bit 7 NCIN = vertical divider to the search window | bit 7 set while tuning, cleared after lock |
| 0x09 | 0x29 | constant | vertical amplitude | |
| 0x0A | 0x9F | RAM 0xC465 | S-correction; bit 7 HCO (EHT tracking), bit 6 EVG (vertical guard, RGB blanking) | bit 6 changed by 0x01E8C8 |
| 0x0B | 0x1F | constant | vertical shift | |
| 0x0C | 0x1F | constant | white point R | |
| 0x0D | 0x5F | constant | white point G; bit 6 CVS = 1 (Y input in CVBS mode) | |
| 0x0E | 0x1F | constant | white point B | |
| 0x0F | 0x86 | RAM 0xC47A | peaking: Y delay 160 ns, peaking 6 | job 0x1C sub 0x54 |
| 0x10 | 0x1F | RAM 0xC456 | **brightness**; bit 7 RBL, bit 6 COR | menu "Helligkeit" |
| 0x11 | 0x1F | RAM 0xC46A | **saturation**; bits 7-6 IE1 IE2 = fast blanking RGB1 / RGB2 enable | menu "Farbe"; mode 1 forces IE1 = IE2 = 1 |
| 0x12 | 0x1F | RAM 0xC450 | **contrast** | menu "Kontrast" |
| 0x13-0x15 | 0x00 | constant | spare | |
| 0x16 | 0x00 | constant | vertical zoom (TDA8376A only) | |

The deflection and white-point registers are left at mid values, which a TV chip used without a CRT does not need.
Sending registers 0x13-0x16 does not prove the A variant; the board marking says TDA8376H. The menu handlers step the
four picture controls by the knob count in 0x849E, limited to 0x28 (contrast), 0x30 (brightness) and 0x3F (the other
two).

### Source modes (0x01E78A)

`0x01E78A(mode)` loads register 0x00 from the list at flash 0x100FA (`03 5B F3 03 03 03`; the record at 0x100F6 is
the far pointer to RAM 0xC445):

| Mode | Value | Decoded (datasheet) | Callers |
|---|---|---|---|
| 0 | 0x03 | internal CVBS (the tuner), both crystals | GT picture passed through (sources 2, 8, 9) |
| 1 | 0x5B | external CVBS, phase 1 fast; also forces fast blanking RGB1/RGB2 on in register 0x11 (the external video / OSD-insert mode) | TV (source 1). With the AV flag `0xFD04.8` set, list index 2 (0xF3) is loaded instead |
| 2 | 0xF3 | S-VHS input | no caller passes 2 as a constant |
| 3 | 0x03 | as mode 0 | external picture (source 4, and the navigation-mode variant of 2, 8, 9) |
| 4 | 0x03 | as mode 0 | no constant caller |
| 5 | | no change | camera path |

Which physical connector modes 1 and 2 select is not visible in the code. Note the tension between the two columns:
the datasheet reads 0x03 as "internal CVBS" and 0x5B as "external CVBS", while the callers use mode 0 for the GT
picture and mode 1 for the TV. This is unresolved; the board wiring of the TDA8376 inputs would explain it.

With the camera flag `0xFD04.3` set, the upper nibble is replaced by the camera coding (`0x845E`): 1 gives `|0x30`
(PIP input S-VHS), 2 gives `|0xC0` (main input S-VHS), 3 gives `|0xF0` (both), and register 0x01 is forced to 0x92
(PAL) or 0x51 (NTSC) by `0xFD02.14`. With the default coding 3 that is 0xF3, the same byte as the AV mode. See
[Camera and audio source](/sw11/camera-audio#part-a-reverse-camera).

### TV standards (0x01E726)

The high nibble of the standard code (RAM 0x8481) indexes the list at flash 0x1010E, `92 55 95 93 51 91`, which
becomes register 0x01:

| Class | Value | Field | Colour decoder | Standard (reading of the decoder bits, guess) |
|---|---|---|---|---|
| 0 | 0x92 | forced 50 Hz | PAL 4.4 MHz | PAL B/G, I, D/K and similar |
| 1 | 0x55 | forced 60 Hz | PAL 3.6 MHz | PAL-M |
| 2 | 0x95 | forced 50 Hz | PAL 3.6 MHz | PAL-N |
| 3 | 0x93 | forced 50 Hz | SECAM | SECAM |
| 4 | 0x51 | forced 60 Hz | NTSC 3.6 MHz | NTSC-M |
| 5 | 0x91 | forced 50 Hz | NTSC 3.6 MHz | NTSC with 50 Hz fields |

All six are interlaced, normal operation, sync active.

### Status

0x01E9FA reads status byte 0 (POR, FSI, STS, SL, XPR, CD2-CD0). 0x01E8E8 reads two status bytes repeatedly (0x8407
times) and counts how often bit 4 (SL, phase-1 lock) is set; it returns 0x10 when the count reaches 0x8406. This is
the sync-lock detector used while tuning and by the lock poll 0x01EA4C, which sets `0xFD00.11` when there is no lock
for 0x845B polls.

## TEA6420 (0x98)

Datasheet byte format: bit 7 don't care, **bits 6-5 output** (00 = output 1 ... 11 = output 4), **bits 4-3 gain**
(00 = 6 dB, 01 = 4 dB, 10 = 2 dB, 11 = 0 dB), **bits 2-0 input** (0-4 = inputs 1-5, 5 = mute). Address 0x98 (ADDR pin
low).

0x01EC6C is the only writer. It sends two single-byte transactions (5 tries each):

1. `0x8468 | 0x843B | 0x20`: **output 2**.
2. `0x8468 | 0x843F`: **output 1**.

Only outputs 1 and 2 are ever set. 0x8468 is the gain: 0x18 (0 dB) or 0 (6 dB). Start-up (0x01EB4A): output 2 =
input 4 (0x3B), output 1 = mute (0x1D).

The decision function 0x01EB9E (through the wrapper 0x01EB6E, 25 callers) chooses the codes from the audio-source state
`0x844C`, the flags and the mode byte. The rules and the bytes sent in every state are on
[Camera and audio source](/sw11/camera-audio#the-decision-function-and-the-bytes-sent). In short, output 1 carries the
module's own sound (tuner or AV, muted while tuning or without lock) and output 2 carries it only in the TV state;
otherwise output 2 is a fixed pass-through (input 2, or input 4 in the bus C variant).

**Which board signal each TEA6420 input carries is not visible in the code** and needs the netlist or a measurement.

## Tuner

### PLL probe and writes

0x01FADA (called once from start-up) tries 0xC6, then 0xC4, up to 5 times; the one that acknowledges goes into 0x8418
(0xC4 if neither does). Then up to 3 tries on 0xC0: an ACK sets `0xFD00.0` (second PLL present).

- 0x01F6C6(word): two data bytes (high, low) to the PLL in 0x8418.
- 0x01F73C(word): two data bytes to 0xC0.
- 0x01F688: reads one status byte, returns 1 when bit 6 is set (lock, guess).

Two kinds of word go to the PLL: a control word `0x842C` (first byte with bit 7 set: 0x88 for 0xC6, 0x8E for 0xC4;
bit 14 set during tuning, guess: the charge-pump "fast" bit) and a divider `0x841E` (bit 7 clear). This looks like a
TSA55xx-style synthesizer (guess).

### Tune sequence (0x01F2EC, 11 callers)

Channel in 0x8454, band plan = `0x8481 & 0x0F` (clamped to 14).

1. TDA reg 8 bit 7 on (vertical search window), `0xFD02.7` set (audio mute), audio refresh.
2. 0x841A = 0x8800 for the second PLL; band table 0x10874 (chip 0xC6) or 0x1090A (otherwise).
3. Control word with bit 14 to both PLLs.
4. Divider from the band record; control word with the band bits; expander 0x72 bit 2 updated.
5. Callback chain through the software timers: 0x01F592 sends the divider; 0x01F5F4 polls the lock bit, clears bit
   14 and continues a search if one is running; 0x01F660 clears the mute, sets `0xFD00.11`, unmutes video and audio.

### Band tables

15 records of 10 bytes at 0x10874 (chip 0xC6) and 0x1090A (chip 0xC4), indexed by the band plan:

| Offset | Field |
|---|---|
| +0 | data pointer to a segment list |
| +4 | last channel number (70, 84 or 63) |
| +6 | control word (little endian, high byte sent first) |
| +8 | word sent to the second PLL (0xC0) |

Segment list entries are `first_channel, step, base16`: for channel c the divider is
`base + (c - first_channel) * step`. A step of 0 is a limit marker for the search; `first_channel = 0xFF` ends the
list. Steps are 140, 160 and 120; in 50 kHz units these are 7, 8 and 6 MHz channel spacings (guess). For chip 0xC4
the divider is converted with `(value * 4) / 5` (so the table unit is 50 kHz and the 0xC4 chip uses 62.5 kHz steps,
guess).

| Plans | Segment list | Last ch | Segments (first ch : step -> base) |
|---|---|---|---|
| 0, 4, 13, 14 | 0x10770 | 70 | 1:140 0x0693, 2:140 0x06CF, 5:140 0x10BB, 10:140 0x1377, 12:140 0x148F, 13 limit, 21:160 0x27DB |
| 1, 7 | 0x10790 | 70 | 1:160 0x069D, 4:160 0x10BB, 13:160 0x165B, 14 limit, 21:160 0x27DB |
| 2 | 0x107C0 | 70 | 1:160 0x0625, 4:160 0x0765, 5:160 0x10CA, 9:160 0x134A, 11:160 0x11D3, 12 limit, 21:160 0x27DB |
| 3, 12 | 0x109A0 | 84 | 1:120 0x06E3, 5:120 0x0913, 7:120 0x10BB, 13:120 0x138B, 14:120 0x27DB |
| 5 | 0x107F8 | 84 | 1:120 0x0A2B, 2:120 0x0AA3, 4:120 0x106B, 8:120 0x1223, 11:120 0x138B, 12:120 0x1403, 13 limit, 14:120 0x27DB |
| 6 | 0x1081C | 70 | 1:140 0x0783, 3:140 0x09C7, 4:140 0x0A7B, 6:140 0x10BB, 10:140 0x1363, 12:140 0x06A7, 13:140 0x0DD7, 14 limit, 28:140 0x2C3B |
| 8 | 0x107E0 | 70 | 1:160 0x0A03, 5:160 0x106B, 10:160 0x138B, 11 limit, 21:160 0x27DB |
| 9 | 0x101EE | 63 | 1:160 0x06ED, 4:160 0x0913, 6:160 0x102F, 7:160 0x10CF, 13:160 0x27DB, 25:160 0x327B |
| 10 | 0x1020A | 70 | 1:160 0x06ED, 2:160 0x07AB, 3:160 0x0913, 6:160 0x10BB, 12:160 0x147B, 13 limit, 21:160 0x27DB |
| 11 | 0x10844 | 70 | 1:140 0x073D, 2:140 0x07E7, 3:140 0x0977, 4:140 0x10BB, 5:140 0x1165, 6:140 0x120F, 7:140 0x12C3, 8:140 0x1377, 10:140 0x148F, 11 limit |

Control words per plan (0xC6 / 0xC4): plans 0/4/13/14 `88 02`, `88 04`, `88 04`, `88 00` / `8E 20`, `8E A0`,
`8E A0`, `8E 00`; 1/7 `88 08`, `88 00` / `8E 80`, `8E 00`; 2 `88 01` / `8E B0`; 3, 5, 12 `88 04` / `8E A0`;
6, 8, 11 `88 02` / `8E 20`; 9, 10 `88 00` / `8E 00`.

Band bits ORed into the low control byte: chip 0xC6 `| 0x30` above divider 0x25FB, `| 0x90` for 0x10BB-0x25FB,
`| 0xA0` below 0x10BB; chip 0xC4 `| 0x03` above 0x1E62, `| 0x06` above 0x0D62, else `| 0x05`. Band plan 2 with a
channel below 5 is a special case that also clears expander 0x72 bit 2 (set in every other case). These look like the
VHF-low / VHF-high / UHF band-switch bits (guess).

### Countries and standards

Flash **0x10228**: 224 records of 6 bytes, `code, 0, name_ptr (off16, page 4)`. Records 0-206 are countries in
alphabetical order (names in 13-byte slots, stored in reverse order from 0x010AAA up to "Afghanistan" at 0x011520);
records 207-223 are the 17 standards "PALBG 1" ... "NTSC-N 17". The code byte becomes 0x8481: low nibble = band plan,
high nibble = TDA8376 standard class.

| Idx | Name | Code | | Idx | Name | Code |
|---|---|---|---|---|---|---|
| 207 | PALBG 1 | 0x00 | | 216 | SECFRA-U 10 | 0x32 |
| 208 | PALI 2 | 0x00 | | 217 | SECAMEAST 11 | 0x37 |
| 209 | PALAUS 3 | 0x01 | | 218 | NTSC-MAME 12 | 0x3A |
| 210 | PALMAR 4 | 0x06 | | 219 | NTSC-MEUR 13 | 0x43 |
| 211 | PALCHI 5 | 0x08 | | 220 | NTSC-MJAP 14 | 0x44 |
| 212 | PALDK 6 | 0x09 | | 221 | PAL-M 15 | 0x45 |
| 213 | PALITA 7 | 0x0E | | 222 | PAL-N 16 | 0x14 |
| 214 | SECAMBG 8 | 0x0B | | 223 | NTSC-N 17 | 0x2D |
| 215 | SECAMFRA 9 | 0x30 | | | | |

The full country list with codes is in
[`analysis/texts/other_strings.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/texts/other_strings.md#5-tv-standards-and-countries).

A country or standard change (menu, or job 0x1C sub 0x10) goes through 0x01F82E: load the preset channel, clamp the
index 0x8442 to 1..0xE0, read the record; if the code changed, update the TDA8376 standard and run a switch on the
band plan (`JMPI` at 0x01F8B2): plans 3, 4 and 5 force TV sub-state 6, the others use 4 or 5 (5 when `0xFD02.4` is
set), with a mode switch when it changed. Then retune. Plans 3-5 use the 6 MHz lists ("NTSC-like", guess).

Station presets: 30 slots at EEPROM ids `0x119 + 2n` (n = 1..30, odd ids 0x11B-0x155), one channel number each
(0x02AEB0 load, 0x02AE9A store); 0x8459 is the current slot. Search: 0x01FA14 starts it (0x8466 = 3), 0x01F9DA is the
per-step poll on the TDA8376 lock bit, direction 0x8466 (1 up, 2 down).

## PCF8574A expanders

| Port | Write data | Callers | Notes |
|---|---|---|---|
| 0x70 | `0x845C \| 0x847E` | 38 | 0x845C = 0xC0 after start-up, so bits 6 and 7 are always written high (= inputs) |
| 0x72 | `0x847B` (bits 4-3 forced to `01` when `0xFD49 = 1` and `0xFD06.11`) | 34 | |
| 0x74 | `0x8478` | 1 | diagnostics only |
| 0x76 | `0x8477` | 1 | diagnostics only |

Read-back: 0x0200E4 (0x70 into 0x847E) and 0x020126 (0x72 into 0x847B) set `0xFD04.10` when the value changed; the
CC14 interrupt sets the same flag (guess: the expanders' INT line). Both 0x70 and 0x72 are written 0xFF at reset.

| Port | Bit | Use | Reading |
|---|---|---|---|
| 0x70 | 0 | set at start-up, cleared in the power-off loops | power hold or enable line (guess) |
| 0x70 | 4 | set only in routing state F | routing enable (guess) |
| 0x70 | 5 | cleared at start-up, set by CMD 0x18 when moving | inhibit or blank while driving (guess) |
| 0x70 | 6 | input: debounced key, short press / hold give UI events (0x035304) | a push button, probably TV/AV (guess) |
| 0x70 | 7 | **input, active low: the reverse-camera trigger** (0x035406) | owner-confirmed: a connector pin shorted to ground |
| 0x72 | 0, 1, 3, 4 | video routing (0x020246), two 2-bit selector pairs | two HEF4052 select pairs (guess) |
| 0x72 | 2 | tuner band (cleared only for band plan 2, channel below 5) | band or IF switch (guess) |
| 0x72 | 5, 6, 7 | set or cleared by 0x02697A | unknown outputs |

### Video routing (0x020246)

Called after every video-mode change (8 callers). It picks a case from `0xFD49 & 0x0F`: 2 and 9 -> 0x020420,
4 -> 0x02057C, 8 -> 0x0205E4, 1 -> by the TV sub-state `0xBD48` (4 -> 0x0202FC, 5 -> 0x020338, 6 -> 0x020374,
7 -> 0x0203AA); with the camera flag `0xFD04.3` set it goes by `0xFD02.14` instead (0x02024E or 0x02028A). Each case
ends in one of these states:

| State | 0x72 b4 | b3 | b1 | b0 | 0x70 b4 | Blocks |
|---|---|---|---|---|---|---|
| A | 1 | 0 | 1 | 0 | 0 | 0x02024E (camera, `0xFD02.14` set), 0x0202FC (TV sub-state 4) |
| B | 1 | 0 | 1 | 1 | 0 | 0x02028A (camera, `0xFD02.14` clear), 0x020374 (TV sub-state 6) |
| C | 1 | 0 | 0 | 1 | 0 | 0x020338 (TV sub-state 5) |
| D | 0 | 1 | 1 | 1 | 0 | 0x0203B2, 0x020508 |
| E | 0 | 1 | 0 | 1 | 0 | 0x0203E6 |
| F | 1 | 1 | 1 | 1 | 1 | 0x02044C, 0x0205EC |
| G | 0 | 0 | 1 | 1 | 0 | 0x020480 |
| H | 0 | 0 | 0 | 0 | 0 | 0x0204BA |
| I | 0 | 1 | 0 | 0 | 0 | 0x02053C |
| J | 1 | 1 | 1 | 1 | 0 | 0x020584, 0x0205B4 |

At start-up the state comes from `0xBD47`: bits 1 and 0 set -> F; bit 1 set, bit 0 clear -> H; bit 1 clear and bit 3
set -> D; otherwise I.

The board has a HEF4052BT dual 4-channel analog mux, and the two 2-bit selector pairs with 0x70 bit 4 as an enable fit
two such muxes switching the video source. Not proven.

### Video source selection, all mechanisms

There is no single "RGB switch". A mode change acts on four things at once:

1. the expander routing above;
2. the TEA6420 (from `0x844C` and the flags);
3. TDA8376 registers 0x00 and 0x01 (mode and standard);
4. the OSD chip: `0x029396(state 0..0xC)` maps the request through the byte table 0x12CE0
   (`00 00 06 00 01 02 03 04 05 00 00 00 00 08 09 0A`), reads a 4-byte record from 0x12D76 (values for 0xBD46,
   0x8446, 0x8455, 0xFD43), runs one of nine display routines (`JMPI` at 0x02941A), and `0x029554` writes the
   per-state MEGATEXT registers from the table at 0x12D1C:

| Reg | Values for states 0..10 |
|---|---|
| 0x71 | 04 08 08 08 04 04 04 04 04 04 04 |
| 0x72 | 14 1C 18 1C 00 00 14 14 14 10 14 |
| 0x73 | E1 E0 C0 C0 FE C0 E1 E1 E1 E1 E1 |
| 0x74 | 48 27 27 67 48 08 18 48 08 08 48 |
| 0x55 | 0C 0C 08 0C 08 08 0C 0C 0C 08 0C |

These are the MEGATEXT sync-source, display-PLL, black-level and display-clock registers (R113-R116, R85), so the OSD
timing follows the video source. A second loop writes four display-register cells (block 0, row 3, columns 0, 1, 2,
7) per state from flash 0x12F2D, and finally register 0x52 = 0x10, then 4. There is no camera state in these tables:
the camera path does not call 0x029396, so the OSD keeps the profile of the last TV or menu state.

## Bus C

A second software I2C bus, same protocol as bus A:

| Signal | Pin |
|---|---|
| SDA out | P2.10 |
| SDA in | P2.9 |
| SCL out | P2.12 |
| SCL in | P2.11 |
| poll gate (input) | P2.13 |

Routines: START 0x02B034, STOP 0x02B0BE (with recovery 0x02B142), write byte 0x02B3E2 (0 ACK, 2 clock timeout,
5 NACK), read byte 0x02B4B2, transfers 0x02AED6 and 0x02AFC0 (return 6 on an address NACK).

**The slave at 0x92 (write) / 0x93 (read)**, 7-bit address 0x49, exchanges **I-Bus frames** without the final XOR
byte: a read returns `SRC LEN DST CMD data...` (LEN + 1 bytes, the length taken from the second byte, bounded to
1..0x27), with no register address before it.

| Direction | When | What |
|---|---|---|
| Read (0x93) | main loop, only with `0xBD47.1` set, `0xBD47.0` clear and P2.13 low | the frame lands in the I-Bus transmit buffer and is **sent on the I-Bus at once**; 4E / 4F frames to 0xBB or 0x68 also act on the module itself. Sets `0xFD04.2`. Errors count in EEPROM id 0x12 |
| Write (0x92), copies | from `ibus_dispatch`, same mode, only after one read cycle (`0xFD04.2`) | every diagnostic frame, and frames to 0x68, 0x7F, 0xBF, 0xC8, 0xE7, 0xFF, and 0x3B (except BMBT keys while the TV UI is active). Up to 5 tries, errors count in id 0x11 |
| Write (0x92), events | CMD 0x47 | `ED 04 3B 47 02` (over-temperature on), or `ED 04 3B 47 00` and `80 04 FF 11 00` (off) |

In this mode the module never sends the 0x3B frames itself (0x02CD78 returns), and in the other mode it does. The best
fit (guess) is a **companion microcontroller standing in for the navigation computer (0x3B)**, attached over a private
I2C link: it sees the I-Bus traffic a navigation computer would see, and its replies are put on the I-Bus by the TV
module; P2.13 is its "frame ready" line (guess). It is not an ADC (0x49 is in the PCF8591 range, but an ADC does not
return length-prefixed frames), not a second transceiver and not an EEPROM. Who builds it, and whether it is on this
board, is unknown; a logic capture on P2.9-P2.13 in that mode, or the part marking near those pins, would settle it.

## Start-up order on the buses

1. Ports and timers (0x01BE72); expanders 0x70 and 0x72 = 0xFF.
2. Tuner PLL probe; EEPROM settings check (0x02A9E8); TEA6420 initialised and written.
3. 0x845C = 0xC0; expander 0x70 sequenced: bit 0 on, bit 5 off, bits 6 and 7 on; routing state from `0xBD47` (bits
   1 and 0 set: F; bit 1 only: H; bit 1 clear and bit 3 set: D; otherwise I).
4. After the start-up wait loop: TDA8376 defaults loaded and sent (`0x01E592(0)`), TDA mode 0, `0x01E8C8(0)`.

## Other GPIO

P3.1 is a software pulse output (T4/T6, level 0x8434, see [Firmware: timers](/sw11/firmware#timers)); what it drives
is unknown. Diagnostic job 0x1B sub 0x05 reads P2.9, P2.11 and P2.13 (the bus C inputs, not coding straps).
