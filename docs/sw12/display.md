# Display generator

SW 12 has no separate OSD or teletext chip: the SDA 6000 itself carries a pixel display generator with a hardware graphic accelerator (GA), driven from SDRAM. This explains much of the firmware's size against SW 11, whose SDA5273 did teletext and a character OSD in hardware ([SW 11 OSD](/sw11/osd)). The video side (decoder and back end on I2C) is described at the end. Interpretations are marked **(guess)**.

## What the chip offers

Summarised from chapter 10 of the SDA 6000 user's manual.

- **Two layers** (frame buffer 1 and frame buffer 2) plus a screen background, combined in display modes (SAR `DMODE`). Pixel formats: 1/2/4/8-bit CLUT and 16-bit (4:4:4:2 / TTX, 5:6:5); two CLUTs.
- **Transparency over the video**: SAR `SBTL` makes the screen background transparent under layer areas, `STR` sets the background transparency outside them; transparent layer pixels show the video (TV or camera picture) underneath. A graphic overlay on the camera picture is therefore a hardware feature, as long as the display is locked to that video's sync.
- The **graphic accelerator** executes 32-bit instructions (GAIs) from a list in SDRAM. Opcode = bits 31-28:

| Opcode | GAI | Kind |
|---|---|---|
| 0xF | SAR screen attributes | global (executed in the V-sync area) |
| 0x8 / 0x9 | FBR / FSR frame buffer 1 address / size | global |
| 0xA / 0xB | DBR / DSR frame buffer 2 address / size | global |
| 0xC | DCR frame buffer 2 position | global |
| 0xD | CLR load CLUT1 / CLUT2 | global |
| 0xE | NOP | |
| 0x0 / 0x1 | CUR / CBR clipping | transfer |
| 0x2 / 0x3 | SDR / DDR source / destination descriptor | transfer |
| 0x4 / 0x5 / 0x6 | TSR / TDR / TOR source area, destination area, offset | transfer |
| 0x7 | TAR transfer attributes (starts the transfer) | transfer |

Registers (ESFR):

| Register | Address | Role |
|---|---|---|
| GPRGCRL / GPRGCRH | 0xF1A4 / 0xF1A6 | GAI list address and instruction count |
| DGCON | | EADG memory access, EODG output enable, STGA start, GABSY busy |
| PXDEL | 0xF198 | |
| SCR, VLR, HPR, SDV, SDH, HCR | 0xF1A8, 0xF1AA, 0xF1AC, 0xF1AE, 0xF1B0, 0xF1B2 | sync and timing |
| DACCON, PFR | 0xF1B4, 0xF1B6 | |

Interrupts: GA finished (vector 0x20), display H / V sync (0x39 / 0x3A).

## In the firmware

| Function | What |
|---|---|
| `0x0ED564` (R8:R9 = list address, R10 = high field) | start the GA: GPRGCRH = `R10 << 7 \| (address >> 17) & 0x7F`, GPRGCRL = `(address >> 1) & 0xFFFE` (word address), then bit 2 of 0xFEFA (**(guess)**: DGCON.STGA) |
| `0x0ED59E` | the same, but only sets 0xC0858A = 1 instead of starting when ESFR 0xF03C reads 2 (**(guess)**: GA still busy, start deferred to the GA-finished interrupt) |
| `0x0B75F0` / `0x0B7646` | callers of the two above (queue a list) |
| `0x0B74D6` (38 callers) | run a GAI list: the common entry of the drawing primitives (**(guess)**: the "Gdi" layer named in the task table) |
| `0x0ED630`, `0x0ED656`, `0x0ED6DC` | interrupt bodies: GA finished, V-sync, H-sync ([RTOS tasks](/sw12/rtos)) |
| tasks `osd` 0x0ECBD6, `TVosd` 0x0E74A4, `ttx_control` 0x09C354 | the OSD, the TV screens, teletext |

Teletext acquisition uses STRVBI / ACQISN (0xF1A0 / 0xF1A2) and the `VBIAcquisition` interrupt.

## For a PDC overlay

- The hardware can draw real graphics (bars, a car outline, arcs) in a layer and leave the rest transparent over the camera video.
- Open before designing it: which layer and pixel format the firmware uses on the camera screen, where its frame buffers sit in SDRAM, and whether the display is locked to the camera's sync while the camera shows (on SW 11 the overlay needed the OSD locked to the camera video).
- These are easiest to capture **at run time** (an emulator, or a trace of the GAI lists and SAR / FBR / DBR values written while the camera picture shows) rather than statically: the immediate values in the listing are too ambiguous to sort GAIs by opcode reliably.
- Drawing primitives to reuse: the callers of `0x0B74D6` (not yet named one by one).

## Video chips

The video processor is a Micronas VDP 3134Y ([Hardware](/sw12/hardware)). The SW 11 TDA8376 register map does not apply.

| Device | Access | Seen |
|---|---|---|
| I2C 0x8A | `i2c_write_8A` (0x0959C0: R8 = 0x8A, R9 = register, R10 = value, R11 = 2 bytes) | 16-bit registers 0x14, 0x15, 0x32, 0x4B-0x7E; init table 0x036F52 (34 entries). Register 0x67 = 0x131 or 0xFF with the 50 / 60 Hz standard, 0x15 = 0xA244 / 0xA644, 0x4B = 0x81 / 0x01 **(guess: display or scaler side)** |
| I2C 0x8E | `i2c_write_8E` (0x095BBC) | register 0x22 = 0x44 or 0x28 (EEPROM id 0x03 bit 5), 0x29 = 0x0800 / 0 |
| decoder FP registers | `vdec_fp_write` (0x0955B0: R8 = register, R9 = pointer, R11 = words), `vdec_reg_read` / `vdec_reg_write` (0x0B64C6 / 0x0B6520) | FP 0x20 = standard, FP 0x21 = input (0x0400 / 0x0401 / 0x0402), 0x13, 0x15, 0x130-0x13B, 0x148 (table 0x036F22); 0x0DC, 0x1DC, 0x2DC, 0x3DC, 0x440, 0x4A4 through the read / write pair |

The register set (FP 0x20 standard select, 0x21 input select, 16-bit FP addresses) is that of the Micronas VPC/VPX video decoder family **(guess: from the chip family, not checked against a datasheet)**. 0x8E as front end and 0x8A as back end of the VDP 3134Y is also a **guess** from the VDP 313xY family addressing.

`video_setup` (0x095D7E) reads EEPROM id 0x03 bit 5 to choose between two set-ups (0x8E register 0x22 = 0x44 or 0x28, plus three 0x8A registers 0x7E / 0x5B / 0x57), and clamps the picture settings (ids 0x171-0x174) to 100. Input and standard selection for the camera are on [I/O chip and camera](/sw12/io-chip#camera-on-and-off).
