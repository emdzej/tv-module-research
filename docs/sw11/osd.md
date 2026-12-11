# OSD and MEGATEXT

The module draws its own menus, the TV status lines, OBC-style screens (consumption, range, auxiliary heating), the
radio, tape, CD and telephone displays and teletext with a **Siemens SDA 5273-2P MEGATEXT** chip, a teletext decoder
with an on-screen display, 24 KB of internal RAM and external page DRAM. The chip is driven over a bit-banged 3-wire
bus ("bus B").

The register names, command numbers and display-word layouts on this page come from the Siemens MEGATEXT manual set
(edition 10.94) mapped onto the firmware; the firmware side is from the listing. Nothing here has been checked on the
bench. Interpretations are marked **(guess)**. Detailed notes:
[`megatext_manuals.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/megatext_manuals.md),
[`megatext_registers.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/megatext_registers.md),
[`osd_format.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/osd_format.md),
[`osd_colours.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/osd_colours.md),
[`sda5273_datasheet.md`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/handlers/sda5273_datasheet.md).

::: warning Colour bit order
Several of the analysis notes give the colour byte as "background in bits 6-4, foreground in bits 3-1". The MEGATEXT
manual has it the other way round, and this page follows the manual: **bits 6-4 = foreground, bits 3-1 =
background**. Where the notes name colours (cyan, magenta...) from the old reading, the names are not used here.
:::

## The chip

From the short-form datasheet: 24 KB on-chip DRAM, a 44,160-bit character ROM, a RISC processor with downloadable
firmware, 64 of 4096 colours, full-screen display (64 x 32 or 80 x 24 positions), DRCS, pixel graphics, and an I2C or
3-wire ("M3L", up to 1 Mbit/s) host interface on the same three pins SDA, SCL, I2CEN (PLCC-68 pins 67, 66, 68). An
external DRAM interface holds the page memory (the "C4400CJ60" 1M x 4 part on the board). RGB outputs are analog
(0-2.2 V, 4-bit DACs); BLAN switches between the MEGATEXT RGB and the other source, CORQ is contrast reduction.

## Bus B: the M3L link

| C165 pin | M3L signal | Role |
|---|---|---|
| P3.9 | SDA | data out, LSB first |
| P3.8 | SDA (read) | data in |
| P3.13 | SCL | clock, idle high |
| P3.7 | I2CEN | frame select: low = frame open |
| P3.15 | SCL read back (guess) | ready input, waited high before each byte; fits the chip's WAIT condition |

P3.8, P3.9 and P3.13 are the C165's SSC pins used as GPIO. There is no acknowledge bit. The firmware's bit-bang loops
are far slower than the datasheet's timing limits.

**Protocol (manual).** The chip-select byte in 3-wire mode is `R/W 1000100`, LSB first: **0x44 = write, 0xC4 =
read**. The next byte is a register subaddress (0-127); data bytes follow. Registers are the bytes of 16 six-byte
words; after each access the subaddress steps to the next byte of the same word and wraps inside it, except at the
data ports, which do not step.

So the firmware's message `[n, 0x44, 0x30, A1, A2, A3, characters...]` writes the three bytes of **ADDRESS_POINTER_0**
(R48-R50); the subaddress then sits on **DATA_PORT_0** (R51) and every further byte is stored at the pointer, which
advances by the rule in PORT_0_CONTROL (R53). That is the whole text-drawing path.

| Routine | Callers | Role |
|---|---|---|
| 0x01E2F2 | 7 | frame begin: wait for P3.15, P3.7 low |
| 0x01E326 | 20 | send byte, LSB first, 8 clocks |
| 0x01E3D0 | 2 | receive byte |
| 0x01E3FE | 7 | frame end: P3.7 high |
| 0x01E42A | 44 | send a message: buffer byte 0 is the count, bytes 1..n are sent in one frame |
| 0x01E45C | 6 | read: frame 1 sends `44, reg`, frame 2 sends `C4` and receives n bytes |

Messages are built in RAM 0xC88A (byte 0 = count, byte 1 = 0x44).

| Builder | Callers | Message |
|---|---|---|
| 0x0278D6 (reg, value) | 147 | `[3, 44, reg, value]`, register write |
| 0x026D5C | 13 | same layout (regs 0x52, 0x53, 0xFF) |
| 0x027718 (cmd) | 21 | `24 = 01`, then `25 = cmd`, then wait: run a command |
| 0x02779E | 29 | read reg 0x24 until bit 0 clears, up to 5000 polls; on timeout it counts EEPROM id 0x1A, saves the checksums and hangs with the watchdog serviced |
| 0x03D95E (page, x, y) | 450-500 | computes the 3-byte cell address only |
| 0x03D9DA (char, flag) | 124 | one character at the current cell |
| 0x03DB78 (string, flag) | 206-221 | a string at the current cell |
| 0x03E11C (a, b, count) | 98 | the colour byte, repeated over count cells |
| 0x03DADE | 23 | set the address, `44 33`, then `C4`: read one cell back |
| 0x027018, 0x027100, 0x0271BE | | write six planes of one cell, write one byte, read bytes (internal-RAM addressing) |
| 0x02857C, 0x028902 | 7, 2 | display-list renderers (below) |

## Registers

The firmware's register numbers are hexadecimal subaddresses; the manual numbers them in decimal.

| Firmware | Manual | Name | Meaning |
|---|---|---|---|
| 0x02-0x05 | R2-R5 | PB_LENGTH, PB_ADR | teletext packet buffer length and address |
| 0x08-0x0D | R8-R13 | MCI0_5 ... MCI0_0 | command parameter word 0 |
| 0x10-0x15 | R16-R21 | MCI1_5 ... MCI1_0 | command parameter word 1 |
| 0x18-0x1D | R24-R29 | MCI2_5 ... MCI2_0 | command parameter word 2 |
| 0x20-0x24 | R32-R36 | MCI3_5 ... MCI3_1 | parameter word 3; **0x23 = error code**, **0x24 = command status**: bit 0 CMD_RUN, bit 1 INTQ_BIT (bit 3 FOUND, bit 4 SEG_END for MOVE_MEMORY_SEG) |
| 0x25 | R37 | MCI_COMMAND | write a command number to run it |
| 0x28-0x2D | R40-R45 | FFP_CHAP, NF_CHAP | free-chapter chain pointer and count (external DRAM) |
| 0x30-0x32, 0x33, 0x35 | R48-R50, R51, R53 | ADDRESS_POINTER_0, DATA_PORT_0, PORT_0_CONTROL | memory port 0. R53: bit 0 column auto-increment off, bit 1 row auto-increment off, bit 2 BI_ADR, bit 3 BRC_INC_ON, bits 4-5 BRC_INC |
| 0x38-0x3D | R56-R61 | ADDRESS_POINTER_1, DATA_PORT_1, PORT_1_CONTROL | memory port 1 |
| 0x40-0x45, 0x48-0x4D | R64-R69, R72-R77 | FFP_P80 / NF_P80, FFP_P40 / NF_P40 | free chains for the page tables |
| 0x51 | R81 | SLICER_CONTROL | teletext data slicer |
| 0x52 | R82 | OUTPUT_PIN_CONTROL | VS / HS pin direction, TCSQ pin signal (bits 2-4), GPO (bits 5-6), CLK output. The firmware's 0x10-then-0x04 pulse switches the TCSQ selection |
| 0x53 | R83 | RGB_CONTROL | bits 0-2 RGB DC level, bits 3-7 RGB gain |
| 0x55 | R85 | DISPLAY_VCO | display clock |
| 0x58-0x5D | R88-R93 | IAT, XAT | internal / external address tables |
| 0x60-0x6D | R96-R109 | | teletext acquisition (DEW lines, framing windows, thresholds, timing) |
| 0x70-0x75 | R112-R117 | SYSTEM_CLOCK_CONTROL, SYNC_SOURCE_SELECTION, DISPLAY_PLL_CONTROL, BLACK_LEVEL_CLAMP, DISPLAY_TIMING, V_DELAY_SETTING | clock and sync; 0x71-0x74 change with the video state |
| 0x78-0x7D | R120-R125 | TOP_COM_BAS, PT_ADR | TOP table and page-table addresses |

The start-up tables at flash 0x12CF0, 0x12D1C and 0x12DAE write these; they have not been read field by field yet.
Table 0x12DAE (29 pairs) begins `73=E1 33=00 60=06 61=16 63=72 70=00 71=00 72=04 75=30 55=0C 53=B0 52=04`; table
0x12CF0 (21 pairs) sets the address triples `7B-7D = 80 28 00`, `03-05 = 80 20 00`, `28-2A = 80 30 00`,
`40-42 = 88 70 00`, `48-4A = 87 30 00`, which decode as external-DRAM chapters 5, 4, 6, 270 and 230 (guess: base
chapters of the DRAM regions).

## Commands

Write the parameters, set CMD_RUN (bit 0 of reg 0x24), write the number to reg 0x25, wait until CMD_RUN reads 0, then
read the results and the error code in reg 0x23.

| Firmware | Decimal | Manual name | What it does | Firmware use |
|---|---|---|---|---|
| 0x00 | 0 | ACQ_CONTROL | teletext / VPS reception and acquisition on or off | 0x029D6C, start-up |
| 0x01 | 1 | ADD_ALL_PAGES | add a request for all pages of a group | 0x02989C |
| 0x07, 0x08, 0x09 | 7-9 | CREATE_FREE_CHAP_CHAIN, CREATE_FREE_P40_CHAIN, CREATE_FREE_P80_CHAIN | build the free-memory chains in the DRAM | 0x0297B2, start-up |
| **0x11** | 17 | **MOVE_MEMORY_SEG** | move, fill or search a byte segment of internal or external memory | every block copy and fill |
| 0x17 | 23 | READ_GROUP | read a page-request group | 0x0297B2, groups 0x80-0x87 |
| 0x20 | 32 | REQUEST_ALL_PAGES | request all pages | 0x02989C |
| 0x29 | 41 | SEARCH_PAGE | find a teletext page in page memory, return its address | 0x0299FA |
| 0x2F | 47 | SERIAL_PARALLEL_CONVERSION | convert a received teletext page into display words in block 2 or 3 | 0x029C8C |
| 0x32 | 50 | WRITE_GROUP | define a page-request group | 0x0297B2 |
| 0x36 | 54 | READ_CLEAR_PAGE_TRACE | read and clear the received-page trace | 0x02989C |
| 0x06 | 6 | | | 0x0297B2, start-up |

### MOVE_MEMORY_SEG parameters

| Reg | Field | Meaning |
|---|---|---|
| 0x08-0x0A | source segment start | address; bit 7 of the first byte = external memory |
| 0x0B-0x0D | source segment end | row and column of the last cell |
| 0x10-0x12 | destination start | same format |
| 0x14 | substitution pattern disable | per bit: 1 = keep the moved bit, 0 = replace with the pattern bit |
| 0x15 | substitution pattern | the fill byte |
| 0x19, 0x1A | find range / pattern and mask | find option |
| 0x22 | FIND_CONTROL | bit 0 find, 1 backwards, 2 range, **3 SUB_EN**, 4 move disable, 5 find stop, 6 binary, **7 WINDOWS** |

The firmware uses three forms: `0x22 = 0x00` plain move; `0x08` move with substitution (with `0x14 = 0` this is a
fill with the byte in 0x15); `0x88` the same on a rectangular window (start = top left, end = bottom right). A segment
is at most 1024 bytes and stays inside one chapter.

## Memory and addresses

**Internal RAM** (manual format, 3 bytes, most significant first):

```
byte 0:  0 0 0 0 BY5 BY4 BY3 BY2
byte 1:  BY1 BY0 0 BL1 BL0 R4 R3 R2
byte 2:  R1 R0 C5 C4 C3 C2 C1 C0
```

BY = byte position 0-5, one-hot; BL = block 0-3; R = row 0-25; C = column 0-39. Internal RAM is 4 blocks x 6 byte
positions x (25 x 40 + 24) cells = 24 KB; row 25 has only 24 columns. Only block 2 or 3 can be displayed (the page
position word's BES bit). Block 0 rows 3 and 6 hold the display-register words as memory cells.

**External DRAM:**

```
byte 0:  1 0 B10 B9 B8 B7 B6 B5
byte 1:  B4 B3 B2 B1 B0 R4 R3 R2
byte 2:  R1 R0 C5 C4 C3 C2 C1 C0
```

B = chapter 0-2047. A chapter is one byte position of a 32 x 64 page (2 KB), so a text page in DRAM is 5 consecutive
chapters.

The firmware uses both:

| Firmware form | Built by | Meaning |
|---|---|---|
| "Page form": `X = 0x8960 + 0x28 * page + 8 * plane`, `A1 = X >> 8`, `A2 = (X & 0xFF) \| (y >> 2)`, `A3 = (y & 3) << 6 \| x` | 0x03D95E, 0x02857C | **external DRAM**: chapter = 300 + 5 * page + plane. 0x8960 is chapter 300; a firmware "page" is 5 chapters, a "plane" is the byte position of the display word. Pages 0 to 0x26 appear, and 0xF4 / 0xFA (chapter 1550 at most) |
| "Plane form": `sel = 1 << plane`, `A1 = sel >> 2`, `A2 = (sel & 3) << 6 \| (block & 7) << 3 \| (y >> 2)`, `A3` as above | 0x027018, 0x027100, 0x0271BE | **internal RAM**: block, byte position, row, column |

The text writers mirror every write to the visible window when the page being drawn equals the current screen
(`0x851F`): `A1 = 0, A2 = (A2 & 7) | 0x50` is internal block 2, byte position 0 (`| 0x90` = byte position 1). The
colour byte is written at "A2 + 0x10", i.e. byte position 2.

The row stride in the address is 64, but one display-list frame carries 25 x 40 contiguous cells with no gap, so the
chip's auto-increment must wrap from column 39 to the next row (guess, strongly supported; the manual does not describe
the write pointer). A software model should use (row, column) addressing with the wrap at 40, rows 0-24, and row 25
(24 columns) as a separate line.

The display-list lines carry 0x10 in the top nibble of A1, which fits neither format. Only the raw renderer 0x028902
sends it (0x02857C replaces A1). Unexplained (guess: a flag of the write command).

## The firmware's block operations

| Routine | What it does (decoded with the address formats) |
|---|---|
| 0x027FC0 | clears the top of displayed block 2: character byte := 0x20, byte 1 := 0, rows 0-13 (window fill, `0x22 = 0x88`) |
| 0x028C0E (page) | copies rows 8-23 and 2-3 of a DRAM page into internal **block 0**, all six byte positions (plane order from 0x130CE: `04 00 02 03 01 05`) |
| 0x028AEE (page, block, last plane) | copies rows 0-22 of a DRAM page into internal block n (block 2 = shown) |
| 0x02885E (page) | DRAM to DRAM: saves page 7's character plane (rows 0-22) into page n |
| 0x028DC2 | copies rows 23-24 of page 7 (the two status rows) into displayed block 2, byte positions 0-4 |
| 0x02A16C (record) | fills one plane from a cell to the end of the page with a record-supplied byte |
| 0x0299FA (value) | teletext page search: `v = (value - 75) mod 800`, hundreds digit to 0x8471, BCD rest to 0x8479, command 0x29, reads the result; the -75 offset is unexplained |
| 0x029C8C (mode, x, y) | command 0x2F, serial-to-parallel conversion of a teletext page |
| 0x02989C (value) | commands 0x36, 0x01, 0x20 around the same page number |
| 0x0297B2 | start-up: conversion off, acquisition set-up, DRAM region pointers, commands 7, 8, 9, eight `READ_GROUP`, `WRITE_GROUP`, command 6, request page 100 |

A control cell in internal block 0, row 6, column 16, byte position 0 acts as a handshake: 0x028516 sets bit 2, writes
it back and polls (about 20000 times) until the chip clears it; 0x02736E / 0x02739A set and clear bit 3 the same way.

## Display words

Every display word is 48 bits; byte position k holds bits 8k-8k+7.

### Character display word (block 2 or 3, rows 0-25, columns 0-39)

Default `20 00 70 00 00 00` (space, white on black).

| Bits | Byte, bits | Name | Function |
|---|---|---|---|
| 0-8 | 0: 0-7, 1: 0 | B0-B8 | character ROM code |
| 9 | 1: 1 | US | underline / separated graphics |
| 10 | 1: 2 | UH | upper half of double height |
| 11 | 1: 3 | DH | double height |
| 12 | 1: 4 | DW | double width |
| 13 | 1: 5 | CO | conceal |
| 14 | 1: 6 | TRB | transparent background |
| 15 | 1: 7 | TRF | transparent foreground |
| 16 | 2: 0 | BX | box mode |
| 17-19 | 2: 1-3 | BC0-BC2 | **background colour** |
| 20-22 | 2: 4-6 | FC0-FC2 | **foreground colour** |
| 23-26 | 2: 7, 3: 0-2 | F0-F3 | flash mode |
| 27 | 3: 3 | IC | inverse colours |
| 28-29 | 3: 4-5 | BC3-BC4 | **background CLUT** |
| 30-31 | 3: 6-7 | FC3-FC4 | **foreground CLUT** |
| 32-36 | 4: 0-4 | DD0-DD4 | multimode bits |
| 37-38 | 4: 5-6 | DM0-DM1 | display mode |
| 39 | 4: 7 | UC | user CLUT select (CLUT 0-3 or 4-7) |

The colour number of a cell is `CLUT * 8 + colour` (0-31, or 32-63 with UC), separately for foreground and
background.

### Display register words (block 0, row 3)

| Column | Word | Column | Word |
|---|---|---|---|
| 0 | SDW sync delay | 8 | BOXMR0 box mask 0 |
| 1 | DPW display position | 9 | BOXDW0 box display word 0 |
| 2 | PPW page position | 10 | ISMR0 inner screen mask 0 |
| 3 | GPW graphic position | 11 | ISDW0 inner screen display word 0 |
| 4 | DCPW display cursor position | 12-15 | BOXMR1, BOXDW1, ISMR1, ISDW1 |
| 5 | TDW termination display word | **16-31** | **CLUT colour words** |
| 6, 7 | OSMR, OSDW outer screen mask / word | | |

Also: PCPW page cursor position at block 0 row 0 column 6; the row attributes RATT at block 0 row 2, columns 0-24 and
31. The firmware writes columns 0, 1, 2 and 7 of row 3 per video state (table 0x12F2D, four entries of 69 bytes: a
3-byte cell address and 11 six-byte records, one per state 0-10), and columns 20-31 from the colour schemes.

## Colours

### Colour look-up tables and the four colour schemes

64 colours in 8 CLUTs of 8. CLUT 0 and 1 are hard-wired (the eight teletext colours); CLUT 2-7 are writable. A colour
word is 12 bits, `b3 b2 b1 b0 g3 g2 g1 g0 r3 r2 r1 r0`, four words per memory word:

| Colours | Column / bits | Colours | Column / bits |
|---|---|---|---|
| 16, 17 | 23 / 23:12, 11:0 | 24, 25 | 21 / 23:12, 11:0 |
| 18, 19, 20, 21 | 20 / 47:36, 35:24, 23:12, 11:0 | 26, 27, 28, 29 | 22 / 47:36 ... 11:0 |
| 22, 23 | 21 / 47:36, 35:24 | 30, 31 | 23 / 47:36, 35:24 |

CLUT 4-5 are in columns 24-27 and CLUT 6-7 in columns 28-31 by the same pattern.

The firmware writes block 0 row 3 **columns 20-31**, exactly the writable CLUTs 2-7, from 30 EEPROM bytes per set
(ids 0x7B-0xF2) plus fixed bytes. So the four "picture profile" sets in the EEPROM are **four OSD colour schemes**
(0x02ADDA, records at flash 0x135EE). The scheme index is `0x843E` (set by diagnostic job 0x1C sub 0x26), or `0x8462`
when the lights are on (`0xFD00.13`, from CMD 0x5B of the light module): a day and a night scheme (guess for the
naming).

Flash defaults (12-bit words; the manual's drawing puts blue in the high nibble):

| Colour | Set 0 | Set 1 | Set 2 | Set 3 |
|---|---|---|---|---|
| 16 | ADF | FEE | BCF | FFF |
| 17 | 5BF | 6CF | 07F | 6CF |
| 18 | 222 | 000 | 222 | 000 |
| 19 | 59C | F75 | 148 | B55 |
| 20 | 000 | 000 | 000 | 000 |
| 21 | 012 | 000 | 012 | 622 |
| 22 | FFF | FFF | FFF | FFF |
| 23 | 59C | F96 | 148 | B55 |
| 24 | 0F0 | 0F0 | 0F0 | 0F0 |
| 25 | FFF | FFF | BCF | FEE |
| 26 | 222 | 611 | 222 | 811 |
| 27 | CDE | FCC | BCF | FFF |
| 28 | 00F | 00F | 00F | 00F |
| 29 | 090 | 090 | 090 | 090 |
| 31 | 224 | 333 | 000 | 333 |
| 48 | 224 | 622 | 224 | 444 |
| 49 | 59C | F96 | 148 | B55 |
| 50 | 9CF | 96F | 48F | 55E |
| 55 | 465 | 46F | 461 | 46B |

Limits: only the EEPROM-supplied bytes are decoded; colour 30, 32-47, 51-54 and 56-63 come from fixed RAM bytes
(start-up data for RAM 0xCA78-0xCABF, not traced). These are flash defaults; a module's EEPROM may differ. Which
nibble is red is taken from the manual's drawing and is not settled by the data: with blue high, set 0's colour 23
(CLUT 2 colour 7, the most used menu background) is a golden brown (204, 153, 85); with red high it is a steel blue
(85, 153, 204). One photo of a known screen settles it. The colour-scheme table has one quirk: its records 23-26
carry ids 0x93, 0x94, 0x95, 0x95 where 0x92-0x95 would be expected (likely a table bug).

### The colour byte

The colour writer 0x03E11C builds byte position 2 as `((a & 7) << 4) | ((b & 7) << 1)`, so with the manual's layout
`a` is the foreground and `b` the background colour (3 bits each); bits 7 (flash) and 0 (box) are never set by it.
Byte position 3 carries the CLUT selects in its upper nibble and comes from the display lists or earlier fills.

The most common pairs in the full-page display lists, decoded with the manual's layout (a fresh decode, not yet checked against a picture on a screen):

| Byte 2 / byte 3 | Cells | Foreground (CLUT : colour) | Background (CLUT : colour) |
|---|---|---|---|
| 0x6E / 0xA0 | 20,032 | 2 : 6 (colour 22) | 2 : 7 (colour 23) |
| 0x1E / 0xA0 | 2,447 | 2 : 1 (colour 17) | 2 : 7 (colour 23) |
| 0x46 / 0xB0 | 2,192 | 2 : 4 (colour 20) | 3 : 3 (colour 27) |
| 0x20 / 0xA0 | 1,988 | 2 : 2 (colour 18) | 2 : 0 (colour 16) |
| 0x7E / 0x20 | 1,954 | 0 : 7 | 2 : 7 (colour 23) |
| 0x70 / 0x00 | 1,015 | 0 : 7 | 0 : 0 (the default white on black) |
| 0x66 / 0xA0 | 606 | 2 : 6 | 2 : 3 |
| 0x16 / 0xA0 | 500 | 2 : 1 | 2 : 3 |

With set 0 that makes the base screen (0x6E / 0xA0, 62 % of all page cells) colour 22 (FFF, white) on colour 23.
The colour arguments the code passes most often to 0x03E11C give the bytes 0x6E (36 sites, the normal menu entry),
0x5E (19, the entry with flag 5, guess: highlighted), 0x7E (16, unused slots drawn blank), then 0x46, 0x56, 0x0E,
0x3E, 0x36 and single sites. The constants are 0x02, 0x13-0x18 and 0x1B-0x1D; only the low three bits are used, so
pairs such as 0x14 / 0x1C fold together.

The "RGB-Test" page (display list 0x004000) steps byte 2 through 0x7E, 0x3E, 0x6E, 0x2E, 0x5E, 0x1E, 0x4E, 0x0E with
byte 3 = 0x20: foreground colours 7, 3, 6, 2, 5, 1, 4, 0 of hard-wired CLUT 0 on a CLUT 2 colour 7 background, the usual colour-bar order white, yellow, cyan,
green, magenta, red, blue, black if bit 0 = red, bit 1 = green, bit 2 = blue (guess for the names). Register 0x53
(RGB gain / level) is written 0xB0 at start-up and later 0x00, 0x80 or the RAM byte 0xC4EE (guess: an OSD brightness
setting); the bit order inside it is not in the datasheet.

## Display lists

Flash 0x004000-0x009C39 holds **37 display-list blocks**, back to back, each followed by a 0x00 pad byte. They are
not bitmaps: each block is a list of address + run-length-coded cell lines.

```
block:    byte 0 = 0x48 (unused), bytes 1-2 = u16 LE total length of the lines, then the lines
line:     u16 LE L = 3 + payload bytes, address bytes A B C, payload (L - 3 bytes)
payload:  byte with bit 7 set: run, count = byte & 0x7F (0x80 alone = 128), next byte repeated
          byte with bit 7 clear: literal, n = byte & 0x7F, then n bytes as they are
```

Address fields read by the renderer: plane select (one-hot) = `((A & 0x0F) << 2) | (B >> 6)`, row =
`((B & 7) << 2) | (C >> 6)`, column = `C & 0x3F`. Every block parses exactly; every line ends on its length. Each line
is one plane of a 40 x 25 page and is sent as one bus B frame `44 30 A1 A2 A3 data...`.

Example, block 0x004000 row 10: `8c ff, 08 'RGB-Test', 8b ff, 89 20` = 12 x 0xFF + 8 literal bytes + 11 x 0xFF + 9 x
0x20 = 40 cells. Rows 12 and 13 hold " LOEWE  " and " LOEWE. ". In plane 0, 0x20 is a blank character; 0xFF fills the
background (meaning not known, guess: transparent).

| Kind | Blocks |
|---|---|
| full page, 5 planes x 1000 cells (22 blocks) | 0x4000, 0x65AE, 0x6774, 0x687A, 0x6986, 0x6BA4, 0x6DCA, 0x6EDA, 0x6FCA, 0x75C2, 0x76C2, 0x79F8, 0x7AAF, 0x7CC2, 0x8207, 0x843C, 0x86AF, 0x87A0, 0x9023, 0x91F4, 0x97F6, 0x9A1F |
| full page + row 25 (24 cells), 10 lines (10 blocks) | 0x6CFC, 0x70B6, 0x7226, 0x7328, 0x77BC, 0x7F19, 0x8106, 0x89AF, 0x8DDC, 0x93BB |
| cell update list, 48 lines | 0x430A (raw renderer) |
| six planes of 1000 / 3692 / 3357 / 1000 / 1000 / 1000 cells, **no reference found** | 0x4884 (lines longer than a plane: guess, a character-set or bitmap download) |
| six planes, 16 rows | 0x5348 |
| 30 lines | 0x56E2 |
| 12 lines | 0x64B8 (raw renderer) |

After the blocks: six 24-byte OBC label records at 0x009C3A ("Limit", "Cons 1", "Cons 2", "Range", "Speed",
"Temp."), a zero record, three records of page-6 pointers, then 0xFF from 0x009D4A.

**Renderers.** `0x02857C(page, block)` (7 callers) replaces the stored address with the page-form address
`0x8960 + 0x28 * page + 8 * plane`, so a block can be drawn into any DRAM page; `0x028902` (2 callers) sends the
stored address as it is. Both call the I-Bus dispatcher after each line. Block pointers are `off16, seg16` (segment 0,
used with `EXTS`). 31 of the 37 blocks are reached through screen records; 0x004000, 0x00430A, 0x005348, 0x0056E2,
0x0064B8 are reached from code.

Readable text in the lists: the RGB test page; a numeric keypad (`1 2 3 / 4 5 6 / 7 8 9 / C 0 # >`) drawn with box
glyphs, for the PIN CODE screen; the placeholders `--.--.18` and `--:--` and a sample line `12.11.95 Donnerstag
12:12 AM` (overwritten at run time); an OBC unit page (`GB F I E US`, km / miles, l/100km / MPG / km/l, degrees C /
F); and the DSP level grids (`80 NP nP 1k 2k 5k 12k`). The box glyphs are codes 0x22, 0x24, 0x40, 0x44, 0x60, 0x62,
0x64; 0xA3 is a separator.

## Screens and menus

**Screen records** (22 bytes, drawn by 0x02DC56):

| Offset | Field |
|---|---|
| +0x00 | pointer to a RAM flag byte (set to 1 after drawing) |
| +0x04 | page number (row base, stored in 0x852E) |
| +0x06 | list of canned frames to send (when `0xFD0A.13` is set) |
| +0x0A, +0x0E | two 24-byte item lists (label, column, row, attribute) |
| +0x12 | display-list block (`off16, seg16`) |

Example: 0x150F2 = flag RAM 0xC53C, row 0x0D, frame list 0x145C8, item lists 0x14A56 and 0x14000, display list
0x0070B6. The sequence function 0x02DD2A walks 39 screen-record pointers at flash 0x15052; with the E46-cluster flag
`0xBD47.4` set two records are swapped for alternatives (0x1878C -> 0x18394, 0x1A04C -> 0x19B76).

**Menu pages** (44-byte records, selected by 0x0208C4): page id, handler (code pointer), item list, title list, RAM
values pointer, 13-byte navigation records (cursor position and next page), and an embedded five-language title. The
page list is chosen by three flags (16:9 monitor `0xFD08.4`, AV `0xFD04.8`, `0xFD06.14`); for example the plain list
at 0x116C8 has pages `00 08 04 05 06 07 01 09 0A 0B 0D 02 03`, and the 16:9 lists add page 0x10.

| Page | Record | Handler | First label |
|---|---|---|---|
| 0x00 | 0x11D46 | 0x21D7A | Programm |
| 0x01 | 0x126E4 (and 0x128FA) | 0x22F56 (0x22DBC) | Kontrast |
| 0x03 | 0x11DE0 | 0x2267E | |
| 0x04 | 0x11BA0 | 0x2214E | Suchlauf |
| 0x05 | 0x1202C | 0x225C0 | |
| 0x06 | 0x11ED6 | 0x21F98 | |
| 0x07 | 0x1209A | 0x220AE | |
| 0x08 | 0x119F2 | 0x223B8 | Autostore |
| 0x09 | 0x12A42 | 0x23110 | Kontrast |
| 0x0A | 0x12726 | 0x231D6 | Helligkeit |
| 0x0B | 0x12594 | 0x23294 | Farbe |
| 0x0C | 0x1293C | 0x23352 | Farbton |
| 0x0D | 0x127EE (and 0x12952) | 0x235CC (0x23410) | TV Norm |
| 0x10 | 0x120B0 | 0x22A12 | Display |

**Main menu.** Screen 0x0D has seven selectable rows in two groups (rows 0-3 from {0x03, 0x29, 0x1D, 0x06}, rows 4-6
from {0x08, 0x13, 0x06}); the row's screen id is kept in RAM 0xCC0A and opened by `screen_switch` on select. 0x28 and
0x29 are the two TV screens; `screen_switch(0x0D)` (13 call sites) is "back to the main menu".

Cursor and selection markers are characters in plane 0: the firmware reads the cell left of a field back and compares
it with 0xD0 (selected row), 0xD1, 0xD2, 0x7F (blank or end) and '$'. A software model therefore has to keep every
written character.

## Texts and translations

All on-screen labels exist in **five languages: German, English, French, Italian, Spanish**, always stored in that
order. The OSD language index is RAM 0x8498 (set from CMD 0x15 of the cluster) or 0x851C (menu code); 0 = German ... 4
= Spanish. The full export is
[`analysis/texts/translations.csv`](https://github.com/emdzej/tv-module-wiki/blob/main/analysis/texts/translations.csv):
422 rows (345 with text, 77 blank padding fields) with columns `key, tag, flash_addr, de, en, fr, it, es, layout,
ptr_addr, trailer_hex, table, note`. The English column is not always a translation: untranslated strings are
identical in several columns.

### Table layouts

| Layout | Record | Around the five pointers | Readers |
|---|---|---|---|
| `r22` | 22 bytes | five pointers, then column and row | menu item lists (0x02139C, 0x021596); the 0x01C28E table read by 0x03ABEC has a leading key byte |
| `r24` | 24 bytes | five pointers, then column, row, attribute, 0 | screen item lists (0x02DA78, 0x02DAEC), the OBC labels at 0x009C3A, the lists around 0x014000 |
| `g20` | 20 bytes | five pointers only, index `lang + 5 * item` | consecutive text lines (telephone, auxiliary heating, safety notice, units) |
| `single` | 22 or 24 | an isolated record | titles |
| `langmajor` | | one language's strings together, index `lang * n + item` | weekday names, OBC titles, sound field labels, monitor service titles |

Pointers are data pointers `off16, page16` to NUL-terminated strings; fields are padded with the blank cell 0x08.

### Where the tables are

| Area | Contents |
|---|---|
| 0x009C3A | OBC labels: Limit, Cons 1, Cons 2, Range, Speed, Temp. |
| 0x0115FC-0x0129FC | TV menu pages: Programm, Suchlauf / Search, Autostore, Seitenwahl / Page (teletext), Display, 4:3 / 16:9 / Zoom, Kontrast, Helligkeit, Farbe, Farbton, TV Norm; "Hold clock key to switch off" |
| 0x013C4C | ein / aus |
| 0x014000-0x0154FF | screen item lists: PIN CODE, FUNKTIONEN / FUNCTION, EINSTELLUNGEN / SET, TASTATUR / KEY, REGISTER / DIRECTORY, INFO, FERNBEDIENUNG / REMOTE CONTROL, EINSCHALTZEITEN / TIMER PRESET, Speicher / Memo, ANRUF VON / CALL FROM, CODE, TOP-8, SERVICE MODE, Hinweis / Message, TELEFON / TELEPHONE |
| 0x016F04-0x0174B8 | auxiliary heating texts ("To activate, turn ignition...") |
| 0x018000-0x0185xx | OBC screens: VERBRAUCH / CONSUMPTION, "Recalculate? yes no", Limit, km / mls, stopwatch |
| 0x019480-0x01A4A4 | sound and DSP: KONZERTSAAL, JAZZCLUB, KATHEDRALE, SPEICHER 1-3, room size, Bass / Treble, radio search and tape / CD labels |
| 0x01B112 | clock ("Uhr" / "Time") |
| 0x01B732-0x01B80C | safety notices: "ZU IHRER SICHERHEIT / TV NUR IM STAND" (TV permissible only with the vehicle stationary), "THE MONITOR HAS SWITCHED OFF DUE TO HIGH TEMPERATURE" |
| 0x01C000-0x01C6AC | telephone: ANRUF VON / CALL FROM, Total, Call Time, units |
| 0x01CE48-0x01D27A | service screens: Key, BMW-Teilenummer / BMW part number, Slider, "Farbset 1 2 3", `<< zurück` |

Language-major tables: weekday names (0x0137C6, 8 per language, with a per-weekday marker overlay at 0x013866), OBC
titles (0x0187A2, 9 per language: LIMIT, DISTANZ / ANKUNFT, REICHWEITE, AUSSENTEMPERATUR, D-GESCHWINDIGKEIT,
VERBRAUCH 2, VERBRAUCH 1, TIMER, ZWISCHENZEIT), sound field labels (0x019480, 16), monitor service titles (0x01CDE4,
5: BORDMONITOR VERSION, VIDEOMODUL, BORDMONITOR TASTEN, BORDMONITOR HELLIGKEIT, DC) and the clock / date header
(0x017E4C: UHR/DATUM, TIME/DATE, HEURE/DATE, OROLOGIO/DATA, HORA/FECHA).

### Character codes

ASCII 0x20-0x7E is plain ASCII. The accented letters are the chip's own codes, inferred from the words they sit in
("from words" = three or more unambiguous words, "one word" = a guess from one or two):

| Code | Char | Basis | | Code | Char | Basis |
|---|---|---|---|---|---|---|
| 0x01 | ö | from words | | 0x84 | ì | from words |
| 0x08 | blank cell (padding) | from words | | 0x85 | í | from words |
| 0x0A | ú | one word | | 0x8D | É | one word |
| 0x0C | ü | from words | | 0x8E | ó | from words |
| 0x10 | à | one word | | 0x9C | Ó | from words |
| 0x11 | á (also in "Velocità") | one word | | 0x9F | Ö | one word |
| 0x15 | ä | from words | | 0xA2 | quotation mark | one word |
| 0x1D | é | from words | | 0xAC | horizontal rule (title bars) | guess |
| 0x80 | À | one word | | | | |

Not used by any flash string: Ä, Ü, ß, è, ò, ù, ê, ç, ñ. 0x09 appears as a marker cell in padding strings (guess:
cursor or underline position).

### Other strings

Language-independent strings outside the five-language tables: the trap messages (English only, see
[Firmware](/sw11/firmware#watchdog-and-traps)); a German-only self-test screen ("BEI:", "FEHLER:",
"TESTDURCHLAUF:", "EEPROM TEST", "M3LTEST"); radio service and status labels ("T R A F F I C", "TP-VOLUME", "DSP",
"GAL", "SERIAL NUMBER", "SERVICE >>>", "CHANNEL 1/2", "NO STAT.", "AREA", "SEEK LEVEL", "SW-VERSION", FM / MW / SW /
LW band names, "RDS", "PTY", "TP", "rt-B", "rt-C"); CD status lines ("N O   D I S C", "C D       T r a c k"); units
(" km/h", " MPH", " min").

### Radio and telephone text

The second-level event tables (see [I-Bus](/sw11/ibus#second-level-dispatch-event-tables)) route radio and telephone
frames to display handlers:

- **0x038EB8, radio CMD 0x23 (and 0x24):** dispatches on data0: 0x40-0x5F tuner (station text, indicators "ST" stereo,
  "T" TP, "m", "SCAN", "I" / "II"), 0x80-0x9F tape ("TAPE 1/2" or "TAPE A/B", "NO TAPE", "TAPE ERROR", "TAPE CLEAN",
  transport symbols), 0xC0-0xDF CD changer ("CD ERROR", "NO MAGAZINE", "NO DISC", "CD CHECK", "HIGH TEMP", disc and
  track numbers), 0xA0-0xBF traffic ("T R A F F I C", channel), 0x00-0x1F radio service mode (serial number,
  software version, GAL, field strength and quality, DSP, seek level, TP volume, AF, area), exactly 0x62 a large title.
  Text is letter-spaced at run time ("TAPE" becomes "T A P E").
- **0x03A374, radio CMD 0xA5:** field text (data0 0x60-0x62, field number in byte 6, 11 fields), answered with
  `3B 05 68 22 00 nn` unless suppressed (guess: "text displayed").
- **0x03D3A4, telephone CMD 0xA5:** title and six list items for screens 0x21-0x23 (data0 0xF0-0xF2), answered with
  `3B 05 C8 22 FF nn`.

Incoming text from these frames uses a different code set. 0x03C41C translates 0xA0-0xA6 to the Latin-1 values of
ß Ä Ö Ü ä ö ü for one buffer only. The general mapping of incoming codes 0xA0-0xFF to chip glyphs is a RAM table
(0xCAEA-0xCBA9) that is built at run time and filled by no start-up record or code that was found; it stays open.

## Bench experiments

The stock diagnostic jobs reach the chip, so registers and commands can be tried without flashing:

| Action | Frame |
|---|---|
| write registers | `3F LEN ED 1C 06 <subaddress> <data...> XOR` (the subaddress steps as described above) |
| read registers | `3F 06 ED 1B 03 <count> <subaddress> XOR` |
| write display memory | `3F LEN ED 1C 06 30 A1 A2 A3 <data...> XOR` |
| run a command | write the parameters (`1C 06 08 ...`, `1C 06 10 ...`), then `1C 06 24 01` and `1C 06 25 <number>`; poll `1B 03 01 24` until bit 0 is 0 |
| change a colour | write the bytes of a CLUT column in block 0 row 3 through the address pointer; not persistent, the next scheme load overwrites it |

The main loop keeps drawing, so test on a quiet screen (module on, no menu activity), and compare a sequence with the
firmware's own before sending it.

## Open

The start-up register tables field by field; the parameters of the teletext commands (`mega1_08` sections
1.5.16-1.5.26 against the four teletext blocks) and the -75 offset; the 0x10 prefix of raw display-list addresses;
CLUT 0-1 values, the fixed-RAM colours and the red / blue nibble order; byte positions 1, 3, 4 and 5 in the display
lists; block 0x004884; the incoming-text glyph table. See [Open items](/sw11/open-items).
