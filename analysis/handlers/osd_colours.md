> **See also:** `megatext_registers.md` section "Colours" (written in parallel from the MEGATEXT Display Register Control Routines manual). Both agree on the colour byte (background bits 6-4, foreground bits 3-1). That file adds that the high nibble of the next cell byte probably selects a CLUT (0, 2 or 3 used, guess). Neither source gives the CLUT RGB values, so the colour names here stay a guess.

> **Correction (2026-12-08), from the manual set in `ref/megatext/`:** in the colour byte (byte position 2) bits 6-4 are the **foreground** and bits 3-1 the **background** colour; bit 0 is box mode, bit 7 flash. In byte position 3, bits 7-6 select the foreground CLUT and bits 5-4 the background CLUT. Where this file says the opposite, swap them. The CLUT contents and the full cell word are in `megatext_manuals.md`.


# OSD colours: what the firmware writes, and what the SDA 5273-2P data sheet says

Scope: the colour byte (plane 2 of the OSD cell memory), every value the code and the display-list data put there, and what `ref/datasheets/SDA5273.pdf` says about colour. Appendix A records what fills the RAM table at 0xCC0A (screen ids for `0x02BB1A`).

Conventions: FACT = read from `full.asm` or `dump-1.bin` (scripts under /tmp, run with `python3 -I`); GUESS = interpretation. Flash addresses are logical. Related: `osd_format.md` (plane model, section 6.2 and 7.1), `sda5273_datasheet.md`.

## 1. The colour byte

FACT (`0x03E11C`, 98 callers, `osd_format.md` section 3.3): `byte = ((R8 & 7) << 4) | ((R9 & 7) << 1)`. R8 = background, R9 = foreground, R10 = count - 1 (number of cells), R11 = flag. The byte is written to the plane-2 cell at the current cursor address (RAM 0xC484/0xC457/0xC45A, set by `0x03D95E`). Only the low 3 bits of each argument are used.

Resulting layout of a plane-2 cell written by the code:

| Bit | Content | Source |
|---|---|---|
| 7 | never set by `0x03E11C` | FACT |
| 6-4 | background colour 0-7 | FACT |
| 3-1 | foreground colour 0-7 | FACT |
| 0 | never set by `0x03E11C` | FACT |

Bits 7 and 0 do occur in the display-list data (section 4, values such as 0xFF, 0xFC, 0xB1, 0xA6, 0xC0, 0xEF), only in the five non-page blocks (0x00430A, 0x004884, 0x005348, 0x0056E2, 0x0064B8). They are absent from every full-page block. GUESS: attribute bits (flash/conceal/size), not colours; the data sheet gives no register or cell format, so they stay unknown.

### Colour numbers

FACT: the colour-bar line in block 0x004000 (RGB test page, `osd_format.md` section 6.2) steps the background through 7, 3, 6, 2, 5, 1, 4, 0 with foreground 7. GUESS: this is the usual bar order white, yellow, cyan, green, magenta, red, blue, black, which means bit 0 = red, bit 1 = green, bit 2 = blue (the ETSI teletext colour code order, which is also the power-on colour numbering of teletext chips; the data sheet does not state it for this chip).

| Number | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| GUESS name | black | red | green | yellow | blue | magenta | cyan | white |

Caveat (FACT from the data sheet, section 3): the chip has a colour look-up table, "64 from 4096 colors selectable". The firmware never loads a table I could identify (section 5), so the actual RGB values on screen depend on the chip's own power-on table or on a download I did not find. The names above are therefore a naming convention, not a measured colour.

## 2. Colour arguments in the code (`0x03E11C` call sites)

FACT: 98 call sites (`CALLS 0x03:0xE11C`). A backwards scan (up to 14 instructions in the same basic block) found constant R8 and R9 at 87 of them; 11 sites take R8 and/or R9 from a variable (listed below).

The constant arguments are not 0-7 but 0x02, 0x13-0x18 and 0x1B-0x1D; the writer masks them to 3 bits, so pairs fold together (0x14 and 0x1C both give 4, 0x15 and 0x1D give 5, 0x13 and 0x1B give 3). GUESS: the firmware has a colour-id list (0x10 + n) whose entries beyond 8 were meant to differ (for example a bright variant); on this chip revision the extra bits are dropped.

| R8 (bg arg) | R9 (fg arg) | Byte | bg / fg (GUESS names) | Sites | Example call sites (function: call address) |
|---|---|---|---|---|---|
| 0x16 | 0x17 | 0x6E | cyan / white | 36 | 02E296: 02E446; 02E81A: 02E890; 030DCA: 030FB0; 030FD4: 030FF8, 03102E; 0344C4: 034574 |
| 0x15 | 0x17 | 0x5E | magenta / white | 19 | 02E05E: 02E1C2; 02E296: 02E37E; 030DCA: 030ECA; 034178: 0341BE |
| 0x17 | 0x17 | 0x7E | white / white | 14 | 02E5B4: 02E65C; 034178: 0341DA, 0341F8; 03C4C4: 03C514; 03E8CE: 03E8EE |
| 0x1D | 0x1B | 0x56 | magenta / yellow | 5 | 031E82: 032008, 032180; 0321FE: 032336; 03AED6: 03AEFE; 03EA18: 03EBE6 |
| 0x14 | 0x1B | 0x46 | blue / yellow | 4 | 031E82: 03202C, 0321A4; 03AED6: 03AF12; 03EA18: 03EC0A |
| 0x18 | 0x17 | 0x0E | black / white | 4 | 03476A: 034792, 03489E; 03C72C: 03C7AE |
| 0x1C | 0x1B | 0x46 | blue / yellow | 3 | 031E82: 03201A, 032192; 03EA18: 03EBF8 |
| 0x02 | 0x17 | 0x2E | green / white | 1 | 034CC0: 034D3E |
| 0x1C | 0x17 | 0x4E | blue / white | 1 | 03D0A0: 03D1F4 |

Variable sites (FACT, not resolved): 02EFA2 (02EFD2, 02EFF0: bg variable, fg 0x17), 02FAB6 (02FB00, 02FB2E: bg variable, fg 0x1B), 0335A2 (033648, 033700) and 03370E (0337B4): bg variable, fg 0x13, count from a table at page 5 offsets 0x3998 / 0x3C18 (flash 0x17998 / 0x17C18, the table `peripherals.md` calls 0x17980 and up), 03C98C (03CDD2, 03CE02: both variable), 03476A (0349BC, 034A10: arguments set farther back than the scan reaches).

Meaning of the three common combinations (FACT for the code paths, GUESS for the reading):

- **0x6E (cyan bg) and 0x5E (magenta bg)** are used by the menu-list walker 0x02E296. The path for list entries whose flag byte equals 5 (0x02E2DC onward) draws with 0x15 (0x5E, call 0x02E37E); the path for any other non-zero flag (0x02E384 onward) draws with 0x16 (0x6E, call 0x02E446). GUESS: 0x6E = normal entry, 0x5E = the entry with flag 5 (active or highlighted; see Appendix A for the flags).
- **0x7E (white on white)** is used by 0x02E5B4, which "draws unused slots blank" (the call at 0x02E65C), and by 0x03E8CE (call at 0x03E8EE, purpose not read). White on white is invisible if both numbers map to the same colour (GUESS: used as an erase).
- **0x0E (black bg)** and **0x46 / 0x56 (blue or magenta bg, yellow fg)** appear in the editing and scrolling pages (0x03476A, 0x031E82, 0x03EA18): only the addresses are known, not the screen names.

## 3. The firmware's 16-bit view of other colour bytes

FACT: besides the writer above, plane-2 bytes reach the chip as raw data in three ways: display lists (`0x02857C`, `0x028902`), the video-state cell table at flash 0x12F2D, and the text writers 0x03E470, 0x03E592, 0x03E69A (they touch bit 0x10 of the byte they send; `osd_format.md` section 3.3, the plane is not identified there, so I do not count them as colour writers).

The 0x12F2D table (four entries, each: 3-byte cell address `00 03 xx` then eleven 6-byte records, one per video state; byte 2 of a record is plane 2) holds these plane-2 values: entry 0 = 0x00 for all states; entry 1 = 0xE8 at states 2, 5 and 9, else 0; entry 2 = 9, 0xBB, 0xC1, 0xC2, 0xBB, 0xC2, 0, 0x0A, 0xBB, 0xC1, 0xC2; entry 3 = 0x7E at all states except 0x70 at states 4 and 5. FACT for the bytes; GUESS: these four row-3 cells carry per-state attributes (for example 0x70 = white bg, black fg) rather than text colours.

## 4. Colour values in the display-list data

FACT: all 37 blocks parsed (`osd_format.md` section 2); plane 2 = line with plane select 4. 37,180 plane-2 cells in total, 117 distinct values. The five non-page blocks hold most of the rare values; the table below is for the 32 full-page blocks only (5 or 10 lines each, 32,240 cells, 18 distinct values).

| Byte | bg / fg (GUESS names) | Cells | Blocks | Examples (block addresses) |
|---|---|---|---|---|
| 0x6E | cyan / white | 20,120 | 32 | all pages; the dominant page fill (0x004000, 0x0065AE, 0x006774, 0x00687A) |
| 0x1E | red / white | 2,641 | 24 | 0x0070B6, 0x0087A0, 0x0091F4, 0x0077BC |
| 0x7E | white / white | 2,248 | 32 | 0x007AAF (424 cells), 0x009A1F, 0x0097F6 |
| 0x46 | blue / yellow | 2,192 | 23 | 0x0091F4, 0x00843C, 0x007CC2, 0x007328 |
| 0x20 | green / black | 1,988 | 32 | 0x006BA4, 0x004000, 0x0065AE (62 cells each, a row-23/24 strip) |
| 0x70 | white / black | 1,015 | 21 | 0x0089AF, 0x0093BB, 0x006CFC, 0x0070B6 |
| 0x66 | cyan / yellow | 618 | 6 | 0x008DDC (280), 0x007F19, 0x0077BC |
| 0x16 | red / yellow | 500 | 9 | 0x007328, 0x007AAF, 0x007CC2, 0x008207 |
| 0x36 | yellow / yellow | 199 | 2 | 0x0093BB (195), 0x0087A0 |
| 0x56 | magenta / yellow | 162 | 6 | 0x0091F4, 0x007328, 0x007AAF |
| 0x4E | blue / white | 118 | 2 | 0x004000 (88), 0x006BA4 |
| 0x0E | black / white | 112 | 4 | 0x004000, 0x006CFC, 0x0087A0, 0x0091F4 |
| 0x3E | yellow / white | 88 | 1 | 0x004000 (colour bars) |
| 0x2E | green / white | 82 | 3 | 0x004000, 0x0089AF, 0x0093BB |
| 0x5E | magenta / white | 72 | 1 | 0x004000 (colour bars) |
| 0x06 | black / yellow | 52 | 3 | 0x008DDC, 0x0077BC, 0x0093BB |
| 0x60 | cyan / black | 32 | 1 | 0x004000 |
| 0x10 | red / black | 1 | 1 | 0x004000 |

Reading: 0x6E, which is the same byte the menu walker writes for normal entries, covers 62 % of all page cells, so cyan-on-white-text is the base screen. (The names are GUESS; if the chip's default CLUT is the teletext order, the page fill is white text on a cyan background.) The seven bytes 0x7E, 0x3E, 0x6E, 0x2E, 0x5E, 0x1E, 0x4E, 0x0E form the colour-bar line of block 0x004000 (FACT); note that 0x1E and 0x4E-0x0E also occur in many normal pages, so bars and UI share the same palette.

The remaining 99 values come from 0x00430A, 0x004884, 0x005348, 0x0056E2 and 0x0064B8, which are cell-update lists and glyph or bitmap data (`osd_format.md` sections 6.2-6.3). They include bit-7 and bit-0 values. The most frequent: 0x00 (1,605), 0xFF (1,411), 0xFC (788, only in 0x004884), 0x9E (125), 0x64 (125), 0xB1 (112, only in 0x004884). They are not colour pairs in any proven sense, so they are not interpreted.

## 5. What the SDA 5273-2P data sheet says

Source: `ref/datasheets/SDA5273.pdf` (Siemens, 1997-09-01, 30 pages, covers SDA 5273/75 and 5273-2/75-2; text through `pdftotext -layout`). Everything it says about colour (FACT, quoted from the sheet):

- Features: "Analog RGB-output", "64 from 4096 colors selectable", "Parallel display attributes", "Enhanced flash modes", "Dynamically redefinable character set (DRCS, PCS)", "Pixel graphics", "12 x 10 character size", "Fullscreen display (64 x 32 or 80 x 24 character positions)".
- Pins: 44 R, 45 G, 46 B (analog red/green/blue display outputs, P-SDIP-52 numbering), 47 BLAN (open drain blanking: BLAN = 1 displays the MEGATEXT RGB outputs, BLAN = 0 displays the other source), 48 CORQ (open drain contrast reduction: CORQ = 1 off, CORQ = 0 on), 42 RGB-GND.
- RGB outputs (electrical table): output voltage range 0 to 2.2 V, amplitude 1.1 / 1.25 / 1.55 V (min / typ / max) "R83: RGB-GAIN (4:0) = 1FH", DC offset 0.7 / 0.8 / 1.0 V "R83: RGB-LEVL (2:0) = 7", 4-bit DACs, output resistance 270 ohm, 3 dB bandwidth 1 to 10 MHz, RGB voltage proportional to VREF (3 V).
- The sheet therefore names one colour-related register, **R83, with fields RGB-GAIN (5 bits) and RGB-LEVL (3 bits)**. It gives no register map, no colour code table, no CLUT format, no attribute encoding and no description of how the 64-entry palette is addressed.

Not in the sheet (FACT, it is the short form): bit meanings of the plane bytes, which 3-bit number is which colour, how the 64 palette entries are chosen from 4096, and the DRAM page format.

### Cross-check with the firmware (GUESS)

- Register numbers in this firmware are binary hex (0x00-0x7D). If the sheet's "R83" is decimal, it is register **0x53**. The firmware writes 0x53 in two places: the init table at flash 0x012DAE has `53=B0` (`osd_format.md` section 4.2), and the helper 0x026D5C writes 0x53 with 0x00, 0x80 or a RAM value from 0xC4EE (13 callers). 0xB0 would be LEVL = 5, GAIN = 0x10 if LEVL occupies bits 7-5 and GAIN bits 4-0 (the field widths 3 and 5 fit one byte; the bit order is not in the sheet). So the firmware does seem to tune the RGB output level at run time through 0x53; I could not confirm which RAM value 0xC4EE is.
- I found no table in the flash that looks like a 64-entry, 12-bit palette (only the register tables of `osd_format.md` section 4.2 and the start-up tables at 0x36006 / 0x37000 were looked at, not every data byte of the image). The one 8-iteration loop that might load colours, command 0x17 in 0x0297B2 (`reg 0x08 = i | 0x80`, then command 0x17, i = 0..7) sends no data bytes, so it cannot define colours by itself. GUESS: the firmware relies on the chip's built-in table for the eight colours used (3-bit codes), or the chip firmware that the datasheet says is "downloadable" provides it. Still open.
- The firmware's 3-bit bg and fg fields give 8 x 8 combinations out of the sheet's "64 from 4096" palette; GUESS: the 64 palette entries are the 8 foreground x 8 background combinations (or 8 per colour-set), which would make the colour number an index into an 8-entry set selected elsewhere (planes 3-5, see `osd_format.md` section 6.2). Nothing in the sheet supports or refutes this.

## 6. Appendix A: RAM 0xCC0A, the screen id table used by `0x02BB1A`

(Resolved by reading the init tables and the menu code; supplements `helpers.md` section 1.7 and `gapscan_functions.md` caller list.)

FACT: 0xCC0A is a 7-byte table, one screen id per menu row (rows 0-6) of screen 0x0D. Exactly four code locations touch it, all `EXTP #3,#1` with `[R4 + 0x0C0A]`:

| Where | Use |
|---|---|
| 0x02DF5C-0x02DF72 (the only reader, in the handler at RAM table 0xCBE2 slot 3) | `R4 = RAM[0xFCE2]` (cursor row of the current screen, 0-6), `RL5 = CC0A[R4]`, clears `0xFD0A.5` if RL5 == 0x29, then `CALLS 0x02BB1A(RL5)` |
| 0x02DE58 (init entry 0x02DE0E of screen 0x0D) | loop sets slots 0..6 to 0x27 |
| 0x02E458 (inside menu-list walker 0x02E296) | `CC0A[R13] =` low byte of the first word of each shown list record |
| 0x02E5CA (inside 0x02E5B4(from, to)) | sets each unused slot to 0x27 and draws it blank |

Who fills it: not the flash init data. FACT: the start-up record at flash 0x36006 `0x802E, page 3, 0x8BE2` clears RAM 0xCBE2..0xCC10 (47 zero bytes), which zeroes 0xCC0A-0xCC10. The copy records at 0x37000 end before it (0x37432 to 0xCBE2..0xCC01, 0x37458 to 0xCC02..0xCC09; the next starts at 0xCC1C). So the power-on value is `00 00 00 00 00 00 00`. At run time the menu drawer **0x02E670** (7 callers: 02E1C6, 02E75C, 02E7EE, 02E7FA, 02E89A, 02E8C6, 02E8FE) fills it each time the screen is drawn:

- `02E296(list at flash 0x1722A, start row 0)` fills rows 0..3 (list records in order: screen 0x03 flag RAM 0xC536, 0x29 flag 0xC531, 0x1D flag 0xC532, 0x06 flag 0xC53F), then `02E5B4(end, 4)` writes 0x27 into the unused rows up to row 3.
- `02E296(list at flash 0x171F2, start row 4)` fills rows 4..6 (0x08 flag 0xC52F, 0x13 flag 0xC530, 0x06 flag 0xC53E), then `02E5B4(end, 7)` pads to row 6.
- List record = 14 bytes: `+0` screen id (word), `+2` non-zero byte (0 ends the list), `+4` far pointer to a RAM flag byte, `+8` far pointer to a sub-list ending in 0x27. A record whose flag byte is 0 is skipped and does not use a slot (later entries move up); flag 5 takes the 02E2DC draw path, any other non-zero value the 02E384 path (this is the colour choice in section 2).
- The flags are zeroed at boot (records `0x4001, 0x852F/0x8530/0x8531/0x8532/0x8536/0x853B/0x853E/0x853F, 0` at flash 0x37401-0x3742B) and set to 0, 1 or 5 at run time (02DE34/3C, 02E136/42/4E, 02E758, 02E77A, 02E794, 02E7F6, 02E83C/48/4E, 02E896, 02E8C2, 02E8CE; for example 0xC530 = (config 7 & 3 != 0) at 02E734-02E758). 0xC53E and 0xC53F (the two entries for 0x06) are rebalanced by 02E69A-02E6DA so that 0x06 shows in only one of the two groups, whichever is shorter.

Possible table contents: rows 0-3 from {0x03, 0x29, 0x1D, 0x06}, rows 4-6 from {0x08, 0x13, 0x06}, 0x27 in empty rows, 0x00 only before the first draw.

Which screens these ids are: 0x03, 0x06, 0x08, 0x13 have descriptors in the screen list at 0x13906 (flash 0x18576, 0x175A8, 0x192F0, 0x13C74), so `0x02BB1A`'s default path `0x02BBD4` handles them; 0x29 (the TV screen) and 0x1D (frame `3B 05 FF 20 02 0C` plus the menu-state reset 0x03A97E) are `0x02BB1A` special cases; 0x27 has no descriptor (the "empty row" value). Screen 0x0D owns the table: its descriptor is at flash 0x170EE (flag 0xC53C, init 02DE0E, draw 02E670, handler table RAM 0xCBE2, layout 5:0x313C), and the handler table (copied from flash 0x37432) holds 02CBF0 (no-op), 02C1D6, 02DF52 (`0x02BB1A(0x28)`), 02DF5C (the CC0A reader), 02DF80, 02C262, 02DFA2, 02DF78 (`0x02BB1A(0x0A)`).

GUESS: screen 0x0D is the module's main menu with seven selectable rows (two groups, rows 0-3 and 4-6); 02DF5C is the "select" key action (open the screen under the cursor). This also means `0x02BB1A(0x0D)` (13 call sites) is "back to the main menu", not "exit" as `helpers.md` section 1.7 guesses. Correction to `gapscan_functions.md`: 0xFCE2 is the cursor row of the current screen (set from `RAM[0xCBBA + screen id]`), not a "screen class", and the values are recoverable (the ids above), they are not missing from flash.
