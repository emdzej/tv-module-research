# TV module 86945298 HW02 SW12

Second module, read on the bench on 2026-12-10 over the I-Bus with diagnostic job 06 (reads only; nothing was written to the module).

Ident: `ED 0F 3F A0 86 94 52 98 02 02 05 13 27 04 09 12`: part 8 694 529 8, hardware 02, coding index 02, diagnosis index 05, bus index 13, week 27 of 2004, supplier 09 (Loewe), software 12.

| File | Size | sha256 | Contents |
|---|---|---|---|
| `flash.bin` | 1 048 576 | `7f5cf76a0f50a29fd6656106a74165fcd02928f9747eb56a063a439dff1e0384` | flash 0x000000-0x0FFFFF, job 06 mode 2 |
| `eeprom.bin` | 506 | `190e2e5014ce54c6d6d49d610dd3b4527c8bee1f5e9290b065a2920161944a4f` | EEPROM ids 0x000-0x1F9, job 06 mode 3 |

## How the files were read

- `flash.bin` is one full read (navx TV module page, 27 bytes per request) with the first bytes of segments 0x2-0xF read again. On this firmware a mode 2 read keeps the segment and wraps the 16-bit offset, so the first read got wrong bytes wherever a request crossed a 64 KB boundary. Those 15 places were re-read with requests that stop at the boundary. Every direct read taken earlier the same day matches the file.
- **0x00E000-0x00FFFF is FF in the file but was not read.** In segment 0 those addresses show the on-chip XRAM, internal RAM and SFRs, and no other address was found that shows the flash bytes there.
- The 0x10000-0x17FFF block is identical to 0x20000-0x27FFF in the module, not a read error.
- **Verified:** a second full read on 2026-12-10 (job 06 mode 2 only, 38 544 requests of at most 27 bytes, none crossing a 64 KB boundary, 0xE000-0xFFFF skipped) is byte-identical to `flash.bin` (same sha256).
- The EEPROM job refuses start ids 0x1FA and up, so the last six bytes of a 512-byte part (if that is what it is) could not be read.

## Differences from 86911221 SW11 (bench module)

- Job 06 modes 2 and 5 reply `ED (n+3) 3F n data`: the status byte is the count, not 0xA0. Mode 3 replies `A0`. At most 27 bytes per request. Mode 2 takes a full 24-bit address.
- 1 MB of flash, not 256 KB, with no mirror at 0x40000. File offset = CPU address for segments 0x0-0xF (937 of 998 far-call targets land on function starts).
- A different processor: an Infineon SDA 6000 "M2" (C166 core with teletext acquisition, a pixel display generator with a graphic accelerator and I2C on chip; IDMANUF 0x1828, IDCHIP 0x0002 read on the bench), and an RTOS with named tasks (`tuner_driver`, `video_switch`, `ibus_diagnose`, `MenuRxIbusProcess`...).
- A different video chip set: I2C device 0x8A with 16-bit registers (init table at 0x036F52), device 0x8E, and 16-bit FP-style register access through 0x0B64C6 / 0x0B6520. The bench module's TDA8376 register map does not apply.
- Other EEPROM layout. Ids loaded at start-up (function at 0x06D1xx): 0x00, 0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x27, 0x61, 0x63, 0xFF; identification at 0x54-0x5E as on SW11. Id 0x03 bit 5 selects between two video set-ups in 0x095D7E (0x8E register 0x22 = 0x44 or 0x28, plus three 0x8A registers).
- The NCS coding file is the same (TV2.C02, ids 0x00, 0x01, 0x05), but the meaning of the bits in this firmware is not yet traced.

## Camera path (from the disassembly)

- `0x06D612` turns the camera on: RAM `0xC13951` = 1, decoder input 1 (register 0x21 = 0x0401 through `0x0955B0`). `0x06D55A` turns it off.
- Both are called from diagnostic job **0x9C** (handler 0x088CD2): `3F 04 ED 9C xx`, xx = 0 off, 1, 2 or 4 on, accepted only when RAM `0xC13938` > 1 (probably the ignition state). **The job also writes EEPROM id 0x62** (1 = on, 0 = off) and the module restores that state at every start, so it is a persistent service switch, not a test toggle. Not run on the module. The reverse trigger (believed to be an expander pin) is not found yet.
- The video standard in camera mode is set by `0x095CB2`: while `0xC13951` (camera) or `0xC13953` is set, **EEPROM id 0x01 bit 3** chooses it. Set: decoder FP 0x20 = 0 (PAL) and 0x8A register 0x67 = 0x131 (50 Hz). Clear: FP 0x20 = 1 (NTSC M) and 0x67 = 0xFF (60 Hz). Same bit as on SW11. NCS country coding of id 0x01 never sets bit 3, so the default is NTSC. This module has id 0x01 = 0x00.
- Decoder: Micronas VPC/VPX-style FP registers (0x20 standard, 0x21 input; register table at 0x036F22), I2C chip 0x8A for the display side (init table 0x036F52). Register meanings are from the chip family, not checked against a datasheet.
- Bench note: stripes over a black picture on the camera input were caused by a missing video ground in the wiring, not by the coding.

Disassembly and analysis: `analysis/DISASSEMBLY.md` (listing `analysis/full.asm`, made with `tools/sw12/`).
