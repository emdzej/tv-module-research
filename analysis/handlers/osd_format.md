# OSD data region 0x004000-0x009D49 and the OSD chip on bus B

> **Correction (2026-12-08), from the manual set in `ref/megatext/`:** in the colour byte (byte position 2) bits 6-4 are the **foreground** and bits 3-1 the **background** colour; bit 0 is box mode, bit 7 flash. In byte position 3, bits 7-6 select the foreground CLUT and bits 5-4 the background CLUT. Where this file says the opposite, swap them. The CLUT contents and the full cell word are in `megatext_manuals.md`.


Chip: SDA5273-2P (Siemens/Infineon teletext and OSD controller; part number read from the board marking). The short-form data sheet is in `ref/datasheets/SDA5273.pdf` (notes in `sda5273_datasheet.md`): it confirms bus B is the chip's 3-wire M3L mode but contains no register map, so the register map below is still inferred from the firmware.

Scope: the display-list data at flash 0x004000-0x009DFF, the code that reads it, how it reaches the OSD chip on bus B, the register and command numbers the firmware writes, and what a software model of the chip needs.

Everything not marked (guess) was read from `full.asm` or from `dump-1.bin` (the data was parsed with a scratch script under /tmp). (guess) marks interpretation. Where I cannot tell, I say so.

Conventions: flash addresses are logical. RAM is written as the real address (0xC88A), the listing shows the operand form (0x088A, 0x84xx = 0xC4xx). R8-R10 are call arguments.

## 0. Findings in short

1. The region is **not** control codes plus bitmaps. It is a sequence of 37 **display-list blocks** (0x004000-0x009C39), each a list of **address + run-length-coded cell data** lines. The "control codes" 0x89, 0x8B, 0x8C, 0x9F, 0xA7 are **run markers**: bit 7 set, low 7 bits = repeat count, next byte = the repeated value. `8c ff` is 12 cells of 0xFF. The byte pairs `ff ff c0 00` are runs too: 127 x 0xFF, then 64 x 0x00. Only one block (0x004884) looks like bitmap data. After the blocks come pointer tables (0x009C3A-0x009D49), then 0xFF.
2. The reader is the **display-list renderer 0x02857C** (7 callers) and its raw twin **0x028902** (2 callers). They take the pointer as `R9 = offset, R10 = segment 0` (EXTS, a real segment, not a DPP page), so the pointers into this region look like `MOV R9,#0x79F8 ; MOV R10,#0`. 31 of the 37 blocks are reached through **22-byte screen records** (table pointer at record offset 0x12), walked by 0x02DD2A / 0x02DC56.
3. Each block line is **one bus-B frame** `44 30 A1 A2 A3 data...`. A line holds one **plane** of a 40 x 25 cell page: plane 0 = character code, plane 1 = attribute flags, plane 2 = colour byte (background in bits 6-4, foreground in bits 3-1), planes 3 to 5 not decoded. The chip register space (reg 0x08-0x15, 0x22 with command register 0x25) is a **block copy engine**: 0x08-0x0A = start address, 0x0B-0x0D = end address, 0x10-0x12 = destination address, command 0x11 = copy (guess for the meaning, the data flow is read from the code). The firmware draws into off-screen pages at 0x8960 + 0x28 * page and copies rows or whole pages into the visible window.

## 1. Where the code reads the region

### 1.1 Direct references (facts)

| Code | Pointer | Call | Note |
|---|---|---|---|
| 0x0268CE (arg R8 = 1) | 0x004000 | 0x02857C, R8 = 7 | page 7 |
| 0x0258F8, 0x026902, 0x02797C | 0x0079F8 | 0x02857C, R8 = 7 | page 7 |
| 0x02793C | 0x0056E2 | 0x02857C, R8 = 0x1F4 | only the low byte (0xF4) is used as page |
| 0x02799A | 0x005348 | 0x02857C, R8 = 0x1FA | low byte 0xFA |
| 0x027954 | 0x0064B8 | 0x028902 | raw form |
| 0x027338 | 0x00430A | 0x028902 | raw form |
| 0x02DCC2 (in 0x02DC56) | far pointer read from a screen record | 0x02857C, R8 = byte 0x852E | the main route |

### 1.2 Screen records (facts, hand-decoded)

0x02DD2A starts from a table of 4-byte pointers at flash **0x15052** (`R14 = 0x1052, R15 = 5`, index = byte 0x852D, stride 4) that gives the record for the current screen. 0x02DC56 then reads a **22-byte record** (`R14:R15` = data pointer):

| Offset | Size | Use in 0x02DC56 |
|---|---|---|
| +0x00 | 4 | data pointer to a RAM byte (page 3, for example 0x06CB = RAM 0xC6CB). Tested for 1, set to 1 after drawing |
| +0x04 | 2 | page number; the low byte goes to RAM 0x852E and is passed as R8 to 0x02857C |
| +0x06 | 4 | pointer passed to 0x02DB90 (only when `0xFD0A.13` is set) |
| +0x0A | 4 | pointer passed to 0x02DA78 (when `0xFD0A.9` is set) |
| +0x0E | 4 | pointer passed to 0x02DAEC (same condition) |
| +0x12 | 4 | **display-list block**: `off16, seg16`, seg = 0, so flash = offset |

Examples read from the dump: record 0x014180 = `ptr 0xC6CB, page 0x1E, ..., block 0x0079F8`; record 0x0147A6 = `ptr 0xC6A6, page 0x1C, block 0x0065AE`; record 0x018394 = `ptr 0xC5A4, page 3, block 0x007AAF`.

The 22-byte records with a block pointer sit at 0x014180-0x015216 and 0x018394-0x01A4FE. 40 table slots point at 31 different blocks. Blocks 0x004000, 0x00430A, 0x005348, 0x0056E2, 0x0064B8 are reached from code. **Block 0x004884 has no reference that I found** (searched all `MOV Rn,#imm` and all `off16,0000` words in the image).

The +0x06/+0x0A/+0x0E pointers go to text pointer tables (page 5 and 6 offsets, and page 2 offsets 0x1C3A, 0x1CE2, 0x1D1A which are flash 0x009C3A, 0x009CE2, 0x009D1A). What 0x02DB90, 0x02DA78, 0x02DAEC draw was not read.

### 1.3 Layout of the region (facts)

| Range | Content |
|---|---|
| 0x004000-0x009C39 | 37 display-list blocks, back to back. One 0x00 pad byte follows every block (after block 0x0064B8 there are two pad bytes, `00 ff`) |
| 0x009C3A-0x009CC9 | six 24-byte label records: five language pointers (page 6 = 0x18000 + offset) + `u16 id, u16 flags`. Language order German, English, French, Italian, Spanish (same as `hardware_layer.md` section 5). English texts "Limit", "Cons 1", "Cons 2", "Range", "Speed", "Temp." (OBC labels). Ids 0x0B01, 0x0B11, 0x0F11, 0x0F01, 0x1311, 0x1301 |
| 0x009CCA-0x009CE1 | zero record |
| 0x009CE2-0x009D29 | three records of six page-6 pointers each (24 bytes). Targets not decoded |
| 0x009D2A-0x009D49 | tail of the table, mixed zeros. 0x009D49 is the last non-0xFF byte |
| 0x009D4A-0x009DFF (and on to 0x00FFFF) | 0xFF |

Block table (start, total size including header, line count, cells in all lines; planes 0-4 = five lines, planes 0-5 = six lines):

| Kind | Blocks |
|---|---|
| **Full page, 5 planes** (5 lines x 1000 cells = 5000) - 22 blocks | 0x4000, 0x65AE, 0x6774, 0x687A, 0x6986, 0x6BA4, 0x6DCA, 0x6EDA, 0x6FCA, 0x75C2, 0x76C2, 0x79F8, 0x7AAF, 0x7CC2, 0x8207, 0x843C, 0x86AF, 0x87A0, 0x9023, 0x91F4, 0x97F6, 0x9A1F |
| **Full page + extra row** (10 lines: per plane 1000 + 24 cells at y = 25, x = 0) - 10 blocks | 0x6CFC, 0x70B6, 0x7226, 0x7328, 0x77BC, 0x7F19, 0x8106, 0x89AF, 0x8DDC, 0x93BB |
| **Cell update list** (48 lines, 8 sets of 6 planes, mostly 1 cell or 32 cells per line) | 0x430A (via 0x028902, raw) |
| **6 planes of 3692 / 3357 / 1000 cells** (11049 cells), unreferenced | 0x4884 |
| **6 planes, 640 cells each** (16 rows) | 0x5348 |
| **30 lines** (5 sets x 6 planes: 25, 1, 16, 12 cells at y = 0, ..., plus 640) | 0x56E2 |
| **12 lines** (6 planes x 2: 1 cell and 28 cells) | 0x64B8 (via 0x028902, raw) |

## 2. Record format (facts, from 0x02857C and 0x028902, checked by parsing all 37 blocks: every block parses exactly, every line ends exactly on its length)

### 2.1 Block

```
byte 0     : always 0x48 in this image (not used by the renderer)
bytes 1-2  : u16 little endian = size of all lines in bytes ("tot")
bytes 3..  : lines, back to back, until 3 + tot
```

The renderer loops `while (tot - 3 > idx)`, where idx starts at 3. A block is 3 + tot bytes long; a 0x00 pad byte follows in the image.

### 2.2 Line

```
u16 L (little endian)    = 3 + number of payload bytes
byte A, byte B, byte C   = address (3 bytes)
payload (L - 3 bytes)    = run-length coded cells
```

The next line starts at line start + 2 + L.

### 2.3 Payload coding

| First byte b | Meaning |
|---|---|
| bit 7 set, b != 0x80 | **Run.** Count = b & 0x7F. The next byte is sent count times. Two input bytes |
| b = 0x80 | Run of 128 (the code sets the count to 0x80) |
| bit 7 clear | **Literal.** n = b & 0x7F. The next n bytes are sent as they are. b = 0 sends nothing |

The sender loops are at 0x0287EA/0x028790 (literal and run) in 0x02857C and at 0x028A22/0x028A68 in 0x028902.

### 2.4 Address bytes A, B, C (stored form)

The stored address is 3 bytes. 0x02857C reads only these fields:

| Field | Bits | Meaning |
|---|---|---|
| sel (plane select, one-hot) | `((A & 0x0F) << 2) \| (B >> 6)` | values 1, 2, 4, 8, 0x10, 0x20 are plane 0 to 5 |
| y high | `B & 7` | |
| C | all | `C >> 6` = y low 2 bits, `C & 0x3F` = x (column, 0-39 in practice) |

So `y = ((B & 7) << 2) | (C >> 6)` and `x = C & 0x3F` (derived from the same bit layout that the firmware text writers use, section 3.2). The bits `A & 0xF0` (always 0x10 in the data) and `B & 0x38` are ignored by 0x02857C. Seen values: B & 0x38 = 0x00, 0x08, 0x10, 0x18.

0x02857C builds the address that it sends this way:

```
index = 0 for sel = 1, 1 for 2, 2 for 4, 3 for 8, 4 for 0x10, 5 for 0x20   (any other sel is used unchanged)
X     = 0x8960 + 0x28 * page + (index << 3)          page = R8 & 0xFF
send  : X >> 8,   (X & 0xFF) | (B & 7),   C
```

Code: 0x0286B2-0x028710. 0x028902 does **not** convert: it sends A, B, C as stored (so the 0x10 prefix reaches the chip, section 3.2).

## 3. How the data reaches the chip

### 3.1 Bus B frames (facts)

Pins and routines are in `hardware_layer.md` section 2. The message buffer is RAM 0xC88A: byte 0 = number of bytes that follow, byte 1 = 0x44, then command or register, then data. 0x01E42A sends bytes 1..n in one frame (P3.7 low). Bytes go LSB first.

| Message | Built by | Callers |
|---|---|---|
| `[n, 44, 30, A1, A2, A3, data...]` write display memory (n = 5 + number of data bytes) | 0x03D9DA (1 char), 0x03DB78 (string), 0x03DCC0, 0x03DE12, 0x03E000, 0x03E11C, 0x03E470, 0x03E592, 0x03E69A, 0x027018, 0x027100 (1 byte), 0x026ECC, 0x026D98 | see 3.3 |
| `[3, 44, reg, value]` write register | 0x0278D6 (147 callers), 0x026D5C (13 callers, same layout) | section 4 |
| `[3, 44, 24, 01]` then `[3, 44, 25, cmd]` then wait | 0x027718 (21 callers) | section 4.3 |
| `[2, 44, 24]` + read 1 byte (status), wait for bit 0 clear | 0x02779E (29 callers), 0x027862 | section 4.3 |
| `[2, 44, reg]` + read n bytes | 0x02789C (2 callers: reg 0x23 n = 1, reg 0x20 n = 2) | 4.4 |
| `[5, 44, 30, A1, A2, A3]` then `[2, 44, 33]` then read | 0x03DADE (1 byte), 0x0271BE (reads via 0x01E45C, count R8 = 10 at the call; result byte at 0xC88B) | section 5 |
| per display-list line `44 30 A1 A2 A3 data...` | 0x02857C, 0x028902 (stream byte by byte with 0x01E326, no buffer) | section 2 |

One display-list line is one frame: 0x01E2F2 (begin), `44`, `30`, address, data, 0x01E3FE (end). After each line the renderer calls the I-Bus dispatcher 0x01D9CC if byte 0x8438 is non-zero.

Read form (0x01E45C, facts): frame 1 sends `44, cmd` (bit 7 of byte 1 cleared); frame 2 sends byte 1 with bit 7 set (**0xC4**) and then receives `count` bytes with 0x01E3D0, LSB first, data in P3.8.

### 3.2 Address forms (facts, from the arithmetic; the chip's own decoding is not known)

Three address bytes A1, A2, A3 form a 24-bit value. Two forms are in use.

**Form L ("page form")**, built by 0x03D95E from `(R8 = page, R9 = x, R10 = y)`, and by 0x02857C:

```
X  = 0x8960 + 0x28 * page + 8 * plane          (plane 0 for text)
A1 = X >> 8
A2 = (X & 0xFF) | ((y & 0x1C) >> 2)
A3 = ((y & 3) << 6) | (x & 0x3F)
```

X is always a multiple of 8, so the low 3 bits of A2 hold y bits 4-2. As one number: `V = X * 256 + y * 64 + x`. One plane area is 2048 cells (8 x 256), and a page has 5 plane slots (0x28 = 5 x 8). The RAM bytes 0xC484/0xC457/0xC45A hold A1/A2/A3 of the current cell, and 0xC451/0xC453 hold A2/A3 for row y + 1.

Caller argument ranges (from the 499 callers of 0x03D95E, constant arguments only): page 0 to 0x26, x 0 to 0x1F, y 2 to 0x17 (y = text row). 0x03D95E also stores the page in RAM 0xBD45.

**Form P ("plane form")**, built by 0x027100, 0x0271BE, 0x027018 from `(R8 = field, R9 = y, R10 = x, R11 = plane, R12 = data)`:

```
sel = 1 << plane                 (plane 0-5)
A1  = sel >> 2
A2  = ((sel & 3) << 6) | ((field & 7) << 3) | ((y & 0x1C) >> 2)
A3  = ((y & 3) << 6) | (x & 0x3F)
```

As one number: `V = ((sel << 3) | field) * 2048 + y * 64 + x`. The mirror writes in the text writers use A1 = 0 and `A2 = (A2 & 7) | 0x50` (plane 0, field 2) or `| 0x90` (plane 1, field 2) or `| 0x10`: the **visible window** is form P field 2 (guess, section 5.2). The display-list data uses the form P layout too, with an extra 0x10 in A1 (see 2.4; only 0x028902 sends it).

Both forms address 2048-cell areas with the same inner layout (`y * 64 + x`).

### 3.3 Text writers (facts)

| Routine | Callers | Use |
|---|---|---|
| 0x03D95E | 499 | address only, nothing sent |
| 0x03D9DA (R8 = char, R9 = flag) | 124 | `[6, 44, 30, A1, A2, A3, char]` |
| 0x03DB78 (R8:R9 = string pointer, R10 = flag) | 221 | `[len+5, 44, 30, A1, A2, A3, chars]`, len = strlen (0x01:0x7FE4). The pointer pages seen in constants: 3 (35), 4 (34), 5 (21), 6 (27), 7 (29), others variable (75). Flag R10 = 0 at 117 sites, 1 at 96 sites, variable at 8 |
| 0x03DE12, 0x03E000, 0x03E470, 0x03E592, 0x03E69A, 0x03DCC0 | 33, 2, 63, 32, 8, 5 | string variants. Same frame, but they mirror to the visible window with `\| 0x90` or `\| 0x10`; 0x03E000 ORs 0x04 into every character, 0x03E470/0x03E592/0x03E69A touch bit 0x10 of the byte |
| 0x03E11C (R8, R9, R10 = count - 1, R11 = flag) | 98 | writes the **same byte** (R10 + 1) times: `byte = ((R8 & 7) << 4) \| ((R9 & 7) << 1)`, to the address 0x10 higher in A2 than the text cell (two planes up, plane 2). This is the **colour byte** writer |

Follow-up writes in 0x03D9DA and 0x03DB78 (facts):

1. **Flag = 0:** a second frame with A2/A3 from RAM 0xC451/0xC453 (row y + 1, same column) carries the **same data**. The buffer is reused. (Guess: double-height text, because the display lists also repeat a text line on two rows, for example "RGB-Test" on rows 10 and 11, section 6.1.)
2. **If page (0xBD45) equals byte 0x851F:** two more frames with A1 = 0 and `A2 = (A2 & 7) | 0x50` carry the same data again (the second one for row y + 1 when flag = 0). (Guess: 0x851F is the page that is currently shown, so the text goes to the visible window as well.)
3. After the write, A3 (0x845A) and the row-below copy (0x8453) are advanced by the number of characters.

## 4. Registers and commands on bus B

### 4.1 Writes with 0x0278D6 (R8 = register, R9 = value)

147 call sites. My backwards search found a constant R8 at all 147 (`hardware_layer.md` section 2.2 counted 17 sites as non-constant; I did not reconcile the two). Value columns list the constants; "var" counts sites where R9 is computed. Call-site constants were collected by a backwards search of up to 14 instructions; some sites may be mis-read.

| Reg | Sites | Constant values (count) | Functions |
|---|---|---|---|
| 0x08 | 12 | 0x00 (3), 0x8A (2), 0x04, 0x27, var (5) | 027FC0, 02885E, 028AEE, 028C0E, 028DC2, 0297B2, 02989C, 029C8C, 02A16C |
| 0x09 | 12 | 0x50 (2), 0x78, 0x18, 0x0C, 0x00, var (6) | same + 029C8C |
| 0x0A | 11 | 0x00 (6), 0x20, 0x80, 0xC0, var (2) | same |
| 0x0B | 10 | 0x00 (9), 0x7F | 027FC0, 02885E, 028AEE, 028C0E, 028DC2, 0297B2, 029C8C, 02A16C |
| 0x0C | 16 | 0x00 (5), 0x05 (3), 0x03 (2), 0x06 (2), 0x20, 0x51, 0xD8, 0xE4 | + 0299FA, 029D6C |
| 0x0D | 12 | 0x60 (2), 0xA7 (2), 0xE7 (2), 0x27 (2), 0x7F, 0x05, 0x00, var | + 028516 (var), 029D6C (0x00 or 0x05) |
| 0x10 | 12 | 0x00 (2), 0x07, var (9) | + 0297B2, 0299FA |
| 0x11 | 12 | 0x50, 0x90, 0xFF, var (9) | same |
| 0x12 | 12 | 0x00 (9), 0x80, 0xC0, var | same |
| 0x13 | 4 | 0x00 | 0297B2, 0299FA, 029C8C |
| 0x14 | 13 | 0x00 (8), 0xFF (5) | most of the above |
| 0x15 | 10 | 0x00 (6), 0x20, 0x44, 0xDC, var | 027FC0, 02885E, 028AEE, 028C0E, 028DC2, 02989C, 029C8C, 02A16C |
| 0x18, 0x19, 0x1A | 1 each | 0x00 | 029C8C only |
| 0x22 | 8 | 0x00 (5), 0x88 (2), 0x08 | 027FC0, 02885E, 028AEE, 028C0E, 028DC2, 02A16C |

Registers 0x00-0x07, 0x0E, 0x0F, 0x16, 0x17, 0x1B-0x21 and 0x23 are not written with this builder. Register 0x23 and 0x20 are **read** (4.4).

### 4.2 Writes with 0x026D5C (same layout) and table-driven writes

0x026D5C (13 callers) has the constants 0x52 (values 0x10 and 0x04, in 0x029554), 0x53 (0x00, 0x80 or a RAM value 0xC4EE) and 0xFF (value 0x00, in 0x0279B6). 0x0279F0, 0x027A76 and 0x029554 loop over (register, value) tables in the flash (read from the dump, flash = 0x10000 + page-4 offset):

| Table | Pairs |
|---|---|
| 0x012DAE (29 pairs, ends at 0x00) | `73=E1 33=00 60=06 61=16 63=72 70=00 71=00 72=04 75=30 55=0C 53=B0 52=04 6C=00 6D=10 02=17 58=FF 59=FF 5A=FF 5B=00 5C=00 5D=3F 51=26 60=06 61=17 62=10 63=72 64=E0 69=CF 6A=06` |
| 0x012DA2 (one 6-byte record) | `53=80` (followed by a RAM pointer 0xC4EE) |
| 0x012CF0 (21 pairs) | `7B=80 7C=28 7D=00 03=80 04=20 05=00 28=80 29=30 2A=00 2C=00 2D=DC 40=88 41=70 42=00 44=01 45=13 48=87 49=30 4A=00 4C=03 4D=E8` |

So the chip has a register space at least up to 0x7D. The 0x00-0x7D registers other than 0x08-0x15/0x22 are only written during set-up (0x0297B2 runs them through 0x027A76 and 0x0279F0 once). Triples such as 0x7B-0x7D, 0x03-0x05, 0x28-0x2A, 0x40-0x42, 0x48-0x4A look like 3-byte addresses (guess).

### 4.3 Command register pair 0x24 / 0x25

0x027718 (R8 = cmd) sends `24 = 01`, then `25 = cmd`, then calls 0x02779E. 0x02779E reads register 0x24 and loops until bit 0 is clear (at most 5000 reads, `0x1388`). On a timeout it calls 0x0250AC(0x1A) and 0x02A764 and then spins with `SRVWDT` forever (the watchdog is serviced, so this is a hang, see `hardware_layer.md` 4.4). 0x02779E is also called at the start of every register block, so each block waits for "not busy" first. Bit 0 of reg 0x24 = busy (guess).

Command numbers (R8 of 0x027718, 21 call sites):

| Cmd | Sites | From | Register set-up just before it | Meaning |
|---|---|---|---|---|
| 0x11 | 8 | 027FC0 (2), 02885E, 028AEE, 028C0E (2), 028DC2, 02A16C | 0x08-0x0A, 0x0B-0x0D, 0x10-0x12, 0x14, 0x15, 0x22 | **copy** (guess, see below) |
| 0x07, 0x08, 0x09 | 1 each | 0297B2 | none | start-up sequence, not known |
| 0x17 | 1 (in a loop of 8, reg 0x08 = 0x80 or i) | 0297B2 | 0x08 = i \| 0x80 | 8 iterations: a table load, for example colour entries (guess) |
| 0x32 | 1 | 0297B2 | 0x0B = 0, 0x0C = 0, 0x10 = 7, 0x11 = 0xFF, 0x12 = 0, 0x13 = 0, 0x14 = 0 | not known |
| 0x06 | 1 | 0297B2 | none | not known |
| 0x36 | 1 | 02989C | 0x0C = 0xD8 | not known |
| 0x01 | 1 | 02989C | 0x09, 0x0A from RAM 0x8471/0x8479, 0x0C = 0x51, 0x14 = 0, 0x15 = 0xDC | not known |
| 0x20 | 1 | 02989C | 0x08 = 4, 0x09 = 0x18, 0x0A = 0, 0x0C = 0 | not known |
| 0x29 | 2 | 0299FA | 0x0C = 0, 0x10 = RAM 0x8471, 0x11 = RAM 0x8479, 0x12-0x14 = 0 | not known; followed by reads of regs 0x23 and 0x20 (4.4) |
| 0x2F | 1 | 029C8C | 0x08-0x0D, 0x10-0x15, 0x18-0x1A (see below) | cursor or window (guess) |
| 0x00 | 1 | 029D6C | 0x0C = 0xE4, 0x0D = 0 or 5 | not known |

**Evidence that 0x11 is a copy** (facts, then guess): in 0x028DC2 the registers are 0x08 = 0x8A, 0x09 = a byte from the table at 0x012F28 (`7D 85 8D 95 9D`), 0x0A = 0xC0, then 0x0B-0x0D = `00 06 27`, then 0x10 = a byte from 0x012F23 (`00 00 01 02 04`), 0x11 = a byte from 0x012F1E (`55 95 15 15 15`), 0x12 = 0xC0. Read as form L addresses: the start (0x08-0x0A) = page 7 (0x8960 + 0x28 * 7 = 0x8A78), plane 0 to 4, `y = 23`, `x = 0`. The destination (0x10-0x12) = form P field 2 (A1 = 0x00/0x01/0x02/0x04, A2 = 0x55/0x95/0x15 = plane 0 to 4, field 2, y bits 5), `y = 23`, `x = 0`. And 0x0B-0x0D = `00 06 27` read in the same bit layout (A2 low 3 bits = y high, A3 = y low and x) is `y = 24, x = 39`. So the call takes **rows 23 and 24 of page 7, planes 0-4, to the visible window**. 0x028C0E is the same for six planes, using the table 0x0130CE = `04 00 02 03 01 05` (plane index order) and the end address `00 05 E7` = y 23, x 39 (and `00 00 E7` = y 3, x 39). That is a whole-page copy with 0x08 = high byte of `0x8960 + 0x28 * R8 + (plane << 3)` and the destination looked up from 0x012E76/0x012E7C. This fits "page R8 drawn off-screen by 0x02857C, then shown by 0x028C0E" (page 7 is the page that the 0x4000/0x79F8 blocks draw).

Register groups that follow (all guess unless noted):

| Reg | Seems to be |
|---|---|
| 0x08-0x0A | start address, 3 bytes in the A1/A2/A3 layout (fact for the high bytes: 0x028C0E and 0x02885E put `0x8960 + 0x28 * row` in 0x08/0x09) |
| 0x0B-0x0D | end address of the copy in the layout (A2 low 3 bits and A3), for example 0x0627 = (x 39, y 24), 0x05E7 = (x 39, y 23), 0x05A7 = (x 39, y 22), 0x0360 = (x 32, y 13). 0x029C8C uses `27 0C 20` and `7F 20 7F` here, so there it is not an end address |
| 0x10-0x12 | destination address (3 bytes). In 0x029C8C 0x10 and 0x11 are the cursor x and y (guess) |
| 0x14 | 0xFF or 0x00: mask or fill (guess) |
| 0x15 | 0x00, 0x20, 0x44, 0xDC: mode or flag byte (guess; value 0x20 for the first copy in 0x027FC0, 0x00 for the second) |
| 0x22 | 0x88, 0x08 or 0x00: mode (guess; 0x88 in 0x027FC0 and 0x02885E) |
| 0x13, 0x18-0x1A | always 0; only the 0x0297B2/0x0299FA/0x029C8C sequences touch them |
| 0x24 / 0x25 | busy flag and command register |

**0x029C8C(R8 = mode, R9 = x, R10 = y)** (4 callers; 0x029DA4 calls it with `0, 0, 0`): mode 0 writes 0x08 = 0x09 = 0 and then command 0x2F. Mode 1 writes the register set `08 = 27, 09 = 0C, 0A = 20, 0B = 7F, 0C = 20, 0D = 7F, 10 = R9, 11 = R10, 12 = 0, 18-1A = 0, 13 = 0, 14 = 0, 15 = 0x44` and then command 0x2F. (Guess: this switches a hardware cursor or marker window on and off at (x, y); the evidence is only the arguments `R9 = x` and `R10 = y` that go to 0x10/0x11.) The caller 0x0297B2 clears it at start-up. It forces mode 0 when `0xFD04.15` is set and `0xFD06.1` is clear.

### 4.4 Reads

| What | Where | Meaning |
|---|---|---|
| reg 0x24, 1 byte | 0x02779E, 0x027862 | status, bit 0 = busy (guess) |
| reg 0x23, 1 byte; reg 0x20, 2 bytes | 0x0299FA at 0x029A5E / 0x029C6A | results after command 0x29. The use of the values was not read |
| display cell, 1 byte | 0x03DADE (23 callers) | see section 5 |
| 10 bytes at a cell address | 0x0271BE | see section 5 |

### 4.5 Control cell in display memory (facts)

0x027100 (39 callers, 20 from 0x0299FA) writes and 0x0271BE (11 callers) reads one byte of **form P** memory: `(field R8, y R9, x R10, plane R11)`. The common arguments are `field 0, y 6, x 0x10, plane 0` (in 0x028516, 0x02736E, 0x02739A, 0x0274xx, 0x02756C): 0x028516 reads the cell, sets bit 2 (0x04), writes it back, then reads it again up to about 20000 times (`CMPI1 #0x4E1F`) until bit 2 is clear. 0x02736E sets bit 3 and 0x02739A clears it the same way. So that cell acts as a **handshake or control byte** inside the chip's memory (guess: the chip clears bit 2 when it has finished something). Other cells read this way: `(field 1, y 0x10, x 1 or 2, planes 0-5)` in 0x02749C/0x02756C/0x0275E8, where the 8-bit values are combined (shifted and added, 0x0275AA loop) into larger numbers (not decoded).

## 5. What the firmware reads back (facts)

### 5.1 Single-cell reads (0x03DADE, 23 callers)

0x03DADE sets the address with `[5, 44, 30, A1, A2, A3]`, sends `44 33` in a second frame, then `C4` in a third frame and receives **one byte**. The callers first call 0x03D95E to set the address (page, x - 1, y) and compare the result with marker values:

| Compared with | Where (examples) | Meaning (guess) |
|---|---|---|
| 0xD0 | 0x02C23A, 0x02E17E, 0x02F190, 0x02F340, 0x02FAA2, 0x031128 | marker character in the menu cursor column: "this row is the selected item" |
| 0xD1 | 0x034AF0 | another marker |
| 0xD2 | 0x02E3EE, 0x0332AC, 0x033364, 0x033670, 0x0337DC | another marker |
| 0x7F | 0x02F13E, 0x02F27A, 0x033BF2, 0x033C2A, 0x033C6E, 0x033CB4 | blank or end marker |
| 0x24 ('$') | 0x02C396 | a text marker |

The read always uses the column x - 1 (SUB R9, #1 before 0x03D95E), so the firmware looks at the character left of a field. The marker codes 0xD0-0xD2 and 0x7F are not printable ASCII, so the firmware stores its own marker characters in the character plane (fact for the compares; the reading as cursor markers is a guess). 0x03F7C6 reads two cells for another purpose (R9 = 0x11 and 0x13, page 0xD, row 8; results kept in the stack frame).

### 5.2 Other reads

The firmware does not read back any other plane. The status reads (4.4) and the control-cell read (4.5) are the only others. No code reads the register values it wrote.

## 6. Hand-decoded examples

### 6.1 A text row (block 0x004000, plane 0)

Block header at 0x004000: `48 06 03` = byte 0 0x48, tot = 0x0306, block ends at 0x004309. First line at 0x004003: `93 00` = L = 147, then `10 50 00`: A = 0x10, B = 0x50, C = 0x00. `sel = (0 << 2) | (0x50 >> 6) = 1` so **plane 0**; `y = (0x50 & 7) << 2 | (0 >> 6) = 0`, `x = 0`. Payload starts at 0x004008: `01 ff` = literal 1 byte 0xFF (cell 0), `a7 20` = run of 0x27 = 39 x 0x20 (cells 1-39). Row 0 done (40 cells).

Rows 1 to 9 are `9f ff 89 20` = 31 x 0xFF then 9 x 0x20 = 40 cells.

Row 10, bytes 0x004030-0x00403E: `8c ff` (12 x 0xFF), `08 52 47 42 2d 54 65 73 74` (literal 8 bytes, "RGB-Test"), `8b ff` (11 x 0xFF), `89 20` (9 x 0x20) = 12 + 8 + 11 + 9 = 40 cells. "RGB-Test" lands at row 10, columns 12-19. Row 11 repeats it (0x00403F-0x00404E). Rows 12 and 13 hold " LOEWE  " and " LOEWE. " at columns 12-19. Bytes 0x004090 and 0x004094: literal 1 byte 0x06 at row 23 and row 24, column 20. The line has exactly 1000 cells.

Meaning of 0xFF and 0x20 in plane 0: 0x20 is a blank character. 0xFF is used around text and in the background; its meaning is not known (guess: "transparent" or "no character").

### 6.2 A colour plane and an "RLE glyph" (block 0x004000, plane 2; block 0x004884)

Line 3 of block 0x004000 (at 0x0040E1, `A = 0x11, B = 0x10`): sel = (1 << 2) | 0 = 4, **plane 2**. Its data starts with `70 10 70 70 ...` and then repeats a pattern of 8 colours: `7E 7E 7E 7E 3E 3E 3E 3E 6E 6E 6E 6E 2E 2E 2E 2E 5E 5E 5E 5E 1E 1E 1E 1E 4E 4E 4E 4E 0E 0E 0E` (bytes shown as hex). The high nibble sequence 7, 3, 6, 2, 5, 1, 4, 0 is the standard colour-bar order for a 3-bit colour code with R = 1, G = 2, B = 4 (white, yellow, cyan, green, magenta, red, blue, black). Low nibble 0xE. The 0x03E11C writer builds this byte as `((R8 & 7) << 4) | ((R9 & 7) << 1)`. So plane 2 byte = **background colour in bits 6-4, foreground colour in bits 3-1** (bit 0 and bit 7 not known; 0x0E has foreground white on black). This is the "RGB-Test" colour-bar screen.

Plane 1 values in all full pages: 0x08 (12248), 0x00 (12047), 0x0C (7125), rarely 0x1C, 0x18, 0x01. Plane 3: mostly 0xA0, then 0x20, 0xB0, 0x00, 0xE0, 0xF0, 0x80. Plane 4: 0x00 and 0x22. Plane 5 is used only in the six-plane blocks. Their meaning (flash, size, double height, mosaic, character set) is not known.

Block 0x004884 holds the one thing that is not a text page. Its lines are 1000, 3692, 3357, 1000, 1000 and 1000 cells for planes 0-5. A line longer than one plane (2048 cells) cannot be a text page. The first bytes of the second line decode to `04 0F 0F 00 05 0F 0F 08 04 ...` (stride 4). The sampled bytes `ff ff c0 00 ff ff c0 00` at 0x005000 are inside this block: each pair is a run (127 x 0xFF, then 64 x 0x00, via the `ff ff` and `c0 00` rule). (Guess: a bitmap or character-set download, 4 bytes per row; nothing in the code points to the block, so I cannot confirm it.)

### 6.3 A one-cell update (block 0x00430A)

Header `48 76 05` (tot = 0x0576). First line at 0x00430D: `05 00 | 10 40 e7 | 01 2d`: L = 5, A = 0x10, B = 0x40, C = 0xE7, payload `01 2d` = literal 1 byte 0x2D ('-'). sel = 1 (plane 0), y = ((0x40 & 7) << 2) | (0xE7 >> 6) = 3, x = 0xE7 & 0x3F = 0x27 = 39. So it writes '-' at column 39, row 3. The next five lines write plane 1 = 0x03, plane 2 = 0xE7, plane 3 = 0x28, plane 4 = 0x00 and plane 5 (A = 0x18) at the same cell. The block has 8 such 6-plane sets (48 lines), one set is eight cells wide with lines of 32 cells at `y = 16...23` (B = 0x4C / 0x4D, C = 0x00/0x40/0x80/0xC0). Because the block is drawn with 0x028902 the address is sent raw (A1 = 0x10).

### 6.4 What 0x02857C sends for 6.1

With R8 = 7 (page 7): X = 0x8960 + 0x28 * 7 = 0x8A78 for plane 0, so the frame is `44 30 8A 78 00` followed by the 1000 data cells. Plane 1 goes to `44 30 8A 80 00` (X + 8) and so on.

## 7. Model of the chip for a software simulator

### 7.1 State needed

| State | Note |
|---|---|
| Display memory, byte per cell, addressed by the 24-bit value V = A1:A2:A3 | Sparse map is enough. The fields in section 3.2 separate it into 2048-cell areas (`V >> 11`) with `y * 64 + x` inside |
| Pages in form L: area index `U = (0x8960 + 0x28 * page + 8 * plane) >> 3` | Page 7 holds the main screen background that the 0x02857C blocks fill; page numbers up to 0x26 appear in the callers of 0x03D95E, and 0xF4/0xFA in 0x02857C calls |
| Visible window in form P: plane 0-5 at field 2 (text mirror writes use A1 = 0 and A2 = 0x50 or 0x90 plus y bits for plane 0 and 1; the copy destinations in 4.3 use A2 = 0x55, 0x95, 0x15 for y = 23) | Text writers mirror to it when page equals 0x851F; command 0x11 copies into it |
| Grid | 40 columns, 25 rows (y = 0-24), plus an extra row 25 with 24 cells in some blocks (the ten 5120-cell blocks) |
| Planes | at least 6: 0 = character code (ASCII-like, with the firmware's own codes for umlauts, 0xD0-0xD2 and 0x7F markers), 1 = attribute flags, 2 = colour byte (bg bits 6-4, fg bits 3-1), 3 to 5 not decoded |
| Register file | at least 0x00-0x7D, 8 bits each, write-only for the firmware except 0x20, 0x23, 0x24 |
| Command register 0x25 and status 0x24 | status bit 0 must read 0 (not busy) or the firmware hangs after 5000 polls |
| Write pointer | set by the three address bytes; auto-incremented after every data byte of the same frame (guess, see below) |

### 7.2 What to implement to reproduce text

1. **Frame parser:** a frame is the bytes between P3.7 low and high. First byte 0x44 = write, 0xC4 = read. Second byte = register or command. For `0x30`, the next three bytes are the address and the rest are data cells. For `0x33` (read form): the address set by the preceding 0x30 frame is the cell that `C4` returns.
2. **Cell writes:** for every data byte store the cell at the write pointer, then increment the pointer. The increment rule is **not known** (guess): the firmware sends strings up to 40 characters (`0x03DB78`) and 1000-cell lines (0x02857C). The data lines have 40 cells per row (for example 31 x 0xFF + 9 x 0x20), so the simplest model uses `cell = y * 40 + x` inside each plane area and wraps from x = 39 to the next row. If the chip really increments the 24-bit value V by one, rows would be 64 cells apart, and then the 1000-cell lines would not look like 25 rows of 40; this contradicts the data.
3. **Form L and form P:** treat both as plain 24-bit addresses into the same memory. Writes to form L pages are invisible until copied (command 0x11), except for the mirror writes when `page == 0x851F`. A first model can ignore the L/P difference and render the page the firmware draws last.
4. **Copy command 0x11:** copy from start (0x08-0x0A) to end (0x0B-0x0D, only low 3 bits of reg 0x0C and reg 0x0D matter in the observed uses) into the destination (0x10-0x12), one plane at a time. This is a guess from section 4.3 and needs the loop order of 0x028C0E (6 planes per call, 2 blocks of registers each).
5. **Rendering:** per cell: plane 0 = character (font unknown, the glyph shapes are in the chip), plane 2 = colours. Row pairs with the same text (flag = 0 writes) are probably double-height characters (guess).
6. **Status:** reading reg 0x24 must return bit 0 = 0. The control cell of 4.5 (field 0, y 6, x 0x10, plane 0) must clear bit 2 after the firmware sets it, or the firmware polls about 20000 times and then goes on (0x028516 loop ends after `0x4E1F` tries; no hang there).
7. **Reads:** 0x03DADE returns one cell from the address that the last 0x30 frame set; the firmware compares it with marker characters 0xD0, 0xD1, 0xD2, 0x7F, 0x24. A model must keep every written character, including ones outside the visible area, because the menu code reads the column left of a field.

### 7.3 What I cannot tell

- The chip's real address decoding (whether form L and form P share memory) and the auto-increment rule.
- The meaning of plane 1, 3, 4 and 5 bits, and of 0xFF in plane 0.
- The meaning of commands 0x00, 0x01, 0x06-0x09, 0x17, 0x20, 0x29, 0x2F, 0x32, 0x36 (only their register set-ups are known).
- The meaning of reg 0x14, 0x15, 0x22 values.
- Which chip it is. The 0x44 device byte, the register set and the one-hot plane address do not match anything I know for the SDA 5273 (guess only: some custom OSD/teletext controller). No datasheet was used.
- The code that reads block 0x004884 and what the pointers in 0x009CE2-0x009D29 and the screen-record pointers +0x06/+0x0A/+0x0E lead to.
