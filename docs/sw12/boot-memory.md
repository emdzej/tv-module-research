# Boot, memory and interrupts

Addresses are CPU addresses (= file offsets in `flash.bin`). Facts come from the listing or the SDA 6000 manual; interpretations are marked **(guess)**.

## Memory mapping

From the SDA 6000 manual (section 4.5.1), applied to this board:

| CPU address | Goes to | Note |
|---|---|---|
| 0x000000-0x007FFF | static memory (flash) 0x000000-0x007FFF | boot segment |
| 0x008000-0x017FFF | internal memories, SFRs, XBUS peripherals (on-chip XRAM 0xE000-0xEFFF, IRAM / SFRs 0xF000-0xFFFF) | not flash |
| 0x018000-0x40FFFF | static memory 0x008000-0x3FFFFF (PMBUS, code bus, read only) | **flash offset = CPU address - 0x10000** |
| 0x410000-0x7FFFFF | the same static memory through the XBUS (data bus) | lets code and data use two buses |
| 0x800000-0xFFFFFF | SDRAM | 0xC0xxxx / 0xC1xxxx = variables and stacks |
| segment 0xFF | remapped to the segment in REDIR1 (ESFR 0xF1CA, reset 0xFF) | the flash driver's command window (0xFF0AAA, 0xFF0554...) |

**REDIR** (ESFR 0xF1BA) redirects instruction fetches from a range of the ROM area, in 16 KB groups, to SDRAM at 0x800000 (`REDIR_UPPER` high byte, `REDIR_LOWER` low byte).

### Consequences for the dump

- File 0x10000-0x17FFF is identical to 0x20000-0x27FFF. CPU 0x020000 is flash 0x010000; a read of CPU 0x010000 lands in the unmapped range and shows the same bytes. So this block is an **alias, not extra flash (guess, consistent with the mapping)**.
- File 0x18000-0x1FFFF (flash 0x008000-0x00FFFF) is blank.
- CPU 0x100000-0x10FFFF (flash 0x0F0000-0x0FFFFF, the top 64 KB sector) reads FF over diagnosis.
- 0x80xxxx over diagnosis shows the flash + 0x20000 (0x80 = segment 2 ... 0x8D = segment F): the SDRAM copy of the image made by the boot code, which the CPU executes through REDIR = 0x4004.

### Bench reads of the mapping

Job 06 mode 2, reads only:

| CPU address | Reads | Conclusion |
|---|---|---|
| 0x410000 | the image header (file 0x020000) | XBUS view: static address = CPU - 0x400000 |
| 0x420000 | file 0x030000 | confirms static = file - 0x10000 above 0x18000 |
| 0x400000, 0x500000, 0x510000, 0x110000 | FF | no static memory answers at static 0x100000 and up; nothing wraps |
| REDIR | 0x4004 | written only by the boot fallback (0x001108); every other access saves and restores it |

::: warning Open contradiction
The boot fallback copies the image from CPU 0x110000, which reads FF over diagnosis, yet SDRAM 0x800000 holds a valid image (file 0x020000 and up). REDIR 0x4004 needs exactly that: REDIR compares physical addresses, and physical 0x010000 = CPU 0x020000 maps to SDRAM 0x800000. Either the boot code sees a different mapping at that point, or the diagnostic read handles that segment differently. Not worked out.
:::

### Memory map of the image

```
0x000000-0x0001FF  vector table: slot 0 = JMPS 00:6000 (reset), slot n = JMPS 80:(1000 + 4n)
0x000300-0x0010FF  boot code (called from reset: 0x000F16, 0x001126, 0x001156)
0x0004A8-0x000C84  boot flash driver (copy at 0x0985xx-0x098Dxx)
0x006000-0x0061FF  reset / start-up
0x00E000-0x00FFFF  on-chip XRAM, internal RAM and SFRs while running; not readable as flash
0x010000-0x017FFF  alias of 0x020000-0x027FFF
0x020000-0x0200FF  image header (marker 03 30 32 31 at 0x020006)
0x021000-0x0211FF  interrupt stub table
0x024004-0x024537  RTOS task and interrupt table
0x028000-0x03FFFF  text and tables: five-language menus, TV standard and country lists,
                   video-chip init tables (0x036F22 decoder FP registers, 0x036F52 chip 0x8A)
0x02FFF0           version string ("...ersion 1.12.00")
0x040000-0x0FFFFF  application code (segments 4-F, almost fully used), with data runs at
                   0x40000-0x47459, 0x50186-0x54851, 0x63AD2-0x68187
0xC00000-0xC1FFFF  external RAM (stack and variables; most settings in 0xC139xx)
```

## Boot

1. **Reset** (vector 0 = `JMPS 00:6000`): watchdog off, P3.0 / P3.1 cleared, PSW = 0, then the bus and XBUS set-up:

   | Register | Value | Note |
   |---|---|---|
   | XPERCON (ESFR 0xF024) | 0x0003 | XBUS peripherals enabled |
   | XADRS1 / XADRS2 | 0x0E03 / 0x0E83 | on-chip XRAM windows 0xE000-0xE7FF / 0xE800-0xEFFF |
   | XBCON1 / XBCON2 | 0x05BF / 0x05BF | XBUS bus modes |
   | BUSCON0 | 0x15B7 | external bus (flash and RAM) |
   | SYSCON | 0x844C | |
   | P7 (ESFR) | 0x100 | |
   | SP / STKOV / STKUN | 0xFC00 / 0xFA0C / 0xFC00 | stack 0xFA0C-0xFC00 |

2. If `CSP < 0x80`: SDRAM set-up through EBIDIR / EBICON (0xF1BE / 0xF1BC; the "EBI direct mode" commands of the sequence at 0x00604C, waiting for EBICON to report 7 or 0xF), with timer T6 delays. Skipped when the code already runs from segment 0x80 or above.
3. DPP0-2 = 0, 1, 0x302; CP = 0xFC00; `EINIT`.
4. RAM initialisation from two tables: 0x0061CC (records: clear / fill / bit clear) and 0x004000 (records: copy bytes from flash to RAM, with DPP3 page changes).
5. `PSW |= 0x800`, `JMPS 00:1052`.
6. **Boot scan** at 0x001052: REDIR = 0, then `0x000F16` copies 0x200 bytes of code from flash 0x000F72 into internal RAM at 0xF60E once (flag 0x840D = 3) and calls it there. That routine scans REDIR1 values 1-0x1F; for each it reads the word pair at 0xFF:FFFC and compares it with `0x3003, 0x3132` (bytes `03 30 32 31`, the marker that also sits in the image header at 0x010006 / 0x020006). It returns the address of the first bank with the marker.
7. **Marker found** in 0x020000-0x110000: copy the interrupt stub table (0x200 bytes) from flash 0x021000 to SDRAM 0x801000, then jump to 0x021000 (`JMPS 02:7000`, the application entry).
8. **No marker found:** copy 0x3C blocks of 16 KB (960 KB) from CPU 0x110000 upward to SDRAM 0x800000 (copy loop at 0x0010B2), set REDIR = 0x4004 and jump to 0x80:1000.

**This module takes step 8** (REDIR reads 0x4004 on the bench, and nothing else writes that value). The application runs from the SDRAM copy; SDRAM 0x800000 holds the bytes at file 0x020000, and instruction fetches in the redirected range come from SDRAM (consistent with file offset = CPU address for the code). Why the scan does not take step 7, and why the copy source at CPU 0x110000 reads FF over diagnosis, are open (see the box above).

The boot segment also holds a flash driver (0x0004A8-0x000C84): AMD command set (`AA 55 A0` program, `AA 55 80 AA 55 30` sector erase, `AA 55 90` autoselect, `F0` reset) through segment 0xFF, ready/busy on P3.5, a 19-sector loop (= Am29F800BB bottom boot, **probable**).

## Interrupt vectors

Slot 0 of the vector table is `JMPS 00:6000`. Every other slot n is `JMPS 80:(1000 + 4n)`, which lands in the SDRAM copy of the stub table at 0x021000. A stub is either a `JMPS` to a handler or `CALLS 02:2CAC`; 0x022CAC (`PUSH R4; MOV R4, #0x3C; JMPA 0x022774`) is the default handler for unused interrupts, which saves the state (0xBCB4-0xBCBC) and goes to 0x022DA0.

| Vector | Source (SDA 6000) | Stub -> handler | RTOS id, control block | Name | Body |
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

The ids and control blocks (0x40 bytes apart from 0x8EB2) follow the order of the first nine names in the [RTOS table](/sw12/rtos).

**RTOS interrupt entry** (all handlers with an id): `ADD CP, #0x20` (new register bank), save DPP0 / MDC / MDH / MDL, save and set the current-handler byte 0xBC7A and the current control block 0xBC7C, switch SP to the stack in the control block (+0x0E), call the body, then `JMPS 02:266A`, the common exit that may switch tasks.

## SDA 6000 extended registers used

| ESFR | SDA 6000 register | Used for |
|---|---|---|
| 0xF014 / 0xF016, 0xF114 / 0xF116, 0xF024 | XADRS1/2, XBCON1/2, XPERCON | start-up XBUS set-up |
| 0xF172 | HSDISIC, display H-sync interrupt | `GdiHorizontalSyncInterrupt` |
| 0xF174 | VSDISIC, display V-sync interrupt | `GdiVerticalSyncInterrupt` |
| 0xF176 | ACQIC, acquisition interrupt | `VBIAcquisition` |
| 0xF1A0 / 0xF1A2 | STRVBI (VBI buffer start), ACQISN (acquisition interrupt sub-node) | teletext acquisition |
| 0xF1A6 | GPRGCRH, graphic accelerator instruction start (high word) | `GdiAcceleratorReadyInterrupt` |
| 0xF1BA / 0xF1BC / 0xF1BE | REDIR, EBICON / EBIDIR | start-up sequence at 0x00604C |
| 0xF1CA | REDIR1 | segment 0xFF window (boot scan, flash driver) |
| 0xF07C | IDCHIP | |

## I2C buses

| Bus | Pins | Driver | Note |
|---|---|---|---|
| hardware I2C (on chip) | P3.0 SCL, P3.1 SDA | set-up 0x09AA7C (XBUS registers 0xE810-0xE816, CC14IC), interrupt 0x46 | task `hw_i2c`, interrupt handler `i2c_int` |
| software I2C | P6.3 SCL, P6.4 SDA | bit routines at 0x09CF7E-0x09CFC0 | task `sw_i2c_1` |

Which devices sit on which bus is not yet mapped. Known devices: 0x8A, 0x8E and the decoder ([Display generator](/sw12/display#video-chips)), the EEPROM (task `eeprom`) and the I/O chip at 0xE0 / 0xE2 ([I/O chip](/sw12/io-chip)). Outputs and inputs that look like expander pins are registers of that I/O chip, reached through messages to the I2C task.

## Pins read directly

| Pin | Where | Role |
|---|---|---|
| P3.5 | flash driver (0x00053C, 0x00098C, 0x098616, 0x098A66) | flash ready/busy |
| P3.7 | I-Bus driver (0x05FB4C, 0x05FC4E) | I-Bus line sense |
| P3.1 | 0x09AABA | hardware I2C SDA (bus recovery) |
| P6.4 | 0x09CF7E-0x09D000 | software I2C SDA |

No interrupt is tied to a camera input (the only pin interrupt in use, EX4, is `diag_int`), so a trigger would have to be polled. See [I/O chip and camera](/sw12/io-chip#the-camera-trigger-wire).

## Serial interfaces

- **Hardware:** one UART, ASC0 (P3.10 TxD0, P3.11 RxD0; also synchronous and IrDA modes), plus the SSC, the I2C master and the ADC. No second ASC.
- **Firmware:** ASC0 is used by the I-Bus driver (0x05F8xx-0x05FExx, `IBUS_rx_int` / `IBUS_tx_int`, timer 4 for frame timing) and by the diagnosis handler (0x0886xx-0x0889xx), which can change the baud rate on the same line: S0BG 0x6C / 0x35 / 0x19 / 0x10 = about 9600 / 19200 / 38400 / 62500 baud at 33.3 MHz **(guess for the clock)**. Other single accesses: 0x006000 (reset), 0x06FFAE (one S0RBUF read), 0x0C392A and 0x0ECB76 (S0CON writes).
- **No software UART:** no code samples a pin bit by bit on a timer. The SSC data registers are not used (the "SSC" hits in the listing are ESFR accesses under `EXTR`).
- **P2.12 / external interrupt 4 (`diag_int`)** is not a serial input: its handler (0x085FF4) only sets RAM 0xC080C4 = 1 and disables itself. `0x0854D4` (19 callers) enables it (`0x0847B2`), waits (`0x0212E0`) and checks the flag: an edge / activity test on that pin. What is wired to P2.12 is not known.
