# 86945298 SW12: the I/O chip at I2C 0xE0 / 0xE2 and the hardware configuration

Source: `../full.asm` (functions 0x093F2C-0x094F00), tables in `../../flash.bin`. **Fact** = read from the listing, **(guess)** = interpretation. The chip itself is **not identified** (needs the board).

## Access

- `0x093F2C (R8 = register, R9:R10 = buffer, R11 = count)`: write. Builds a message for the I2C task (allocated with `0x02120E(0xC, 3)`): word +2 = **0xE0** when the variant flag 0xC13FBC = 0, **0xE2** when it is 1; byte +4 = R8; +5 = 1; +6 = count; +8 = buffer. Posted to the mailbox whose id is at page 0x302 offset 0x187B. **(guess)**: 0xE0 / 0xE2 is the chip's I2C address and R8 a register number.
- `0x09404C`: the matching read. `0x09416C` / `0x094266`: write / read of one register with the address taken from a variable (callers pass `MOVBZ R8, 0xC13Fxx`).
- `0x094BAA (R8 = port 1, 2 or 3, R9 = mask, R10 = value)`: read-modify-write of an output register through the shadows 0xC13FE8 / 0xC13FE9 / 0xC13FEA. 64 callers (job 0x1C, 0x085690, ...).

## Variant detection (0x094360)

Reads one byte from register 3. If its high nibble is 1, the variant flag 0xC13FBC = 0, otherwise 1. Then the table at 0x036984 fills about 37 RAM bytes with register numbers, one column per variant (`io_chip_table.txt`). Examples: the three output registers (0xC13FC1 / 0xC13FBF / 0xC13FBE) are 0x1C / 0x1D / 0x1E in variant 0 and 3 / 4 / 5 in variant 1. So two chip revisions or two board revisions are supported with different register maps **(guess)**.

Finally register (0xC13FBA) is read into 0xC13FC5 (high nibble kept).

## Hardware configuration in EEPROM (ids 0x157-0x169)

Tables at 0x036774 (variant 1) and 0x036884 (variant 0), 16-byte records: EEPROM id, RAM pointer of the register number, minimum, maximum, default, RAM pointer of the value, flags. `0x094412` loads each id (range-checked, default on error) and writes it to the chip; `0x094D20` reads registers back and saves them (`eeprom_write`). Values on this module:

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

(The variant-0 table has 0x167-0x169 in place of 0x160-0x163.)

## Inputs

`0x0945B4` reads register (0xC13FC8) = 0x11 in variant 0, keeps bit 7 in 0xC13FC4 and runs a small state machine on the byte in 0xC13FEC (values 0x10-0x14), toggling bit 5 of the register (0xC13FC6) through the shadow 0xC13FE2. Which input is the reverse / camera trigger is **not yet found**: no code path from these inputs to `camera_on` (0x06D612) or to the decoder input select is known; `camera_on` is reached only from diagnostic job 0x9C (`boot_memory_interrupts.md` section 7).

## Open

- The chip at 0xE0 / 0xE2 is the Atmel T8UG2022CBX "KONGO2 LEAR" (board photo, `../../hardware.md`), a Lear custom part with its own crystal; no public datasheet, so the register table has to be decoded from the firmware and the bench.
- Which of its pins is wired to the camera trigger and which task polls it.

## The camera trigger wire (2026-12-10)

The owner confirms that on this module the reverse camera is switched by the stock **trigger wire**. In the SDA 6000 firmware no code samples such an input and switches the picture: there is no interrupt for it (`boot_memory_interrupts.md` sections 3 and 8), no port poll, and no I-Bus reverse check; `camera_on` (0x06D612) is reached only from job 0x9C and the id 0x62 restore. The flag 0xC13953, read next to the camera flag in every video decision, is never written by name or through a pointer.

The I/O chip is handled by the RTOS task `kongo` (entry 0x094EF2, `rtos_tasks.md`). Its request 0x83 reads the registers in 0xC13FE7 and 0xC13FCF (0x15 in variant 0) and answers 1 when bit 1 of the second is set or the first's high nibble is 0xA or more: a status query (**(guess)**: signal present / reverse active).

**Hypothesis (unverified):** the trigger wire goes to the I/O chip, which switches the video itself (and may be a microcontroller with its own firmware); the main firmware only reads its status. Needs the board: the chip's marking and where the trigger pin's trace goes.

Candidates checked and ruled out as the trigger input (2026-12-10):

- `0x0945B4` is not an input: it **sets the source mode** in the I/O chip (R8 = mode code from RAM 0xC14012; sets or clears bit 7 of register 0x11, rewrites the two configuration registers via `0x09457A`, and on variant 1 sets bit 5 of register (0xC13FC6) for modes 0x10-0x14). So the I/O chip is more likely an **AV / video switch** than a trigger input.
- The ADC: its result registers (ADDAT1/2 at 0xFEA0/0xFEA2) are never read; the `ADD R4, #0xFEA2` hits at 0x0AEC62 etc. are 32-bit address arithmetic.
- P2.12 (EX4, `diag_int`): its only user, the edge test `0x0854D4`, is called 19 times from one function, `0x085690`, which toggles the I/O chip outputs between the tests (a loopback self-test **(guess)**, reached through a jump table, probably a diagnostic test job). Not the trigger.

The bench module's stock firmware (SW11) read the trigger wire from a PCF8574A pin over I2C. In SW12 nothing equivalent was found, which is why the I/O chip (or analog hardware around it) switching the video by itself remains the working hypothesis.
