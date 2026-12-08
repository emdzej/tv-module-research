# SDA 5273-2P (MEGATEXT) datasheet notes

Source: `ref/datasheets/SDA5273.pdf` (Siemens data sheet 1997-09-01, 30 pages, covers SDA 5273/75 and 5273-2/75-2; the file's PDF title says SDA5275P but the content covers the whole family). The board part is the SDA 5273-2P, P-LCC-68 package.

## What the datasheet gives

This is the short form: pin list, electrical characteristics, bus timing, DRAM timing, sync timing diagrams and an application circuit. **It has no register map and no command list** (only one register is named: R83 holds RGB-GAIN and RGB-LEVL). The register and command meanings still need the Siemens MEGATEXT software manual.

Features (page 1): 24 KB on-chip reconfigurable DRAM, 44160-bit character ROM, RISC processor with downloadable firmware, 64 of 4096 colours, full-screen display (64x32 or 80x24 positions), DRCS, pixel graphics, **"I2C / 3 wire UART-interface (1 Mbit/s)"**. External DRAM interface (A0-A11, RASQ, CASQ, WEQ, D0-D3) for page memory: this matches the "C4400CJ60" 1M x 4 DRAM noted in notes.md.

## Bus B is the M3L mode

The chip has two host interfaces on the same three pins SDA, SCL, I2CEN (pins 67, 66, 68 on the PLCC-68):

| Mode | I2CEN | Notes |
|---|---|---|
| I2C slave | high | up to 100 kHz |
| **M3L (3-wire UART-style)** | pulsed per byte | up to 1 MHz with a 20.48 MHz crystal, "specified in accordance with the USART interface of the SDA 30C162" |

This matches the firmware's bit-banged bus B (section 9 of DISASSEMBLY.md):

| Firmware (C165 pin) | M3L signal | Evidence |
|---|---|---|
| P3.9 data | SDA | bidirectional, LSB first |
| P3.13 clock | SCL | |
| P3.7 frame select | I2CEN | framing a byte; datasheet needs I2CEN-high time >= 1 us, set-up of SDA to I2CEN rising edge >= 400 ns |
| P3.15 ready input | SCL read back | the chip can hold SCL low after a complete byte ("WAIT condition", the master releases SCL and checks it, I2CEN low during the check). (guess) P3.15 is the sense input for that WAIT. |

Timing limits from the datasheet: SCL low and high >= 400 ns each, SDA input set-up to SCL falling edge >= 100 ns, hold >= 400 ns, SDA output changes 400-600 ns after SCL falling edge, WAIT asserted 500-750 ns after SCL rising edge. The firmware's bit-bang loops are far slower than these limits, so the timing is not a constraint for an emulator.

## What this settles and what stays open

- Settled: the OSD chip is a MEGATEXT SDA 5273-2P; bus B is its M3L serial mode (not I2C); the chip owns external page DRAM; the 40x25 cell-memory model in osd_format.md fits a teletext page-memory display with a 64x32 or 80x24 grid.
- (guess) The `0x44 0x30` prefix and the 0xC4 read form in the firmware messages are M3L address/direction bytes of the MEGATEXT protocol. The datasheet does not describe them.
- Still open: register numbers and bit meanings (0x08-0x15 groups, 0x24/0x25 status and command, plane layout), the DRAM address mapping, initialisation sequence meaning. Needed: the MEGATEXT SDA 5273 software or user manual.
