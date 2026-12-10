# 86945298 SW12: boot, memory mapping, interrupts and the RTOS

Source: `../full.asm`, `../../flash.bin`, the SDA 6000 user's manual (`../../../ref/datasheets/SDA6000_M2_users_manual_v2.1.txt`, section 4.5 for the mapping, the interrupt table in chapter 5, ESFR table in chapter 13). Addresses are CPU addresses (= file offsets). **Fact** = read from the listing or the manual, **(guess)** = interpretation.

## 1. Memory mapping (SDA 6000)

From the manual, section 4.5.1, applied to this board:

| CPU address | Goes to | Note |
|---|---|---|
| 0x000000-0x007FFF | static memory (flash) 0x000000-0x007FFF | boot segment |
| 0x008000-0x017FFF | internal memories, SFRs, XBUS peripherals (on-chip XRAM at 0xE000-0xEFFF, IRAM/SFRs 0xF000-0xFFFF) | not flash |
| 0x018000-0x40FFFF | static memory 0x008000-0x3FFFFF (PMBUS, code bus, read only) | **flash offset = CPU address - 0x10000** |
| 0x410000-0x7FFFFF | the same static memory through the XBUS (data bus) | lets code and data use two buses |
| 0x800000-0xFFFFFF | SDRAM | 0xC0xxxx / 0xC1xxxx = variables and stacks |
| segment 0xFF | remapped to the segment in REDIR1 (ESFR 0xF1CA, reset 0xFF) | the flash driver's command window (0xFF0AAA, 0xFF0554...) |

REDIR (ESFR 0xF1BA) redirects instruction fetches from a range of the ROM area, in 16 KB groups, to SDRAM at 0x800000 (`REDIR_UPPER` high byte, `REDIR_LOWER` low byte).

Consequences for the dump (`../../flash.bin` is the CPU view, read with job 06 mode 2):

- File 0x10000-0x17FFF is identical to 0x20000-0x27FFF. CPU 0x020000 is flash 0x010000; a read of CPU 0x010000 lands in the unmapped range and shows the same bytes. So this block is an **alias, not extra flash (guess, consistent with the mapping)**.
- File 0x18000-0x1FFFF (flash 0x008000-0x00FFFF) is blank.
- File 0x100000-0x10FFFF (flash 0x0F0000-0x0FFFFF, the top 64 KB sector) read FF over diagnosis.
- 0x80xxxx over diagnosis shows the flash + 0x20000: SDRAM holding a copy of the code (**fact** that it is SDRAM by the mapping; who copies it there is not found: the application never writes REDIR).

## 2. Boot

1. **Reset** (vector 0 = `JMPS 00:6000`): watchdog off, PSW = 0, XPERCON = 3, XADRS1/2 = 0x0E03 / 0x0E83 (on-chip XRAM windows 0xE000-0xE7FF / 0xE800-0xEFFF), XBCON1/2 = 0x05BF, BUSCON0 = 0x15B7, SYSCON = 0x844C, P7 = 0x100 (ESFR), stack 0xFA0C-0xFC00.
2. If `CSP < 0x80`: SDRAM set-up through EBIDIR / EBICON (0xF1BE / 0xF1BC; the "EBI direct mode" commands, waiting for EBICON to report 7 or 0xF), with T6 delays.
3. DPP0-2 = 0, 1, 0x302; CP = 0xFC00; `EINIT`.
4. RAM initialisation from two tables: 0x0061CC (records: clear / fill / bit clear) and 0x004000 (records: copy bytes from flash to RAM, with DPP3 page changes).
5. `PSW |= 0x800`, `JMPS 00:1052`.
6. **0x001052**: REDIR = 0, then `0x000F16`, which copies 0x200 bytes of code from flash 0x000F72 into internal RAM at 0xF60E once (flag 0x840D = 3) and calls it there. That routine scans REDIR1 values 1-0x1F: for each it reads the word pair at 0xFF:FFFC and compares it with `0x3003, 0x3132` (bytes `03 30 32 31`, the marker that also sits in the image header at 0x010006 / 0x020006). It returns the address of the first bank with the marker.
7. If the result is in 0x020000-0x110000: copy the interrupt stub table (0x200 bytes) from flash 0x021000 to SDRAM 0x801000, then jump to 0x021000 (`JMPS 02:7000`, the application entry). The vectors are `JMPS 80:(1000 + 4n)`, so they land in that SDRAM copy.
8. Otherwise (no marker found): copy 0x3C blocks of 16 KB (960 KB) from CPU 0x110000 upward to SDRAM 0x800000, set REDIR = 0x4004 (CPU 0x10000-0xFFFFF fetched from SDRAM) and jump to 0x80:1000. **(guess)**: a second image slot above the first 1 MB, for a larger flash or for an update; on this module that area reads FF.

The boot segment also holds the flash driver (0x0004A8-0x000C84; copy at 0x0985xx-0x098Dxx): AMD command set (`AA 55 A0` program, `AA 55 80 AA 55 30` sector erase, `AA 55 90` autoselect, `F0` reset) through segment 0xFF, ready/busy on P3.5, 19-sector loop (= Am29F800BB bottom boot, **probable**).

## 3. Interrupt vectors

Every slot n of the vector table (0x000-0x1FF) is `JMPS 80:(1000 + 4n)` = the SDRAM copy of the stub table at 0x021000. A stub is either `JMPS` to a handler or `CALLS 02:2CAC`. `0x022CAC` is `PUSH R4; MOV R4, #0x3C; JMPA 0x022774`: the default handler for an unused interrupt, which saves the state (0xBCB4-0xBCBC) and goes to 0x022DA0. Used vectors:

| Vector | Source (SDA 6000) | Stub -> handler | RTOS id, control block | Name (task table) | Body |
|---|---|---|---|---|---|
| 0x00 | reset | 0x027000 | | | application entry |
| 0x07 | software TRAP 7 | 0x022B0A | | | saves a full task context (R4-R7, DPP0/2, MDC/MDH/MDL, SP) into the control block in R6: the RTOS context switch / system call **(guess for the exact role)** |
| 0x1C | external interrupt 4 (EX4IC) | 0x022F6A | 9, 0x90B2 | `diag_int` | 0x085FF4 |
| 0x20 | graphic accelerator finished (GAFIC) | 0x022EEE | 5, 0x8FB2 | `GdiAcceleratorReadyInterrupt` | 0x0ED630 |
| 0x23 | timer 3 (T3IC) | 0x022486 | | | RTOS tick **(guess)**; T2/T3 set up at 0x022FA8 (reload 0xD7B1, T3IC = 0x47) |
| 0x24 | timer 4 (T4IC) | 0x022EB0 | 4, 0x8F72 | `IBUS_T4_int_process` | 0x09E800 |
| 0x2A | ASC0 transmit | 0x022E72 | 3, 0x8F32 | `IBUS_tx_int` | 0x05FC40 |
| 0x2B | ASC0 receive | 0x022E34 | 2, 0x8EF2 | `IBUS_rx_int` | 0x05FB24 |
| 0x39 | display horizontal sync (HSDISIC) | 0x023004 | (8), 0x9072 | `GdiHorizontalSyncInterrupt` | 0x0ED6DC, ends with `RETI` (no RTOS exit) |
| 0x3A | display vertical sync (VSDISIC) | 0x022FE0 | (7), 0x9032 | `GdiVerticalSyncInterrupt` | 0x0ED656, ends with `RETI` |
| 0x3B | acquisition (ACQIC) | 0x022F2C | 6, 0x8FF2 | `VBIAcquisition` | 0x05FFEA |
| 0x46 | I2C data transfer (I2CTIC) | 0x022DF6 | 1, 0x8EB2 | `i2c_int` | 0x09B192 |

The ids and control blocks (0x40 bytes apart from 0x8EB2) follow the order of the first nine names in the task table at 0x024300, so the table lists the interrupt handlers first, then the tasks.

RTOS interrupt entry (all handlers with an id): `ADD CP, #0x20` (new register bank), save DPP0 / MDC / MDH / MDL, save and set the current-handler byte 0xBC7A and the current control block 0xBC7C, switch SP to the stack in the control block (+0x0E), call the body, then `JMPS 02:266A`, the common exit that may switch tasks.

## 4. I2C buses

| Bus | Pins | Driver | Note |
|---|---|---|---|
| hardware I2C (on chip) | P3.0 SCL, P3.1 SDA | set-up 0x09AA7C (XBUS registers 0xE810-0xE816, CC14IC), interrupt 0x46 | task `hw_i2c`, interrupt handler `i2c_int` |
| software I2C | P6.3 SCL, P6.4 SDA | bit routines at 0x09CF7E-0x09CFC0 | task `sw_i2c_1` |

Which devices sit on which bus is not yet mapped. Known devices: 0x8A, 0x8E and the decoder (`../DISASSEMBLY.md` section 8), the EEPROM (task `eeprom`), and I/O expanders (section 5).

## 5. I/O expanders (outputs)

`0x094BAA (R8 = port 1, 2 or 3, R9 = mask, R10 = value)` updates a shadow byte (port 1: 0xC13FE8, port 2: 0xC13FE9, port 3: 0xC13FEA) and writes it to the device whose address is in 0xC13FBE / 0xC13FBF / 0xC13FC1 with `0x093F2C (device, buffer, 1)`. 64 callers, most in diagnostic job 0x1C (0x08732C) and in 0x085690. The address variables are filled at run time (not yet traced); the I/O module around 0x093F00-0x094F00 uses further bytes 0xC13FBC-0xC13FC8. The input side (where a reverse or camera trigger would be read) is **not yet found**.

## 6. Pins read directly

| Pin | Where | Role |
|---|---|---|
| P3.5 | flash driver (0x00053C, 0x00098C, 0x098616, 0x098A66) | flash ready/busy |
| P3.7 | I-Bus driver (0x05FB4C, 0x05FC4E) | I-Bus line sense |
| P3.1 | 0x09AABA | hardware I2C SDA (bus recovery) |
| P6.4 | 0x09CF7E-0x09D000 | software I2C SDA |

No interrupt is tied to a camera input (the only pin interrupt in use, EX4, is `diag_int`), so the trigger is polled.

## 7. Camera state and EEPROM id 0x62

- `camera_on` (0x06D612) and `camera_off` (0x06D55A) set and clear RAM 0xC13951 and switch the decoder input.
- Diagnostic job 0x9C calls `0x085462(0x62)` before `camera_on` and `0x085484(0x62)` before `camera_off`. These write **EEPROM id 0x62 = 1 / 0** (`eeprom_write`, then `0x0975E0`). So the job's state is persistent.
- At start-up (a message handler around 0x06F824) the firmware reads id 0x62 (up to 5 tries) and sets 0xC13951 from it; on repeated failures it resets the CPU (`SRST`).
- This module: id 0x62 = 0.

So job 0x9C is a service function that switches the camera / AV picture on and **keeps it on across restarts until switched off**; it writes the EEPROM. It is not the reverse trigger.
