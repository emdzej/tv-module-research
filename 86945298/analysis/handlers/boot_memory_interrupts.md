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
- 0x80xxxx over diagnosis shows the flash + 0x20000: the SDRAM copy of the image made by the boot code (section 2, step 8), which the CPU executes through REDIR = 0x4004.

Bench reads 2026-12-10 (job 06 mode 2, reads only): CPU 0x410000 shows the image header (file 0x020000) and 0x420000 shows file 0x030000, so the XBUS view is `static address = CPU address - 0x400000` and confirms `static = file - 0x10000` above 0x18000. CPU 0x400000, 0x500000, 0x510000 and 0x110000 read FF: no static memory answers at static 0x100000 and up, and nothing wraps. REDIR reads 0x4004, which only the boot fallback writes (0x001108; every other access saves and restores it). Open contradiction: that fallback copies from CPU 0x110000, which reads FF over diagnosis, yet SDRAM 0x800000 holds a valid image (file 0x020000 and up). Either the boot code sees a different mapping at that point, or the diagnostic read handles that segment differently.

## 2. Boot

1. **Reset** (vector 0 = `JMPS 00:6000`): watchdog off, PSW = 0, XPERCON = 3, XADRS1/2 = 0x0E03 / 0x0E83 (on-chip XRAM windows 0xE000-0xE7FF / 0xE800-0xEFFF), XBCON1/2 = 0x05BF, BUSCON0 = 0x15B7, SYSCON = 0x844C, P7 = 0x100 (ESFR), stack 0xFA0C-0xFC00.
2. If `CSP < 0x80`: SDRAM set-up through EBIDIR / EBICON (0xF1BE / 0xF1BC; the "EBI direct mode" commands, waiting for EBICON to report 7 or 0xF), with T6 delays.
3. DPP0-2 = 0, 1, 0x302; CP = 0xFC00; `EINIT`.
4. RAM initialisation from two tables: 0x0061CC (records: clear / fill / bit clear) and 0x004000 (records: copy bytes from flash to RAM, with DPP3 page changes).
5. `PSW |= 0x800`, `JMPS 00:1052`.
6. **0x001052**: REDIR = 0, then `0x000F16`, which copies 0x200 bytes of code from flash 0x000F72 into internal RAM at 0xF60E once (flag 0x840D = 3) and calls it there. That routine scans REDIR1 values 1-0x1F: for each it reads the word pair at 0xFF:FFFC and compares it with `0x3003, 0x3132` (bytes `03 30 32 31`, the marker that also sits in the image header at 0x010006 / 0x020006). It returns the address of the first bank with the marker.
7. If the result is in 0x020000-0x110000: copy the interrupt stub table (0x200 bytes) from flash 0x021000 to SDRAM 0x801000, then jump to 0x021000 (`JMPS 02:7000`, the application entry). The vectors are `JMPS 80:(1000 + 4n)`, so they land in that SDRAM copy.
8. Otherwise (no marker found): copy 0x3C blocks of 16 KB (960 KB) from CPU 0x110000 upward to SDRAM 0x800000, set REDIR = 0x4004 and jump to 0x80:1000. **This is the path this module actually takes** (bench 2026-12-10: REDIR reads 0x4004; it is written nowhere else), so the application runs from the SDRAM copy; SDRAM 0x800000 holds the bytes at file 0x020000, and instruction fetches in the redirected range come from SDRAM (consistent with file offset = CPU address for the code). Why the marker scan does not take the other branch, and why the diagnostic read of CPU 0x110000 returns FF while the boot copy reads the image there, is not worked out.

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

Which devices sit on which bus is not yet mapped. Known devices: 0x8A, 0x8E and the decoder (`../DISASSEMBLY.md` section 8), the EEPROM (task `eeprom`), and the I/O chip at 0xE0 / 0xE2 (`io_chip.md`).

## 5. Outputs and inputs through the I/O chip

The output routine `0x094BAA` and the input poll are not separate expanders: they are registers of one I/O chip at I2C 0xE0 / 0xE2, reached through messages to the I2C task. See `io_chip.md`.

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

## 8. Serial interfaces (is there a second UART?)

- **Hardware:** the SDA 6000 has one UART, ASC0 (P3.10 TxD0, P3.11 RxD0; also synchronous and IrDA modes), plus the high-speed synchronous SSC, the I2C master and the ADC (manual chapter 7). No second ASC.
- **Firmware:** ASC0 is used by the I-Bus driver (0x05F8xx-0x05FExx, tasks `IBUS_rx_int` / `IBUS_tx_int`, timer 4 for frame timing) and by the diagnosis handler (0x0886xx-0x0889xx), which can change the baud rate on the same line: S0BG 0x6C / 0x35 / 0x19 / 0x10 = about 9600 / 19200 / 38400 / 62500 baud at 33.3 MHz **(guess for the clock)**. Single other accesses: 0x006000 (reset), 0x06FFAE (one S0RBUF read), 0x0C392A and 0x0ECB76 (S0CON writes).
- **No software UART found:** no code samples a pin bit by bit on a timer. The SSC data registers are not used (the "SSC" hits in the listing are ESFR accesses under `EXTR`).
- **P2.12 / external interrupt 4 (`diag_int`)** is not a serial input: its handler (0x085FF4) only sets RAM 0xC080C4 = 1 and disables itself. `0x0854D4` (19 callers) enables it (`0x0847B2`), waits (`0x0212E0`) and checks the flag: an edge / activity test on that pin. What is wired to P2.12 is not known (board needed).
