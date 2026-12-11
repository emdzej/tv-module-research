# RTOS tasks

The firmware runs on a small RTOS with named interrupt handlers and tasks. The configuration table sits at flash **0x024004-0x024537**. Every entry point below is a function start in the [listing](https://github.com/emdzej/tv-module-wiki/blob/main/86945298/analysis/full.asm) (`hw_i2c`'s 0x09AC76 starts right after a return; the listing has the function 4 bytes earlier). Interpretations are marked **(guess)**.

## Record layout

Each record's fields come **before** its name (NUL-terminated, padded to an even length); zero words separate the records.

- **Interrupt records** (the first 9): byte 0 = vector number (for the two display syncs: 0xBA / 0xB9, which are the 8-bit addresses of VSDISIC / HSDISIC instead), byte 1 = priority or interrupt level **(guess)**, then the body as `segment, offset`, the stack size, the control block and two stack pointers. Bodies, vectors and control blocks agree with the [vector table](/sw12/boot-memory#interrupt-vectors).
- **`tosv`, `lifecount`**: bytes 0x04 0x10, then `segment, offset`, a small number (5, 1) and control blocks 0x90F2 / 0x9132 **(guess: timer-driven handlers; `lifecount` probably an operating-time counter)**.
- **Task records**: `segment, offset` of the task function, a word 0x000A-0x001E **(guess: priority)**, four RAM pointers (**(guess)**: stack top, stack pointer, control block, stack base; the spacing gives each task a stack of 0x100-0x400 bytes), a word 0xBDxx **(guess: the task's message-queue or mailbox descriptor; tasks sharing one, for example 0xBD24 or 0xBD54, have the same class of service)** and a flags word.

## The table

| Record | Name | Kind | Entry | Word after entry | Further words |
|---|---|---|---|---|---|
| 0x24004 | `i2c_int` | interrupt, vector 0x46, byte 0x50 | 0x09B192 | stack 0x0058 | control block 0x8EB2, 0xB9AE 0xB94A |
| 0x24028 | `IBUS_rx_int` | interrupt, vector 0x2B, byte 0x40 | 0x05FB24 | stack 0x0048 | control block 0x8EF2, 0xB9FE 0xB9AE |
| 0x24050 | `IBUS_tx_int` | interrupt, vector 0x2A, byte 0x40 | 0x05FC40 | stack 0x0048 | control block 0x8F32, 0xB9FE 0xB9AE |
| 0x24078 | `IBUS_T4_int_process` | interrupt, vector 0x24, byte 0x60 | 0x09E800 | stack 0x0068 | control block 0x8F72, 0xB94A 0xB8FA |
| 0x240A8 | `GdiAcceleratorReadyInterrupt` | interrupt, vector 0x20, byte 0x30 | 0x0ED630 | stack 0x0038 | control block 0x8FB2, 0xBA4E 0xB9FE |
| 0x240E2 | `VBIAcquisition` | interrupt, vector 0x3B, byte 0x20 | 0x05FFEA | stack 0x0028 | control block 0x8FF2, 0xBB7A 0xBA4E |
| 0x2410E | `GdiVerticalSyncInterrupt` | interrupt, vector 0xBA, byte 0xF0 | 0x0ED656 | stack 0x00F8 | control block 0x9032, 0xB8FA 0xB8AA |
| 0x24144 | `GdiHorizontalSyncInterrupt` | interrupt, vector 0xB9, byte 0xF0 | 0x0ED6DC | stack 0x00F8 | control block 0x9072, 0xB8FA 0xB8AA |
| 0x2417C | `diag_int` | interrupt, vector 0x1C, byte 0x20 | 0x085FF4 | stack 0x0028 | control block 0x90B2, 0xBB7A 0xBA4E |
| 0x241A2 | `tosv` | timer / handler? bytes 0x04 0x10 | 0x09E0A8 | 0x0005 | 0x90F2 0xBBE8 0xBB7A |
| 0x241C4 | `lifecount` | timer / handler? bytes 0x04 0x10 | 0x09E89C | 0x0001 | 0x9132 0xBBE8 0xBB7A |
| 0x241EC | `sys` | task | 0x09C7E4 | 0x000F | 0x9280 0x9252 0x9172 0x91D8 0xBD18 0x0001 |
| 0x2420C | `ibus_receive` | task | 0x099F34 | 0x000D | 0x9482 0x9454 0x92C0 0x938A 0xBD10 0x0004 |
| 0x24236 | `IBUS_tx` | task | 0x09A94A | 0x000D | 0x95BC 0x958E 0x94C2 0x9528 0xBD10 0x0004 |
| 0x2425A | `ibus_control` | task | 0x06F77A | 0x000E | 0x973C 0x970E 0x95FC 0x9694 0xBD14 0x0002 |
| 0x24284 | `i2c_intp` | task | 0x0993DA | 0x000C | 0x9876 0x9848 0x977C 0x97E2 0xBD0C 0x0008 |
| 0x242AA | `eeprom` | task | 0x096FEE | 0x000C | 0x99D8 0x99AA 0x98B6 0x9930 0xBD0C 0x0008 |
| 0x242CE | `hw_i2c` | task | 0x09AC76 | 0x000A | 0x9B12 0x9AE4 0x9A18 0x9A7E 0xBD04 0x0020 |
| 0x242F2 | `sw_i2c_1` | task | 0x09D160 | 0x000B | 0x9C4C 0x9C1E 0x9B52 0x9BB8 0xBD08 0x0010 |
| 0x24318 | `osd` | task | 0x0ECBD6 | 0x001E | 0xA074 0xA046 0x9C8C 0x9F7C 0xBD54 0x0000 |
| 0x24338 | `TVosd` | task | 0x0E74A4 | 0x001E | 0xA49C 0xA46E 0xA0B4 0xA3A4 0xBD54 0x0000 |
| 0x2435A | `ttx_control` | task | 0x09C354 | 0x001E | 0xA8C4 0xA896 0xA4DC 0xA7CC 0xBD54 0x0000 |
| 0x24382 | `MenuTxIbusProcess` | task | 0x0CA11E | 0x0014 | 0xA9EA 0xA9BC 0xA904 0xA96A 0xBD2C 0x0000 |
| 0x243B0 | `MenuRxIbusProcess` | task | 0x0C8B84 | 0x001E | 0xAE12 0xADE4 0xAA2A 0xAD1A 0xBD54 0x0000 |
| 0x243DE | `ibus_diagnose` | task | 0x08600A | 0x0013 | 0xAF88 0xAF5A 0xAE52 0xAEF4 0xBD28 0x0000 |
| 0x24408 | `tuner_driver` | task | 0x04FC20 | 0x0012 | 0xB09A 0xB06C 0xAFC8 0xB01A 0xBD24 0x0000 |
| 0x24432 | `tune_fg1v` | task | 0x09E2B0 | 0x0012 | 0xB1AC 0xB17E 0xB0DA 0xB12C 0xBD24 0x0000 |
| 0x24458 | `tune_fg1a` | task | 0x08FCAC | 0x0012 | 0xB2BE 0xB290 0xB1EC 0xB23E 0xBD24 0x0000 |
| 0x2447E | `kongo` | task | 0x094EF2 | 0x0012 | 0xB3C6 0xB398 0xB2FE 0xB364 0xBD24 0x0000 |
| 0x244A0 | `sound` | task | 0x09B90C | 0x0012 | 0xB528 0xB4FA 0xB406 0xB480 0xBD24 0x0000 |
| 0x244C2 | `fdec` | task | 0x0961B2 | 0x0012 | 0xB61C 0xB5EE 0xB568 0xB5BA 0xBD24 0x0000 |
| 0x244E4 | `video_switch` | task | 0x097C92 | 0x0012 | 0xB742 0xB714 0xB65C 0xB6C2 0xBD24 0x0000 |
| 0x2450E | `tv_control` | task | 0x04E4E4 | 0x0012 | 0xB868 0xB83A 0xB782 0xB7E8 0xBD24 0x0000 |

## What the tasks do

From the names and the code read so far:

| Task | Role |
|---|---|
| `sys` | system task (0x09C7E4), not traced |
| `ibus_receive`, `IBUS_tx`, `ibus_control` | I-Bus frame reception, transmission and the bus state, with the interrupts `IBUS_rx_int`, `IBUS_tx_int`, `IBUS_T4_int_process` ([I-Bus](/sw12/ibus)) |
| `MenuRxIbusProcess`, `MenuTxIbusProcess` | the I-Bus side of the menus (BMBT keys in, display requests out) |
| `ibus_diagnose` | diagnostic jobs (the job dispatcher at 0x0860A6) |
| `i2c_intp`, `hw_i2c`, `sw_i2c_1` | I2C: request handling, the on-chip I2C (P3.0 / P3.1) and the bit-banged bus (P6.3 / P6.4) |
| `eeprom` | the EEPROM cache and flush ([EEPROM](/sw12/eeprom)) |
| `osd`, `TVosd`, `ttx_control` | the display generator (pixel OSD, the TV screens) and teletext ([Display generator](/sw12/display)) |
| `tuner_driver`, `tune_fg1v`, `tune_fg1a` | tuner control and the video / audio tuning ("fg1" = front end 1 **(guess)**) |
| `sound` | audio; holds the normal audio-source request ([I-Bus](/sw12/ibus#audio-source-cmd-0x4e)) |
| `kongo` | the KONGO2 I/O chip ([I/O chip](/sw12/io-chip)) |
| `fdec` | not traced |
| `video_switch` | video source switching (0x097C92): message types 0x212 and 0x208, sets the source in 0xC13956 and informs other tasks (messages 0x199, 0x98, 0x7E, through `0x097A92`) |
| `tv_control` | TV state machine (0x04E4E4), not traced |

## Mailboxes and the message API

Drivers talk to each other through messages: most I2C and EEPROM calls build a message instead of driving the bus directly. The wrappers live in segment 2 (each saves R12 / R13 and calls the kernel); meanings are from the call sites **(guess for the exact semantics)**:

| Wrapper (call sites) | Kernel | Use |
|---|---|---|
| `0x02120E` (299) | 0x0215D6 | allocate a message: R8 = pool (0x4, 0x6, 0xC, 0x26, 0x28 seen), R9 = message type; returns the message pointer in R4:R5. Word +0 of a message is its type, the payload starts at +2 |
| `0x021238` (305) | 0x0217AA | send: R8:R9 = address of the message pointer, R10 = mailbox id (read from a table at page 0x302) |
| `0x021254` (97) | 0x02197E | receive (blocks): R8:R9 = the task's mailbox in RAM (for example 0xC126A2, 0xC08210); returns the message pointer |
| `0x02122A` (141) | 0x021706 | free a message |
| `0x021270` (41) | 0x02193C | returns a byte of the message (**(guess)**: the reply mailbox) |
| `0x0212E0` (64) | 0x021BA6 | delay: R8 = ticks |
| `0x02121C` (2) | 0x021700 | allocate, variant |

Mailbox ids seen (page 0x302 table offsets):

| Offset | Receiver |
|---|---|
| 0x15C1 | `IBUS_tx` |
| 0x1741 | `ibus_control` |
| 0x187B | the I2C task (I/O chip requests) |
| 0x19DD | `eeprom` |
| 0x28C9 | receiver of message 0x197 at the start of the programming session |
| 0x2E17 | the display side (radio texts, soft keys, day / night) |
| 0x3747 | `video_switch` |

## Interrupts

Interrupt handlers enter the RTOS through a common prologue and leave through the common exit at 0x02266A, which may switch tasks. The two display syncs end with a plain `RETI`. The T3 interrupt (0x022486) is probably the RTOS tick **(guess)**; TRAP 7 saves a full task context. Vectors and stubs are on [Boot, memory and interrupts](/sw12/boot-memory#interrupt-vectors).

## For an emulator

The kernel pieces needed are: the interrupt entry (`ADD CP, #0x20`, save, set 0xBC7A / 0xBC7C, switch to the control block's stack, call the body, exit through 0x02266A), TRAP 7 (context save into the control block), the message primitives above and the T3 tick (0x022486). They are short and live in segment 2 (0x0212xx-0x0230xx); they have not been traced instruction by instruction yet.

