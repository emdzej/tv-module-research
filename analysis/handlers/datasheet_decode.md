# TDA8376 and TEA6420 traffic decoded with the datasheets

Sources: `ref/datasheets/35-PHILIPS-TDA8376.pdf` (TDA8376; TDA8376A, objective specification, 1996 Jan 26, pages 12-16: slave address, subaddress table, bit tables) and `ref/datasheets/TEA6420.pdf` (STMicroelectronics, pages 4: software specification). Firmware facts come from `peripherals.md` sections 2.2 and 2.3 and from `dump-1.bin`. Anything marked **(guess)** is my inference.

This file replaces the "(guess)" columns in `peripherals.md` sections 2.2 and 2.3 where the datasheets settle them.

## 1. TDA8376 (slave 0x8A write, 0x8B read)

### 1.1 What the datasheet confirms about the bus use

| Datasheet | Firmware |
|---|---|
| Slave address 8A (write) / 8B (read), auto-increment through subaddresses | `0x01E592` sends 0x8A, subaddress 0, then one byte per table record without a stop. |
| Start-up procedure: read the status bytes until POR = 0, then send all subaddress bytes; refresh the same way if POR = 1 again | The write is skipped while status byte 0 bit 7 is set; that bit is POR (output status byte 00: POR, FSI, STS, SL, XPR, CD2, CD1, CD0). |
| Valid subaddresses 00 to 13 (TDA8376) or 00 to 16 (TDA8376A) | The table has records for 0x00 to 0x16 and the write loop stops at index 0x17. Subaddress 0x16 is the vertical zoom (VX, 76A), a TDA8376A register, but the firmware sends 0 to registers 0x13-0x16, which would be harmless on the plain TDA8376. So the write does **not** prove the A variant. The board marking in notes.md says TDA8376H. The A variant would show in status byte 01 bit 4 (AFA), which the firmware does not read. |
| Output status byte 00 bit 4 = SL (phase 1 lock indication) | `0x01E8E8` reads two status bytes repeatedly and counts how often bit 4 of the first is set: a **lock indicator for tuning** (the sync lock bit). |

### 1.2 The register file (flash 0x1011E), decoded

The default byte of each record, decoded with Table 1 (input status bits) and tables 3-26 of the datasheet:

| Sub | Default | Datasheet function | Decoded default | Firmware use |
|---|---|---|---|---|
| 00 | 0x03 | Source select: INA INB INC IND FOA FOB XA XB | INA INB = 00 (CVBS internal), INC IND = 00 (PIP CVBS internal), FOA FOB = 00 (phase 1 normal), XA XB = 11 (**3.6 MHz on pin 33 and 4.4 MHz on pin 34**: the two crystals on the board) | RAM 0xC445, set by the mode setter `0x01E78A` (below) |
| 01 | 0x92 | Decoder mode: FORF FORS DL STB POC CM2 CM1 CM0 | FORF FORS = 10 (forced 50 Hz), DL = 0 (interlace), STB = 1 (normal, not standby), POC = 0 (sync active), CM = 010 (forced PAL 4.4 MHz) | RAM 0xC47C, chosen by the TV standard (1.4) |
| 02 | 0x20 | **Hue** (6 bits, A5-A0) | 0x20 (centre) | menu "Farbton" |
| 03 | 0x27 | Horizontal shift | 0x27 | job 0x1C sub 0x52 (service adjustment) |
| 04 | 0x1F | E-W width | mid | constant |
| 05 | 0x1F | E-W parabola/width | mid | constant |
| 06 | 0x1F | E-W corner parabola | mid | constant |
| 07 | 0x1F | E-W trapezium | mid | constant |
| 08 | 0x1F | Vertical slope; **bit 7 = NCIN** (vertical divider: 1 = switched to search window) | slope 0x1F, NCIN = 0 (normal) | bit 7 set by `0x01E8A8` while tuning and cleared after lock: the vertical divider is put into the **search window while the tuner scans** |
| 09 | 0x29 | Vertical amplitude; bit 7 VID (video identification mode), bit 6 LBM (long blanking mode) | amplitude 0x29, VID = 0, LBM = 0 | constant |
| 0A | 0x9F | S-correction; bit 7 HCO (EHT tracking), bit 6 EVG (vertical guard, RGB blanking) | S-correction 0x1F, HCO = 1 (EHT tracking on vertical and E-W), EVG = 0 | bit 6 (EVG) is set or cleared by `0x01E8C8` (set at start-up, then cleared by the caller at 0x024184): vertical-guard RGB blanking |
| 0B | 0x1F | Vertical shift; bit 7 SBL (service blanking), bit 6 PRD (overvoltage mode) | shift 0x1F, SBL = 0 (off), PRD = 0 (detection) | constant |
| 0C | 0x1F | White point R; bits 7-6 EXP, CL (vertical deflection, TDA8376 only) | 0x1F, EXP = CL = 0 (normal) | constant |
| 0D | 0x5F | White point G; bit 6 CVS (Y-input mode) | 0x1F, **CVS = 1 (switched to CVBS mode)** | constant |
| 0E | 0x1F | White point B; bit 7 MAT (PAL/NTSC matrix) | 0x1F, MAT = 0 (adapted to the standard) | constant |
| 0F | 0x86 | Peaking: YD3-YD0 = Y delay, A3-A0 = peaking | YD3 = 1 (Y delay 160 ns), peaking = 6 | job 0x1C sub 0x54 |
| 10 | 0x1F | **Brightness**; bit 7 RBL (RGB blanking), bit 6 COR (noise coring) | 0x1F (of 0-63), RBL = 0, COR = 0 | menu "Helligkeit" |
| 11 | 0x1F | **Saturation**; bit 7 IE1, bit 6 IE2 = enable fast blanking RGB1 / RGB2 | 0x1F, IE1 = IE2 = 0 | menu "Farbe"; **mode 1 forces IE1 = IE2 = 1** (1.3) |
| 12 | 0x1F | **Contrast** | 0x1F | menu "Kontrast" |
| 13-15 | 0x00 | spare | | constant |
| 16 | 0x00 | Vertical zoom (VX, 76A) | 0 | constant |

So the picture-adjustment registers I named from the menu labels are confirmed: hue 0x02, brightness 0x10, saturation 0x11, contrast 0x12. Registers 0x03-0x0E are the deflection and white-point set-up, which a TV chip used as a video-input module does not need (the module has no CRT: the geometry bytes are left at their mid values). The vertical-slope and vertical-guard bits are the only ones the firmware changes at run time.

### 1.3 The source-select modes (0x01E78A, record at flash 0x100F6)

`0x01E78A(mode 0..5)` loads RAM 0xC445 (register 0x00) from a record at flash 0x100F6: a far pointer to RAM 0xC445 (`45 04 03 00`) followed by the 6-entry list at flash 0x100FA: `03 5B F3 03 03 03`.

| Mode | Value | Decoded (Tables 3-6) |
|---|---|---|
| 0 | 0x03 | CVBS internal (the tuner), PIP CVBS internal, phase 1 normal, both crystals |
| 1 | 0x5B | INA INB = 01 (CVBS external), INC IND = 01 (PIP CVBS external), FOA = 1 (phase 1 fast), both crystals. **Also forces IE1 = IE2 = 1 in register 0x11** (fast blanking RGB1 and RGB2 enabled). This is the **external video / OSD-insert mode.** |
| 2 | 0xF3 | INA INB = 11 (S-VHS), INC IND = 11 (S-VHS PIP), phase 1 normal, both crystals: **the S-VHS input** |
| 3, 4, 5 | 0x03 | same as mode 0 |

Mode 5 is "no change" in the firmware. Which physical connector each of modes 1 and 2 is on the board is not visible in the code.

### 1.4 The TV standard to decoder mode (0x01E726, list at flash 0x1010A)

`0x01E726` indexes the high nibble of RAM 0x8481 (the TV standard class, 0-5) into the list `92 55 95 93 51 91` (the record at flash 0x1010A is a far pointer to RAM 0xC47C, the list follows at 0x1010E), which becomes register 0x01. Decoded with Tables 7, 8, 9, 11:

| Class | Value | Field | Interlace | Colour decoder | Standard (names are my reading of the decoder bits, guess) |
|---|---|---|---|---|---|
| 0 | 0x92 | forced 50 Hz | interlace | forced PAL 4.4 MHz | PAL (B/G, I, D/K and similar) |
| 1 | 0x55 | forced 60 Hz | interlace | forced PAL 3.6 MHz (pin 33) | PAL 60 Hz (PAL-M) |
| 2 | 0x95 | forced 50 Hz | interlace | forced PAL 3.6 MHz (pin 33) | PAL 50 Hz with 3.58 MHz subcarrier (PAL-N) |
| 3 | 0x93 | forced 50 Hz | interlace | forced SECAM | SECAM |
| 4 | 0x51 | forced 60 Hz | interlace | forced NTSC 3.6 MHz | NTSC (M) |
| 5 | 0x91 | forced 50 Hz | interlace | forced NTSC 3.6 MHz | NTSC at 50 Hz (NTSC with 50 Hz fields) |

All six have STB = 1 (normal operation) and POC = 0 (sync active). The standard class is the high nibble of the code in the 17-entry TV standard table at 0x10228 (section 4.2 of `peripherals.md`). Which named standard ("PALBG", "PALMAR", "NTSC-MEUR", ...) belongs to which class follows from that table; the six classes themselves are now decoded.

## 2. TEA6420 (slave 0x98)

### 2.1 What the datasheet says (page 4, software specification)

- Chip address 0x98 with the ADDR pin low, 0x9A with it high. The firmware uses only 0x98.
- **One data byte per command:** bit 7 X (don't care); **bits 6-5 = Q1 Q0 = output select** (00 = output 1, 01 = output 2, 10 = output 3, 11 = output 4); **bits 4-3 = G1 G0 = gain** (00 = 6 dB, 01 = 4 dB, 10 = 2 dB, 11 = 0 dB); **bits 2-0 = I2 I1 I0 = input select** (000 = input 1, 001 = input 2, 010 = input 3, 011 = input 4, 100 = input 5, 101 = mute).
- 5 stereo inputs, 4 stereo outputs.

### 2.2 The firmware's two bytes (0x01EC6C), decoded

`0x01EC6C` sends two single-byte transactions:

1. `0x8468 | 0x843B | 0x20`: bit 5 set, bit 6 clear, so **output 2**.
2. `0x8468 | 0x843F`: bits 6-5 clear, so **output 1**.

(In `peripherals.md` I guessed these as "output 1 first". The datasheet says the first is output 2.)

| Variable | Value | Meaning |
|---|---|---|
| 0x8468 | 0x18 | gain bits G1 G0 = 11: **0 dB** |
| 0x8468 | 0 | gain bits = 00: **6 dB** (used when 0x844C = 1 with `0xFD00.3` clear, 0x8418 != 0xC4 and the standard class is neither 0 nor 3) |
| 0x843F (output 1) | 2 / 5 / 0 | **input 3** / **mute** / **input 1** |
| 0x843B (output 2) | 1 / 3 (and the same 2 / 5 / 0 as output 1 in the 0x844C = 1 case) | **input 2** / **input 4** (or input 3 / mute / input 1) |
| start-up (0x01EB4A) | 0x843B = 3, 0x843F = 5 | output 2 = input 4, output 1 = **muted** |
| job 0x30 (output test) | both = 4 | both outputs = **input 5** |

Only outputs 1 and 2 are ever set, so two of the four outputs are used (probably one for the car's audio path and one for a second path, guess). The rules in `peripherals.md` section 2.3 give: output 1 follows the source state and the mute flags (`0xFD02.7` mute during tuning, `0xFD00.11` after lock), input 3 when `0xFD04.8` is set; output 2 is input 2 when the module is not in the bus-driven mode and input 2 or 4 otherwise.

### 2.3 What stays open

Which board signal each TEA6420 input (1-5) is wired to cannot be seen in the code: the tuner audio, the external audio inputs and the telephone/navigation audio are all candidates. It needs the board netlist or a measurement. The datasheet says the input DC level is 5 V and the matrix is 5 stereo inputs, which matches the TV-module role.

## 3. Consequence for the emulator and the docs

- A TDA8376 model needs: the 23-byte register file with auto-increment, a status byte 0 with POR (set after power-on, cleared by the first full write) and SL (lock) bits, and status byte 1. Setting SL on a delay after the standard changes would let the tuning code finish.
- A TEA6420 model needs only the one-byte decode above.
