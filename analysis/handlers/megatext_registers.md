# MEGATEXT display register manual versus the firmware's bus B traffic

Source: `ref/datasheets/MEGATEXT_display_register_control_routines.pdf` (Siemens "MEGATEXT Display Register Control Routines", Ed. 10.94, 87 pages; module MTXD, 8051 assembler API). Chip on the board: SDA 5273-2P, bus B = its M3L mode (`sda5273_datasheet.md`). Firmware evidence: `full.asm`, `dump-1.bin`, `osd_format.md`, `hardware_layer.md` section 2. "Fact" = read from the manual, the listing or the dump. "Guess" = my interpretation.

> **Superseded in part (2026-12-08).** The full manual set is now in `ref/megatext/`. Register names, command numbers, the display-word bit tables and the CLUT map are in `megatext_manuals.md`; where that file differs from the guesses below, it is right. In particular: commands 0x29 / 0x2F / 0x36 / 0x01 / 0x20 are teletext commands (not cursor or page-number drawing), register 0x22 is FIND_CONTROL of MOVE_MEMORY_SEG, and the colour byte has foreground in bits 6-4 and background in bits 3-1.

## 0. What the manual does and does not contain (read first)

Facts, checked page by page (text and rendered pages):

- It contains: the address formats (section 1.3, with exact bit layouts), the list of display words with the **names and number of bits** of every field, parameter ranges of the helper routines, the CLUT structure (3.15), cursor mode / format codes, graphic zoom codes, and the row attribute register split.
- It does **not** contain: the bit positions of the fields inside the 5-byte words (the "Display Register Bits" lists are bare name lists, no bit table or drawing), the M3L register numbers, or the MEGATEXT command numbers. It points to other documents for these: [1] "SDA 5273 M3L-Bus Registers Programmer's Reference", [2] "SDA 5273 MCI Description", [6] MTXBASIC, [7] "Command Interface Control Routines", and `MEGATEXT.INC` (register addresses and command numbers). None of them is in the repo.
- So a bit-level software model of the words cannot be written from this manual alone. Section 2 gives everything that is exact (field names and widths, byte count); the bit positions are marked unknown. The only bit placements I can offer come from firmware data (section 7) and are guesses.

What the manual does settle for the firmware: the **memory map and the 3-byte address format** (section 1), which explains every `A1 A2 A3` triple the firmware sends and every register triple 0x08-0x0A, 0x0B-0x0D, 0x10-0x12.

## 1. Memory map and address formats (manual 1.3, facts)

MEGATEXT addresses 24 KB of internal RAM and up to 2 MB external DRAM. Bytes are sent most significant first.

**Internal RAM, MEGATEXT format (3 bytes):**

```
byte 0:  0 0 0 0 BY5 BY4 BY3 BY2
byte 1:  BY1 BY0 0 BL1 BL0 R4 R3 R2
byte 2:  R1 R0 C5 C4 C3 C2 C1 C0
```

BYn = byte position 0-5, **exactly one** BY bit set (one-hot); BL = block 0-3; R = row 0-25; C = column 0-39 (6-bit field).

**External DRAM, MEGATEXT format:**

```
byte 0:  1 0 B10 B9 B8 B7 B6 B5
byte 1:  B4 B3 B2 B1 B0 R4 R3 R2
byte 2:  R1 R0 C5 C4 C3 C2 C1 C0
```

B = chapter number (11 bits, 0-2047), R = row 0-25, C = column 0-39. The "user formats" (block/row/column in three bytes, chapter 0-511) are only the C-API convenience form and are never sent.

Consequences (facts from the format, each verified against the firmware in section 3):

- Internal RAM = 4 blocks x 6 byte positions x (25 x 40 + 24) cells. 24 cells x 24 = exactly 24 KB: row 25 has only 24 columns ("if row number is 25, only columns 0-23 are allowed", 3.2.2). A display word is 5 bytes (positions 0-4); position 5 exists in the memory map (the row attribute register is 6 bytes).
- Chapter = 32 rows x 64 columns address space = 2 KB, **one byte position per chapter**. A text page in external DRAM therefore occupies 5 consecutive chapters (one per byte of the display word).
- Row stride in the address is 64 columns, the visible width is 40.
- Pages in internal RAM that the display can show: only block 2 or block 3 (`SET_ISDA_BLOCK_2` / `SET_ISDA_BLOCK_3`, PPW bit BES, 3.5.5-3.5.6). The ISDA is the "inner screen display area"; OSDA is the outer one; row 31 addresses the OSDA and "held rows" in the row attribute register.

## 2. Display words and registers (manual section 3)

Every word is read and written as 5 bytes (position 0 first) with `GET_x` / `SET_x`, or one byte by `GET_x_BYTE` / `SET_x_BYTE` (position 0-4). The manual also says the display words (including the "inner screen display/mask registers" and outer screen area) are reachable with `GET_DISPLAY_WORD` / `SET_DISPLAY_WORD` at a (block, row, column) address, so these registers are cells of the display memory (fact, 3.1.1 note). Field widths below come from the bit-name ranges; the position of each field is not given.

| Word (routine group) | Fields and widths (fact: names; meaning column = manual text where it gives one, otherwise guess) |
|---|---|
| Character display word CDW (3.1), also the "display word" format of all words below | B0-B8 9 bits character code; US, UH, DH, DW, CO, TRB, TRF, BX 1 bit each; BC0-BC4 5 bits; FC0-FC4 5 bits; F0-F3 4 bits; IC 1; DD0-DD4 5 bits; DM0-DM1 2 bits; UC 1. Total 9+8+5+5+4+1+5+2+1 = **40 bits = 5 bytes**. Names are the same, prefixed, in TDW (T..), BOXDW0/1 (B0../B1..), ISDW0/1 (I0../I1..), OSDW (O..). Guess: BC/FC = background/foreground colour (5 bits = 2 bit CLUT + 3 bit colour, section 7), DH/DW = double height/width, CO = conceal, TRB/TRF = transparent background/foreground, BX = box, IC = ?, F = flash/font, DD/DM = DRCS or display mode |
| Page cursor position word PCPW (3.2) | PCPWR (row 0-25), PCPWC (column 0-39, 0-23 in row 25). "The page cursor is always located in the ISDA." |
| Sync delay word SDW (3.3) | SDWC, SDWL, SDWR (column, line, row delay), LLC, FLC |
| Display position word DPW (3.4) | DPWC column 0-63 (6 bits), DPWL line 0-15 (4 bits, TV lines offset to the row), DPWR row 0-31 (5 bits); DWD, DSC, DHD, SAS, LNCL, LNSA. SAS selects screen attribute set 0 or 1 (`SET_SCREEN_ATTR_0/1`: BOXMR0/BOXDW0/ISMR0/ISDW0 versus the `1` set) |
| Page position word PPW (3.5) | SOH, SOV, SRM0-1, **BES** (selects internal block 2 or 3 for the ISDA), HR0, HR1, HR23, HR24, DHP, PLCC0-1, PCHC0-1, DWP, PLSC0-1 |
| Graphic position word GPW (3.6) | GPWC column 0-63, GPWL line 0-15, GPWR row 0-31; GRZF0-3 zoom factors (GRZF0-1 horizontal, GRZF2-3 vertical; code 0/1/2 = x1/x2/x4); GRSX0-1, GRSY0-2, GRSZ0-1, GRM0-1, GRSP |
| Display cursor position word DCPW (3.7) | DCPWR row 0-31, DCPWL line 0-15, DCPWC column 0-63, DCPWP pixel 0-15; CM0-1 cursor mode (0 foreground to background, 1 foreground to next CLUT, 2 exchange foreground/background); CF0-1 format (block / underline); CS steady/flash; PCON page cursor on/off; DCON display cursor on/off; PCF0-3 pixel cursor format (0 arrow right, 1 arrow to home, 2 arrow down, 3 frame around a character, 4 off) |
| Termination display word TDW (3.8) | CDW field set (T..); `TDD0-4`, `TDM0-1`, `TUC` as in CDW |
| Box mask register 0/1 BOXMR (3.9) | CDW field set with suffix M (B0B0M-B0B8M, B0USM ... B0UCM): a mask of which bits of the box display word apply |
| Box display word 0/1 BOXDW (3.10) | CDW field set (B0.., B1..) |
| Inner screen mask register 0/1 ISMR (3.11) | CDW field set with suffix M. ISMR1 has 3-bit colour fields (I1BC0M-I1BC2M, I1FC0M-I1FC2M) instead of 5 bits (fact from the name ranges) |
| Inner screen display word 0/1 ISDW (3.12) | CDW field set (I0.., I1..); ISDW1 has 5-bit colour fields in the names list of 3.12.7 |
| Outer screen mask / display word OSMR, OSDW (3.13-3.14) | CDW field set (O.., with M for the mask) |
| Row attribute register RATT (3.16) | 6 bytes per row (row 0-25 ISDA, 31 OSDA and held rows). Bits 0-7 row format register (RLSC0-1, RLCC0-1, RCHC0-1, USF ...), bits 8-23 row data register, bits 24-39 row mask register (RCHM, RUSM, RUHM, RDHM, RDWM, RCOM, RTRBM, RTRFM, RBXM, RICM, RFLM ...), bits 40-44 screen background colour (RBC0-RBC4), bits 45-47 cursor colour (CC0-CC2). Data-register fields: RUS, RCO, RTRB, RTRF, RBX, RIC, RFL0-3 |
| Colour lookup tables CLUT (3.15) | 8 CLUTs (0-7) of 8 colours (vector 0-7); CLUT 0 and 1 hard-wired; 0-3 standard, 4-7 user; `SET_CLUT_COLOR` takes CLUT 2-7, vector 0-7, R, G, B each 0-15 (4 bits, 4096 colours, 64 on screen) |

Scope note: the field **bit positions** inside the 5 bytes are in [1]/[5]/[6], not here.

## 3. Firmware address forms are the manual's two formats (new, facts)

Checked by bit arithmetic against `osd_format.md` 3.2 and the code (0x03D95E, 0x02857C, 0x027018/0x027100/0x0271BE, 0x028C0E).

| osd_format.md | Manual meaning |
|---|---|
| Form L, `X = 0x8960 + 0x28*page + 8*plane`, `A1 = X>>8`, `A2 = (X&0xFF) \| y>>2`, `A3 = (y&3)<<6 \| x` | **External DRAM format.** A1 top bits = 10; `0x8960` = chapter 300 (`(0x8960 & 0x3FFF) >> 3`). **Chapter = 300 + 5*page + plane**; 0x28 = 5 planes x 8 (8 = one chapter in the B4..B0 field). So a firmware "page" = 5 chapters, "plane" = byte position of the display word. y = R4..R0, x = C5..C0. Highest page seen (0xFA) -> chapter 1550, inside the 2048 chapters |
| Form P, `sel = 1<<plane`, `A1 = sel>>2`, `A2 = (sel&3)<<6 \| (field&7)<<3 \| y>>2`, `A3` as above | **Internal RAM format.** `sel` = BY5..BY0 one-hot (bit exactly as in the manual), **field = block number BL1 BL0** (bit 5 of byte 1 must be 0, so fields 0-3 only), y = row, x = column. Planes 0-5 = byte positions 0-5 |
| "visible window = form P field 2" (guess) | **Confirmed in kind:** field 2 = internal block 2, which `SET_ISDA_BLOCK_2` displays. The text writers' mirror writes (`A1=0, A2=(A2&7)\|0x50`, plane 0; `\|0x90`, plane 1) are block 2, byte positions 0 and 1. Whether block 2 or 3 is shown depends on PPW.BES, which the firmware never reads back |
| Colour byte write at "A2 + 0x10" (0x03E11C) | Chapter + 2 = **byte position 2** (carry into A1 when A2 >= 0xF0, seen in 0x03E11C) |
| Control cell `(field 0, y 6, x 0x10, plane 0)` | Internal block 0, row 6, column 16, byte position 0 |
| 0x10 in A1 of display-list lines | **Not in the manual's format** (bits 7-4 of byte 0 must be 0 for internal, `10` in 7-6 for external). Only 0x028902 sends it raw (0x02857C replaces A1). Unexplained: probably a flag of the M3L write command (guess: auto-increment or write mode) |
| 1000-cell lines, 40 cells per row, 5th line plus "extra row 25 with 24 cells" | Matches the memory map: 25 x 40 + 24 = 1024 cells per byte position. **The row-25 line is a separate line at y=25, x=0 (fact in the data), 24 cells = the 24 columns of row 25 (fact, 3.2.2)** |

Contradiction with `osd_format.md` 7.2 (item 2): it said the simplest model is "wrap at column 40", and "if the chip really increments the 24-bit value by one, rows would be 64 cells apart and the 1000-cell lines would not look like 25 rows of 40". The manual confirms the row stride in the address is 64 (R is above C5..C0) and the data confirms that one frame carries 25 x 40 contiguous cells with no gap. So **the chip's auto-increment must skip columns 40-63 of each row** (wrap to the next row at column 40). The manual does not describe the write pointer, so this stays a (strongly supported) guess. A simulator should use `(row, col)` addressing with wrap at 40, and rows 0-24, and row 25 (24 cols) as a separate line.

Also note, for the same simulator: external pages are 5 chapters (positions 0-4 only, no position 5), internal blocks have 6 positions. The firmware's 6-plane lines in the display lists (planes 0-5) are internal-RAM writes (form P) only.

## 4. Command interface registers, mapped as far as the manual allows

The registers the firmware writes with 0x0278D6 and the command pair 0x24/0x25 are the **M3L-register / command interface** of [1]/[2]/[7]; their numbers are not in this manual. What the manual adds is the type of every operand:

| Reg | Seen | Type, proven by the address formats (fact unless marked) |
|---|---|---|
| 0x08-0x0A | source address | **3-byte MEGATEXT address, internal or external format** (manual 1.3). All values decode (section 6). Fact for the format, guess for "source" |
| 0x0B-0x0D | end address | **3-byte address of the last cell**, only R and C used: all copy/fill uses end on column 39 (`0x27`, `0xA7`, `0xE7` in byte 2) with row from `((byte1&7)<<2) \| (byte2>>6)`: row 3, 13 (col 32 only in the clear in 0x027FC0), 22, 23, 24. Fact for the decode, guess for "end" |
| 0x10-0x12 | destination address | 3-byte address, same formats. Destination block/chapter differs from the source in the copies (section 6). In the 0x2F command they hold column (0x10), row (0x11), 0 (0x12) - not an address (section 6, item 8) |
| 0x13 | 0 | unknown |
| 0x14, 0x15 | 0xFF/0x00 and 0x00/0x20/0x44/0xDC | Guess: 0x14 = byte mask, 0x15 = fill byte. Data: with 0x14 = 0xFF (pure copies) 0x15 = 0; with 0x14 = 0 and 0x15 = 0x20 the plane-0 area is blanked; with 0x14 = 0, 0x15 = 0 plane 1 is cleared. Model `dst = (src & 0x14) \| (0x15 & ~0x14)` fits every use (0x44, 0xDC are not covered: they accompany other commands) |
| 0x18-0x1A | 0 | only 0x029C8C; unknown (a 3-byte address or a word that is cleared) |
| 0x22 | 0x88, 0x08, 0x00 | mode: 0x88 with the blank/clear in 0x027FC0, 0x08 with the fill-to-end in 0x02A16C, 0x00 with pure copies (fact for the correlation). Guess: bit 3 = fill (use 0x15), bit 7 = a second operand/extended mode |
| 0x23 (read 1), 0x20 (read 2) | results after commands 0x29 / 0x20 | status/result bytes |
| 0x24 / 0x25 | busy / command | unchanged from `osd_format.md` 4.3 |
| 0x00-0x7D direct (0x026D5C) | tables 0x12CF0, 0x12D1C, 0x12DAE | M3L configuration registers; see section 5 |

Command 0x11 is a **block operation between two MEGATEXT addresses** (copy, or fill when 0x14 = 0). This is now much better supported than "guess": the three triples are valid addresses of both formats and the same command is used for ext-to-internal, ext-to-ext (`0x02885E`), so the opcode number itself is not in the manual (guess: 0x11 = move/fill, the other numbers unknown).

## 5. Direct register writes (0x026D5C) and the datasheet

The register numbers are decimal in the data sheet (`R83`); the firmware's hex numbers are the same registers.

| Firmware | Datasheet / manual | Status |
|---|---|---|
| 0x53 (R83), values 0xB0 in table 0x12DAE, then 0x80 or RAM 0xC4EE (0x029554 area, 0x012DA2 record) | Data sheet `SDA5273.pdf` p.14: "R83: RGB-GAIN (4:0)" and "RGB-LEVL (2:0)" (RGB output amplitude and DC offset). 0xB0 = `101 10000`: if LEVL is bits 7-5 and GAIN bits 4-0, LEVL = 5, GAIN = 0x10; 0x80 = LEVL 4, GAIN 0 | **Fact:** reg 0x53 is the RGB level/gain register (number match, plausible values). The bit order inside is a guess (the data sheet lists (4:0) and (2:0) only). 0xC4EE is therefore an OSD brightness/contrast-type setting (guess) |
| 0x52 = 0x10 then 0x04 (0x029554 end) | R82, unknown | a pulse (set bit 4, then 0x04) |
| 0x71-0x74, 0x55 per mode, table 0x12D1C (11 modes) | R113-R116, R85 | mode (TV standard class) dependent sync/timing; 0x74 goes through 0x028516 (writes the handshake cell) instead of a register write (fact) |
| Triples 0x7B-0x7D = `80 28 00`, 0x03-0x05 = `80 20 00`, 0x28-0x2A = `80 30 00`, 0x40-0x42 = `88 70 00`, 0x48-0x4A = `87 30 00` (table 0x12CF0) | **Valid external-DRAM addresses** (top bits `10`): chapters 5, 4, 6, 270, 230 at row 0, column 0 | Fact for the decode. Guess: base chapters of DRAM regions (acquisition, page table, display memory); chapter 300 is the firmware's page base (0x8960) |
| 0x29, 0x2A, 0x2C, 0x2D, 0x41/0x42, 0x44, 0x45, 0x49/0x4A, 0x4C, 0x4D | `28=80 29=30 2A=00` etc. in the same table | the second bytes (0x30, 0x70, 0x13, 0xE8, 0xDC) look like address or length parts; not decodable |

Cells written by table (0x029554, second loop, `0x12F2D`, record = `field, row, col, 11 x 6 bytes` for the 11 modes; planes 0-5 of one cell get the 6 bytes): block 0, **row 3, columns 0, 1, 2, 7** (entries like `00 78 00 01 00 00`, `00 12 00 19 00 00`, `00 09 00 00 00 00`, `00 7E A0 00 00 20` ...), and from 0x0279F0: block 0 row 6 col 0x1F = 0x40; row 0 col 0x1F plane 0 = 0xFF, plane 1 = 1. Reading (guess): these are the display register words of section 2 stored as memory cells (the manual says so), indexed by TV standard; byte positions 0-4 = the 5 bytes of the word. Which word is at which column cannot be derived without the bit tables. This also explains why 0x028516 uses the handshake cell (block 0 row 6 col 16).

## 6. The ten init register blocks, re-decoded

Notation: `blkN/pos P/rR cC` = internal block, byte position, row, column. `extChX pgN pos P` = external chapter X = 300 + 5*page + position. All decodes are with the manual formats; "meaning" is a guess when stated.

| # | Function | Registers written | Decode | Effect (guess) |
|---|---|---|---|---|
| 1 | 0x027FC0 (called from 0x022780 after 0x009DA4; returns via 0x00817C) | twice: 0x08-0x0A = `00 50 00`, 0x0B-0x0D = `00 03 60`, 0x10-0x12 = `00 50 00` / `00 90 00`, 0x14 = 0, 0x15 = 0x20 / 0x00, 0x22 = 0x88, then cmd 0x11 | start blk2/pos0 r0 c0; end r13 c32; dest blk2 pos0 (first) and blk2 pos1 (second) | **Clears the top of the displayed block 2**: character byte <- 0x20 (space), byte 1 <- 0 over rows 0-13 (to column 32 of row 13). No screen mode, colour, cursor or box setting |
| 2 | 0x028C0E (R8 = page; 24 callers incl. 0x027938) | per plane (order 4,0,2,3,1,5 from table 0x130CE = `04 00 02 03 01 05`): copy A: src `ext(0x8960+0x28*page+8*pl)` row 8 col 0, end `00 05 E7` = r23 c39, dest `table(0x12E76) / (table(0x12E7C)\|2) / 00`; copy B: src row 2, end `00 00 E7` = r3 c39, dest same with row 2; 0x14 = 0xFF, 0x15 = 0, 0x22 = 0; cmd 0x11 each | tables 0x12E76 = `00 00 01 02 04 08`, 0x12E7C = `40 80 00 00 00 00` give BY0..BY5 and **block 0** (not block 2) | Copies rows 8-23 and rows 2-3 of an external page into **internal block 0**, all 6 byte positions. Not displayable per manual (only blocks 2/3 are): block 0 also holds the register cells of section 5. Earlier notes called this the visible-window copy; that is **corrected: block 0** |
| 3 | 0x028AEE (R8 = page, R9 = block, R10 = last plane index) | same plane order; src row 0, end `00 05 A7` = r22 c39 (rows 0-22), dest `table \| (R9 << 3)` row 0, 0x14 = 0xFF, 0x15 = 0; cmd 0x11 per plane | `R9 << 3` fills BL1 BL0: R9 = **block number** (call 0x028AD0 uses R9 = 2, R10 = 4, the next uses R10 = 5) | Copies rows 0-22 of an external page into internal block R9 (block 2 = shown) for planes 0-4 (R10 = 4) or 0-5 (R10 = 5) |
| 4 | 0x02885E (R8 = page) | 0x08-0x0A = `8A 78 00`, 0x0B-0x0D = `00 05 A7`, 0x10-0x12 = ext address of page R8 byte 0 (`hi/lo of 0x8960+0x28*R8`, 0), 0x14 = 0xFF, 0x15 = 0, 0x22 = 0; cmd 0x11 | `8A 78` = chapter 335 = **page 7 pos 0**; end r22 c39 | **External to external**: saves page 7's character plane (rows 0-22) into page R8 (page store). Fact for the decode |
| 5 | 0x028DC2 | 5 times (planes 0-4): 0x14 = 0xFF, 0x15 = 0, 0x22 = 0, 0x08-0x0A = `8A / {7D,85,8D,95,9D} / C0` (table 0x12F28), 0x0B-0x0D = `00 06 27` (r24 c39), 0x10-0x12 = `{00,00,01,02,04} / {55,95,15,15,15} / C0` (tables 0x12F23, 0x12F1E); cmd 0x11 | src = chapters 335..339 = page 7 pos 0-4 row 23 c0; dest blk2 pos 0-4 row 23 c0 | Copies **rows 23-24 of page 7** (the two bottom rows, the status area) into displayed block 2. Fact for the decode, used as the "refresh status rows" step by the screen records |
| 6 | 0x02A16C (R8:R9 = far record pointer) | 0x08-0x0A = 0x10-0x12 = address built from the record (`byte3&0x3F` column, `byte2` row bits, `word0&7` block or bit 15 = external with chapter low bits, `byte4` = plane -> BY bits), 0x0B-0x0D = `00 06 27`, 0x14 = 0, 0x15 = `byte[0x30]` of the record, 0x22 = 8; cmd 0x11 | same address for source and destination, end r24 c39, mask 0 | **Fills a plane from a given cell to the end of the page with a record-supplied byte** (blank or colour). Callers: 0x020C4E, 0x022814, 0x029F16 etc. Which record values occur is in the screen records, not decoded |
| 7 | 0x0299FA (R8 = value from 0x84AA, 100 at start-up) | calls 0x02989C, 0x00992C; 0x0C = 0, 0x10 = [0x8471], 0x11 = [0x8479], 0x12-0x14 = 0; cmd 0x29; read reg 0x23 (1 byte, must be 1), second try; then reads reg 0x20 (2 bytes, at 0x0888B/0x0888C = RAM 0xC88B/0xC88C); writes digit characters (`0x30 + d`) into block 0 row 6 and block 2 row 1, columns 0-3 (0x7100 calls); finally 0x029C8C(1, x, y) from the two bytes read | 0x00998C: `v = (R8 - 75) mod 800`; `[0x8471] = v / 100` (0-7, 8 -> 0), `[0x8479] = BCD(v mod 100)` | A number request: hundreds digit 0-7 (0 <-> 8) plus two BCD digits is exactly the teletext **magazine + page number**, command 0x29 waits for the result (status 1 = found), 0x20 returns 2 bytes (position?) that place the cursor. **Guess**, but fits the manual's "page request (PRQ)" vocabulary; the offset -75 does not fit a plain page number and is unexplained |
| 8 | 0x029C8C (R8 = mode, R9 = x, R10 = y) | mode 1: 0x08-0x0D = `27 0C 20 7F 20 7F`, 0x10 = x, 0x11 = y, 0x12 = 0, 0x18-0x1A = 0, 0x13 = 0, 0x14 = 0, 0x15 = 0x44; cmd 0x2F. Mode 0: 0x08 = 0x09 = 0; cmd 0x2F | `27 0C 20 ...` are **not** addresses (byte 0 = 0x27 has several upper bits) | Matches the manual's display-cursor position word (row, column, then format bits): x/y go to 0x10/0x11. 0x15 = 0x44 could contain PCF = 4 (**pixel cursor off**, manual 3.7.16) in one nibble; guess. Mode 0 switches the cursor setup off |
| 9 | 0x02989C (R8 = value) | cmd 0x36 with 0x0C = 0xD8; digits via 0x00998C; 0x09 = [0x8471], 0x0A = [0x8479], 0x0C = 0x51, 0x14 = 0, 0x15 = 0xDC, cmd 0x01; then 0x08 = 4, 0x09 = 0x18, 0x0A = 0, 0x0C = 0, cmd 0x20 | the second block's `04 18 00` is not an address of either format | A command sequence around the same number as in 7 (cmd 0x01 = send the number, cmd 0x20 = read back, cmd 0x36 = ?). No screen mode/colour/box information |
| 10 | 0x0297B2 (start-up) | 0x029C8C(0,0,0) cursor off; 0x029D6C(0) (0x0C = 0xE4, 0x0D = 0, cmd 0x00); tables 0x027A76 (0x012CF0: regs 0x7B.., 0x03.., 0x28.., 0x40.., 0x48..); cmds 7, 8, 9; eight cmds 0x17 with 0x08 = 0x80..0x87; 0x0B = 0x0C = 0, 0x10 = 7, 0x11 = 0xFF, 0x12-0x14 = 0, cmd 0x32; cmd 6; 0x029D6C(1) (0x0D = 5); 0x84AA = 100, 0x02989C(100); then a delayed call | `0x80 | i` for i = 0..7: eight items of 8 | initialises the DRAM region pointers (section 5), runs eight 8-step loads (guess: colour vectors 0-7 of one CLUT, because `SET_CLUT_COLOR` has vector 0-7, but no R/G/B operands are written: **not a CLUT write as far as I can see**), switches the cursor off, requests page 100 |

Screen mode, colours, box and position: none of the ten blocks writes a display position, box or colour operand that can be read with the manual (those are inside words 0x15/0x0C, unknown) except through the cell tables of section 5 (`0x029554`, `0x0279F0`), which target the position/sync words in block 0. The block-copy and fill blocks (1-6) are fully decoded; the page-number, cursor and start-up blocks (7-10) are only partly.

## 7. Colours

Facts: the manual defines 8 CLUTs x 8 colours with 4-bit R, G, B each (4096 colours, 64 at a time); CLUT 0-1 hard-wired, 2-3 standard (programmable with `SET_CLUT_COLOR`), 4-7 user; BC/FC colour fields are 5 bits (BC0-BC4, FC0-FC4), cursor colour 3 bits (CC0-CC2), screen background colour 5 bits in RATT. 5 bits address 32 colours = 4 CLUTs x 8, so the plain text colour reaches CLUT 0-3. The manual does not give the RGB values of the hard-wired CLUTs nor the field positions.

Firmware data (facts from the dump): **byte position 2** = `0b0 BBB FFF 0`: bg bits 6-4, fg bits 3-1 (3 bits each); bits 7 and 0 are 0 in all text uses (0x01/0x80 occur only beside graphic-like data). **Byte position 3** has only its upper nibble used in text cells: values 0x00, 0x20, 0x80, 0xA0, 0xB0, 0xE0, 0xF0. Pair statistics over the 36 text blocks (all except 0x004884, 33,823 cells with a byte 3):

| Byte 2 / byte 3 | n | bg colour / fg colour | CLUT bits (guess, below) |
|---|---|---|---|
| 0x6E / 0xA0 | 20,032 | cyan / white | bg 2, fg 2 |
| 0x1E / 0xA0 | 2,447 | red / white | 2, 2 |
| 0x46 / 0xB0 | 2,192 | blue / yellow | 2, 3 |
| 0x20 / 0xA0 | 1,988 | green / black | 2, 2 |
| 0x7E / 0x20 | 1,954 | white / white | 0, 2 |
| 0x70 / 0x00 | 1,015 | white / black | 0, 0 |
| 0x66 / 0xA0 | 606 | cyan / yellow | 2, 2 |
| 0x16 / 0xA0 | 500 | red / yellow | 2, 2 |
| 0x36 / 0xE0, 0x56 / 0xF0, 0x06 / 0xE0, 0x0E / 0xE0 | 195, 162, 52, 46 | yellow/yellow, magenta/yellow, black/yellow, black/white | 3 and 2/3 |
| 0x7E, 0x3E, 0x6E, 0x2E, 0x5E, 0x1E, 0x4E, 0x0E with 0x20 | 66-194 each | the eight colour bars white-to-black as background, white foreground | bg 0, fg 2 |

Colour codes: 1 = R, 2 = G, 4 = B: 0 black, 1 red, 2 green, 3 yellow, 4 blue, 5 magenta, 6 cyan, 7 white (the standard teletext order; fact that the "RGB-Test" colour bar uses this order, `osd_format.md` 6.2). The bar cells carry byte 3 = 0x20 with the eight backgrounds, which is a colour test of one CLUT.

Guess (supported by the byte-3 statistics: low nibble always 0, high nibble in 2-bit pairs): **byte 3 bits 7-6 = CLUT select (2 bits) for the background colour, bits 5-4 for the foreground**. That makes the colour field = (CLUT 2 bits : colour 3 bits) as in the manual (5 bits). Under this guess: the main menu background is cyan from **CLUT 2**, text white from CLUT 2; the colour bars use **CLUT 0** backgrounds (the hard-wired set, which then must be the 8 primary colours); CLUT 3 supplies yellow/magenta highlights; CLUT 1 is not used in text. The real RGB of CLUT 2 and 3 are set by the firmware only if the 8-step loads (command 0x17) are CLUT writes; I did not find R/G/B operands for them (section 6 item 10). A bench screenshot would settle this.

Updated list of colour bytes written by code (0x03E11C: `byte = (bg&7)<<4 | (fg&7)<<1`, 98 constant call sites, 1 variable; the writer touches byte position 2 only, byte 3 comes from display lists or earlier fills):

| bg / fg | byte | sites |
|---|---|---|
| cyan / white | 0x6E | 36 |
| magenta / white | 0x5E | 19 |
| white / white | 0x7E | 16 |
| blue / yellow | 0x46 | 8 |
| magenta / yellow | 0x56 | 5 |
| black / white | 0x0E | 4 |
| yellow / white | 0x3E | 2 |
| yellow / yellow | 0x36 | 2 |
| black / yellow | 0x06 | 1 |
| green / yellow | 0x26 | 1 |
| green / white | 0x2E | 1 |
| green / black | 0x20 | 1 |
| blue / white | 0x4E | 1 |

(The previous note's `0x1E` red/white appears only in display lists, not in 0x03E11C calls.) These are the numbers before the CLUT guess; do not read "cyan" as the final on-screen colour unless CLUT 2 is the plain set. The separate agent's `osd_colours.md` may have a different constant search; mine scanned up to 14 instructions back from each `CALLS 0x03:0xE11C`.

## 8. Corrections to earlier notes (summary)

1. Form L is external DRAM chapter addressing (chapter 300 + 5*page + byte position); form P is internal RAM (block, byte position, row, column). The unknown "field" is the block number. Fact from the manual.
2. Visible window = internal block 2 (ISDA via PPW.BES), confirmed in kind; block 0 (0x028C0E destination) is not displayable and also holds the register cells (block 0 rows 3 and 6).
3. Registers 0x08-0x0A, 0x0B-0x0D, 0x10-0x12 are 3-byte MEGATEXT addresses (decoded), command 0x11 a block copy/fill between addresses; operands 0x14/0x15/0x22 look like mask/fill/mode.
4. Auto-increment skips columns 40-63 of each row (data + manual row stride 64).
5. Register 0x53 = R83 = RGB gain/level (data sheet).
6. Byte position 5 exists only in internal RAM (RATT is 6 bytes); external pages have 5 chapters.
7. Still unknown: the bit positions of every field, the command numbers, the 0x10 prefix of raw display-list addresses, what commands 0x00, 0x01, 0x06-0x09, 0x17, 0x20, 0x29, 0x2F, 0x32, 0x36 do on the chip, the CLUT RGB values, the real meaning of byte positions 1, 3, 4, 5 in the display lists.
