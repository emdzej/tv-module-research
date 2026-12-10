# 86945298 SW12: the display generator (OSD) and the graphic accelerator

Source: the SDA 6000 user's manual chapter 10 (`../../../ref/datasheets/SDA6000_M2_users_manual_v2.1.txt`), `../full.asm`. **Fact** = manual or listing, **(guess)** = interpretation.

## 1. What the chip offers (manual)

- **Two layers** (frame buffer 1 and frame buffer 2) plus a screen background, combined in display modes (SAR `DMODE`); pixel formats 1/2/4/8-bit CLUT and 16-bit (4:4:4:2 / TTX, 5:6:5); two CLUTs.
- **Transparency over the video**: SAR `SBTL` makes the screen background transparent under layer areas, `STR` sets the background transparency outside them; transparent layer pixels show the video (the TV or camera picture) underneath. So a graphic overlay on the camera picture is a hardware feature, as long as the display is locked to that video's sync.
- The **graphic accelerator (GA)** executes 32-bit instructions (GAIs) from a list in SDRAM. Opcode = bits 31-28:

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

- Registers (ESFR): GPRGCRL / GPRGCRH 0xF1A4 / 0xF1A6 (list address and instruction count), DGCON (EADG memory access, EODG output enable, STGA start, GABSY busy), PXDEL 0xF198, sync and timing SCR 0xF1A8, VLR 0xF1AA, HPR 0xF1AC, SDV 0xF1AE, SDH 0xF1B0, HCR 0xF1B2, DACCON 0xF1B4, PFR 0xF1B6. Interrupts: GA finished (vector 0x20), display H / V sync (0x39 / 0x3A).

## 2. In the firmware

| Function | What |
|---|---|
| `0x0ED564 (R8:R9 = list address, R10 = high field)` | start the GA: GPRGCRH = `R10 << 7 | (address >> 17) & 0x7F`, GPRGCRL = `(address >> 1) & 0xFFFE` (word address), then bit 2 of 0xFEFA (**(guess)**: DGCON.STGA) |
| `0x0ED59E` | the same, but only sets 0xC0858A = 1 instead of starting when ESFR 0xF03C reads 2 (**(guess)**: GA still busy, start deferred to the GA-finished interrupt) |
| `0x0B75F0` / `0x0B7646` | callers of the two above (queue a list) |
| `0x0B74D6` (38 callers) | run a GAI list: the common entry of the drawing primitives (**(guess)**: the "Gdi" layer named in the task table) |
| `0x0ED630`, `0x0ED656`, `0x0ED6DC` | interrupt bodies: GA finished, V-sync, H-sync (`rtos_tasks.md`) |
| tasks `osd` 0x0ECBD6, `TVosd` 0x0E74A4, `ttx_control` 0x09C354 | the OSD, the TV screens, teletext |

## 3. For a PDC overlay

- The hardware can draw real graphics (bars, a car outline, arcs) in a layer and leave the rest transparent over the camera video.
- Open before designing it: which layer and pixel format the firmware uses on the camera screen, where its frame buffers sit in SDRAM, and whether the display is locked to the camera's sync while the camera shows (on SW11 the overlay needed the OSD locked to the camera video). These are easiest to capture **at run time** (an emulator or a trace of the GAI lists and SAR / FBR / DBR values written while the camera picture shows) rather than statically; the immediate values in the listing are too ambiguous to sort GAIs by opcode reliably.
- Drawing primitives to reuse: the callers of `0x0B74D6` (not yet named one by one).
