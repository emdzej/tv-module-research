# I/O chip and camera

The I/O chip at I2C 0xE0 / 0xE2 is the Atmel **T8UG2022CBX "KONGO2 LEAR"** ([Hardware](/sw12/hardware)), a Lear custom part with its own crystal and no public datasheet. Its register map has to be decoded from the firmware and the bench. It is handled by the RTOS task `kongo` (entry 0x094EF2) and the functions at 0x093F2C-0x094F00. Interpretations are marked **(guess)**.

## Access

| Function | What |
|---|---|
| `0x093F2C` (R8 = register, R9:R10 = buffer, R11 = count) | write. Builds a message for the I2C task (allocated with `0x02120E(0xC, 3)`): word +2 = **0xE0** when the variant flag 0xC13FBC = 0, **0xE2** when it is 1; byte +4 = R8; +5 = 1; +6 = count; +8 = buffer. Posted to the mailbox at page 0x302 offset 0x187B. **(guess)**: 0xE0 / 0xE2 is the chip's I2C address and R8 a register number |
| `0x09404C` | the matching read |
| `0x09416C` / `0x094266` | write / read of one register with the address taken from a variable (callers pass `MOVBZ R8, 0xC13Fxx`) |
| `0x094BAA` (R8 = port 1, 2 or 3, R9 = mask, R10 = value) | read-modify-write of an output register through the shadows 0xC13FE8 / 0xC13FE9 / 0xC13FEA. 64 callers (job 0x1C, 0x085690, ...) |

## Variant detection

`0x094360` reads one byte from register 3. If its high nibble is 1, the variant flag 0xC13FBC = 0, otherwise 1. Then the table at 0x036984 (6-byte records: RAM pointer, register in variant 0, register in variant 1; full dump in [`io_chip_table.txt`](https://github.com/emdzej/tv-module-wiki/blob/main/86945298/analysis/handlers/io_chip_table.txt)) fills about 37 RAM bytes with register numbers, one column per variant. Example: the three output registers (0xC13FC1 / 0xC13FBF / 0xC13FBE) are 0x1C / 0x1D / 0x1E in variant 0 and 3 / 4 / 5 in variant 1. So two chip revisions or two board revisions are supported with different register maps **(guess)**.

Finally the register in 0xC13FBA is read into 0xC13FC5 (high nibble kept).

## Hardware configuration in EEPROM

Ids 0x157-0x169. Tables at 0x036774 (variant 1) and 0x036884 (variant 0), 16-byte records: EEPROM id, RAM pointer of the register number, minimum, maximum, default, RAM pointer of the value, flags. `0x094412` loads each id (range-checked, default on error) and writes it to the chip; `0x094D20` reads registers back and saves them (`eeprom_write`).

| Id | Register variable | Min-max, default | This module |
|---|---|---|---|
| 0x157 | 0xC13FF0 | 1B-1B, 1B | 1B |
| 0x158 | 0xC13FD9 | 00-12, 09 | 09 |
| 0x159 | 0xC13FDB | 00-FF, 5D | 5D |
| 0x15A | 0xC13FEF | 1C-1C, 1C | 1C |
| 0x15B | 0xC13FD8 | 98-A9, A0 | A0 |
| 0x15C | 0xC13FDA | 00-FF, C4 | C4 |
| 0x15D | 0xC13FBA | 00-FF, 02 | C2 |
| 0x15E | 0xC13FE3 | 00-FF, F9 | F9 |
| 0x15F | 0xC13FEE | 01-FF, 54 | 54 |
| 0x160 | 0xC13FE6 | 01-FF, 20 | 20 |
| 0x161 | 0xC13FC2 | 00-FF, 37 | 37 |
| 0x162 | 0xC13FED | 00-FF, B0 | B0 |
| 0x163 | 0xC13FF8 | 00-FF, C0 | C0 |
| 0x164 | 0xC13FE5 | 01-9B, 03 | 03 |
| 0x165 | 0xC13FCB | 01-9B, 05 | 05 |
| 0x166 | 0xC13FCE | 01-FF, 02 | 02 |

The variant-0 table has 0x167-0x169 in place of 0x160-0x163.

## Source mode and status

- `0x0945B4` **sets the source mode** in the I/O chip (R8 = mode code from RAM 0xC14012): sets or clears bit 7 of register 0x11, rewrites the two configuration registers through `0x09457A`, and on variant 1 sets bit 5 of the register in 0xC13FC6 for modes 0x10-0x14. So the I/O chip is more likely an **AV / video switch** than a trigger input.
- The `kongo` task's request 0x83 reads the registers in 0xC13FE7 and 0xC13FCF (0x15 in variant 0) and answers 1 when bit 1 of the second is set or the first's high nibble is 0xA or more: a status query **(guess: signal present / reverse active)**.

## Camera on and off

| Function | What |
|---|---|
| `camera_on` (0x06D612) | RAM 0xC13951 = 1, `0x097650` (sends `3B 04 F0 4F 00` to the monitor), `video_input_1_camera`, then message 0xAC to another task |
| `camera_off` (0x06D55A) | 0xC13951 = 0, `0x0976B2`, restores the previous input |
| `video_input_1_camera` (0x096174) | decoder FP 0x21 = 0x0401 (input 1) through `vdec_fp_write` 0x0955B0; called only from `camera_on` |
| `video_input_0` (0x096070) | FP 0x21 = 0x0400 |
| `video_input_2` (0x096022) | FP 0x21 = 0x0402; skipped while the camera or 0xC13953 is on |

`camera_on` and `camera_off` are reached only from diagnostic job 0x9C and from the start-up restore of EEPROM id 0x62.

## Job 0x9C: camera / AV picture, persistent

Handler 0x088CD2. Request `3F 04 ED 9C xx`, accepted only when RAM 0xC13938 > 1 (probably the ignition state):

| xx | Action |
|---|---|
| 0 | EEPROM id 0x62 := 0 (`0x085484`), then `camera_off` |
| 1, 2 or 4 | EEPROM id 0x62 := 1 (`0x085462`), then `camera_on` |

Replies A0, or A1 when the EEPROM write fails. The writes go through `eeprom_write` followed by the flush `0x0975E0`, so they are saved.

At start-up a message handler in `ibus_control` (around 0x06F824) reads id 0x62 (up to 5 tries) and sets 0xC13951 from it; on repeated failures it resets the CPU (`SRST`). This module: id 0x62 = 0.

::: danger Job 0x9C writes EEPROM persistently
Job 0x9C is a service switch, not a test toggle: it writes EEPROM id 0x62 and **keeps the camera / AV picture on across restarts until switched off**. It is not the reverse trigger. **It has not been run on this module.**
:::

## Video standard in camera mode

`video_standard_set` (0x095CB2, R8 = code) maps codes to FP 0x20 values (code 2 -> 1 NTSC M, code 4 -> 0 PAL B/G, others in the chain). While the camera flag 0xC13951 or 0xC13953 is set, the code comes from **EEPROM id 0x01 bit 3** (RAM 0xC1392A):

| Id 0x01 bit 3 | Code | Decoder FP 0x20 | 0x8A register 0x67 |
|---|---|---|---|
| set | 4 | 0 (PAL) | 0x131 (50 Hz) |
| clear | 2 | 1 (NTSC M) | 0xFF (60 Hz) |

The same bit as on [SW 11](/sw11/camera-audio). NCS country coding of id 0x01 never sets bit 3, so the default is NTSC. This module has id 0x01 = 0x00.

Register meanings are from the Micronas decoder family, not checked against a datasheet.

::: tip Stripes on the camera input
Stripes over a black picture on the camera input were caused by a missing video ground in the wiring, not by the coding. Tie the camera's video ground to ground first.
:::

## The camera trigger wire

On this module the reverse camera is switched by the stock **trigger wire**. In the SDA 6000 firmware no code samples such an input and switches the picture:

- no interrupt serves it ([Boot, memory and interrupts](/sw12/boot-memory#interrupt-vectors)), no port poll, and no I-Bus reverse check ([I-Bus](/sw12/ibus#reverse-gear));
- `camera_on` is reached only from job 0x9C and the id 0x62 restore;
- the flag 0xC13953, read next to the camera flag in every video decision, is never written by name or through a pointer.

Candidates checked and ruled out as the trigger input:

| Candidate | Why not |
|---|---|
| `0x0945B4` | sets the source mode in the I/O chip (above), not an input |
| the ADC | its result registers (ADDAT1/2 at 0xFEA0 / 0xFEA2) are never read; the `ADD R4, #0xFEA2` hits at 0x0AEC62 etc. are 32-bit address arithmetic |
| P2.12 (EX4, `diag_int`) | its only user, the edge test `0x0854D4`, is called 19 times from one function, `0x085690`, which toggles the I/O chip outputs between the tests (a loopback self-test **(guess)**, reached through a jump table, probably a diagnostic test job) |

The SW 11 firmware read the trigger wire from a PCF8574A pin over I2C. Nothing equivalent was found in SW 12.

::: warning Hypothesis (unverified)
The trigger wire goes to the KONGO2 I/O chip, which switches the video itself (and may be a microcontroller with its own firmware); the main firmware only reads its status. Needs the board: where the trigger pin's trace goes. Whether `camera_on` alone gives the same picture as the stock trigger wire is also open.
:::

## Open

- KONGO2's register map beyond what the firmware tables show.
- Which of its pins is wired to the camera trigger, and which task polls its status.
