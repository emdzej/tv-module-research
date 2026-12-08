# Hardware-access layer of the TV module firmware

Scope: software I2C bus A, software bus B (OSD chip), software I2C bus C, timers and GPIO, and the state/menu tables. Everything marked (guess) is an interpretation. Everything else was read from `full.asm` (and, for table bytes, from `dump-1.bin`, only inside this directory).

Conventions: addresses are logical flash addresses. `0xC4xx` RAM is written as the operand address `0x84xx` in the listing (DPP2 = 3). R8-R10 are arguments, RL4/R4 the return value.

## 0. Corrections to earlier notes (read first)

| Earlier note | What the code shows |
|---|---|
| Bus A: SDA out P2.8, SCL out P6.6, SDA in P6.7, SCL in P6.5 | The roles are the other way round: **SCL out P2.8, SCL in P6.7, SDA out P6.6, SDA in P6.5**. Evidence: in the byte writer 0x01DE10 the data bit is put on P6.6 (`BSET/BCLR P6.6` chosen by the bit), P2.8 is pulsed as the clock, and P6.7 is polled after the clock goes high (clock-stretch wait). In the byte reader 0x01DF74 the data bit is sampled from P6.5. |
| 0xA1 is an EEPROM read control byte | In diag job 0x1B, `MOV R10, #0xA1` is the **ack/nack flag argument** of the byte reader 0x01DF74 (any non-zero value means "send NACK"). It is not a bus address. The real EEPROM control bytes are 0xA0, 0xA2, 0xA4, 0xA6 (read = +1), built in 0x02A2A6 and 0x02A3A8. |
| P3.15 on bus B is an acknowledge | P3.15 is read **before** each byte and at the start of a frame (`JNB P3.15, self` loops until it is high). No acknowledge bit is read after the 8 data bits. It behaves as a ready/busy input. |
| 0x01F106 is an OSD helper | 0x01F106 (22 callers) is a **delayed-callback scheduler** (section 4.5). It never touches the OSD chip. |
| Far data pointers: `0x520E0` = flash `0x120E0` (segment mirror) | For **data** pointers the second word is a **14-bit page number**, not a 64 KB segment: address = `page * 0x4000 + (offset & 0x3FFF)`. `e020 0500` is offset 0x20E0, page 5 = **0x160E0**, and the text "Television" is at 0x160EE. 0x120E0 holds unrelated bytes. This matches the `EXTP Rx,#n` instruction, which takes a page number. Pointers to **code** (JMPS/CALLS targets) use a 64 KB segment word (`562f 0200` = 0x22F56). |
| SSC is used (probably a 3-wire link) | The only `SSCCON` instruction is in a 0-caller fragment inside a table region (0x030690). Nothing writes SSCTB/SSCBR or sets SSCEN. SSC is unused (section 4.6). The SSC pins P3.8/P3.9/P3.13 are used as bit-banged bus B. |

## 1. Software I2C bus A

### 1.1 Pins (facts)

| Signal | Pin | Direction | Evidence |
|---|---|---|---|
| SCL out | P2.8 | output (DP2 bit 8) | pulsed in every byte routine |
| SCL in | P6.7 | input | polled after P2.8 goes high (stretch wait) |
| SDA out | P6.6 | output (DP6 bit 6, set in init 0x01BE72) | data bit written here |
| SDA in | P6.5 | input | ack and read bits sampled here |

Idle level is high for both lines (writing 1 releases the line).

### 1.2 Primitives

| Address | Callers | Role | Details (facts) |
|---|---|---|---|
| 0x01DBDC | 28 | **START** (also used for repeated start) | `SRVWDT`. If SDA in (P6.5) is low, it first calls 0x01DCB8. Then SDA out low (`BCLR P6.6`), delay of about 90 NOPs, SCL low (`BCLR P2.8`), delay. Returns 0. |
| 0x01DCB8 | 1 (from 0x01DBDC) | **bus recovery** | SCL low, SDA released, then up to 0xFE clock pulses on P2.8 until SDA in goes high. Returns 0 when SDA came free, 1 when it did not. The caller ignores the result. |
| 0x01DE10 | 27 | **write byte** (R8, MSB first) | Per bit: SDA out = bit, SCL high, wait up to 15 polls for SCL in high (return 2 on timeout), SCL low. After 8 bits it releases SDA, raises SCL, waits for SCL in, then samples SDA in up to 6 times. Returns **0** = ACK, **2** = SCL stuck low, **3** = NACK (SDA stayed high). It leaves SCL and SDA low. |
| 0x01DF74 | 10 | **read byte** (R8:R9 far pointer to store the byte, R10 = ack flag) | 8 bits MSB first, sampling P6.5 while SCL is high. Stores the byte at [R9:R8]. Acknowledge bit: SDA out is driven with the **inverse of "R10 != 0"**. So **R10 = 0 sends ACK (more bytes follow), R10 != 0 sends NACK (last byte)**. Returns 0 normally, 1 or 2 on a clock-stretch timeout. |
| 0x01E0B8 | 63 | **STOP** | SCL high (`BSET P2.8`), wait up to 5 polls for SCL in (return 2 on timeout), SDA high (`BSET P6.6`). Returns 0. |
| 0x01E542 | 9 | write byte, then STOP on error | Calls 0x01DE10; if the result is 2 or 3 it calls STOP. Returns the result. |
| 0x01E566 | 5 | read byte, then STOP on error | Same wrapper around 0x01DF74 (R8:R9 buffer, R10 ack flag). |
| 0x01F7B2 | 9 | same as 0x01E542 (a second copy) | Used by the tuner code. |
| 0x01DB98 | 0 | dead code | Only clears some flag bits (0xFD02/0xFD04). Not a bus routine. |

Note: 0x01DB58 `ibus_send_frame` is the I-Bus frame sender, not part of the bus. It is in the same address range by accident.

Pattern used by all chip routines: `START` -> `write byte (slave address)` -> more `write byte` -> `STOP`. A read is `START`, `write (addr|1)`, `read byte` calls, `STOP`. A repeated start is simply a second `START` call with no STOP in between. Most routines retry up to 5 times (loop counter starts at 5).

### 1.3 Generic transfer helpers

| Address | Callers | What it does |
|---|---|---|
| 0x01E13C | 1 (diag job 0x1C, 0x0255D2) | Writes a message buffer: R8:R9 points at `[count, byte1 ... byteN]`. START, sends bytes 1..count, STOP. Retries 5 times with a delay (0x01BF96 via R8=5) between tries. Returns 0, or the error code (4 if the first byte, the address, is not acknowledged). |
| 0x01E1AA | 0 | Write/read combination with a retry counter (not called). |
| 0x01E4D0 | 0 | Writes slave 0x8A, two data bytes (R8, R9). Not called. |
| 0x0200B2 (R8 = slave address, R9 = data) | 4 | **Write one data byte to a slave** (START, address, data, STOP). Used by the PCF8574-style port writers (1.4, table below). |
| 0x0201EC (R8 = slave address, R9:R10 far pointer) | 4 | **Read one byte from a slave** (address|1, read with NACK, STOP). |

### 1.4 Chips on bus A

Slave bytes seen as immediates passed to the write primitives: 0x70, 0x72, 0x74, 0x76, 0x8A, 0x8B, 0x92 (bus C), 0x98, 0xA0-0xA6, 0xC0, 0xC4, 0xC6. These are 8-bit "address + R/W" values.

| Slave byte | Chip (guess unless stated) | Routines (facts) |
|---|---|---|
| **0x8A / 0x8B** | TDA8376 (guess, from the address and the 23-register sub-address range) | 0x01E592 (19 callers) programs the whole register file. 0x01E8E8 and 0x01E9FA read status. See 1.5. |
| **0x98** | TEA6420 audio/video switch (guess) | 0x01EC6C (7 callers). See 1.6. |
| **0xC0, 0xC4, 0xC6** | tuner PLL (guess) | 0x01FADA probes, 0x01F6C6 and 0x01F73C write, 0x01F688 reads status. See 1.7. |
| **0xA0, 0xA2, 0xA4, 0xA6** (read = +1) | up to four I2C EEPROMs (24Cxx style, 8-bit word address) (guess) | 0x02A2A6 read, 0x02A3A8 write, 0x02A60E checked read, 0x02A44C and 0x02A82C. See 1.8. |
| **0x70, 0x72, 0x74, 0x76** (read = +1) | four 8-bit I/O expanders, PCF8574A style (guess) | 0x020000, 0x02002A, 0x02006A, 0x02008E write; 0x0200E4, 0x020126, 0x020168, 0x0201AA read. See 1.9. |

### 1.5 0x8A / 0x8B: register-file chip

**0x01E592 `(R8 = mode)`**, 19 callers. Facts:

1. Up to 5 attempts. Each attempt first calls 0x01E9FA (read one status byte from 0x8B); if bit 7 of the status is set the attempt is skipped.
2. START, write 0x8A, write sub-address **0x00**, then write one data byte per table record **without a stop** (auto-increment) until the record index byte is 0x17. STOP. Then it calls 0x01EAE2.
3. The table is at **flash 0x1011E** (page 4, offset 0x11E), records of **8 bytes**: `idx, default, type, 0, ram_off16, ram_page16`. Types: 0 = send the constant `default`; 3 = send the byte of the RAM variable; 1 = send the RAM variable, but when R8 = 0 first write `default` into the variable (R8 = 0 means "reset to defaults", R8 = 1 means "send current values"). Any other type aborts the transfer.
4. Decoded table (index, default, type, RAM address as 0xC000 + offset):

| Reg | Default | Type | Source |
|---|---|---|---|
| 0x00 | 0x03 | 1 | 0xC445 |
| 0x01 | 0x92 | 1 | 0xC47C |
| 0x02 | 0x20 | 3 | 0xC441 |
| 0x03 | 0x27 | 3 | 0xC482 |
| 0x04-0x07 | 0x1F | 0 | constant |
| 0x08 | 0x1F | 1 | 0xC449 |
| 0x09 | 0x29 | 0 | constant |
| 0x0A | 0x9F | 1 | 0xC465 |
| 0x0B, 0x0C, 0x0E | 0x1F | 0 | constant |
| 0x0D | 0x5F | 0 | constant |
| 0x0F | 0x86 | 3 | 0xC47A |
| 0x10 | 0x1F | 3 | 0xC456 |
| 0x11 | 0x1F | 3 | 0xC46A |
| 0x12 | 0x1F | 3 | 0xC450 |
| 0x13-0x16 | 0x00 | 0 | constant |
| 0x17 | end marker | | |

   Registers 0 and 1 are shadowed in 0x8445 and 0x847C. The small routines 0x01E6A0-0x01E726 clamp a 6-bit value (keeping the top two bits of the old byte) and call 0x01E592(1): they are volume/brightness-style setters (guess). 0x01E78A and 0x01E8A8/0x01E8C8 edit bits in 0x8445, 0x847C, 0x8449 (bit 7) and 0x8465 (bit 6) and then call 0x01E592(1).
5. What the values configure: not known. The chip has 23 sub-address registers written in one burst, and the bytes that come from RAM look like picture and sound controls. Register meanings are a guess and are not assigned here.

**Status read.** 0x01E9FA: START, 0x8B, read one byte with NACK, STOP (5 retries); returns the byte. 0x01E8E8: START, 0x8B, read two bytes (first with ACK, second with NACK); repeats 0x8407 times (RAM) and counts how often bit 4 of the first byte is set; returns 0x10 when the count reaches the threshold in 0x8406, else 0 (guess: a "signal present" or lock detector). The branch `0x8418 == 0xC4` does a single read instead.

### 1.6 0x98: audio/video switch

0x01EC6C (7 callers): two separate transactions, each with 5 retries:

1. START, 0x98, then `(0x8468 | 0x843B | 0x20)`, STOP.
2. START, 0x98, then `(0x8468 | 0x843F)`, STOP.

Init (0x01EB4A) sets 0x8468 = 0x18, 0x843B = 3, 0x843F = 5. The selector 0x01EB9E derives 0x843B from {0, 1, 2, 3, 5} and 0x843F from {0, 2, 5} and the constant 0x8468 from {0x18, 0}. They depend on flags 0xFD00.3, 0xFD00.11, 0xFD02.7, 0xFD04.8, the byte 0xBD47 (bits 0 and 1) and the value 0x8418 (tuner address). 0x01EB6E (25 callers) is the caller wrapper: it re-evaluates and rewrites only when something changed. Meaning (guess): low bits select the input (TV tuner, AV, SCART), 0x20 is a mode flag in the first byte.

### 1.7 0xC0 / 0xC4 / 0xC6: tuner PLL

| Routine | Facts |
|---|---|
| 0x01FADA (1 caller: 0x023774 inside the start-up function 0x02374A) | Probe. Clears 0x8418, then for up to 5 tries: START, write 0xC6; if ACK, 0x8418 = 0xC6. Else STOP, START, write 0xC4; if ACK, 0x8418 = 0xC4. If neither acknowledges, 0x8418 = 0xC4 (default). Then up to 3 tries: START, write 0xC0, set flag 0xFD00.0 = 1 on ACK (a second PLL chip is present) or 0 on NACK. Finally it sets 0x845B and 0x847F = 0 from the result: 0x845B = 0xFF when the chip is 0xC4, or when it is 0xC6 and the 0xC0 chip is present; otherwise 0. |
| 0x01F6C6 `(R8 = 16-bit word)` | 5 tries: START, write the byte in 0x8418 (0xC4 or 0xC6), write `R8 >> 8`, write `R8 & 0xFF`, STOP. 5 callers. In 0x01F2EC the word is 0x842C **with bit 14 set** (`OR 0x842C, #0x4000`). |
| 0x01F73C `(R8 = 16-bit word)` | Same, but to slave **0xC0**. In 0x01F2EC the word is 0x841A, initialised to **0x8800**, and it is only sent when 0xFD00.0 = 1. |
| 0x01F688 | Reads one status byte from `0x8418 | 1`, returns 1 when bit 6 (0x40) is set (guess: PLL lock flag). Used by 0x01F5F4. |
| 0x01F2EC `(tune)` | 11 callers. Selects a band table by `0x8481 & 0x0F` (0..0xE, stride 10 bytes) from table 0x10874 (if 0x8418 = 0xC6) or 0x1090A (otherwise), walks the entries using the channel index in 0x8454, builds the divider in 0x841E (for 0xC4 chips it is `(value << 2) / 5`), and writes the words described above. The data layout of those tables is not decoded here. |

The PLL is also driven directly by diag job 0x1C (0x0255D2 calls 0x01F6C6 and 0x01F73C).

### 1.8 0xA0-0xA6: EEPROM-style device

- **0x02A2A6 `(R8 = ctrl | addr, R9:R10 = status byte pointer)`, 6 callers.** Bits 8-9 of R8 select the control byte 0xA0, 0xA2, 0xA4 or 0xA6; the low byte is the word address. Sequence: ACK-poll loop (START, write control byte, until ACK, up to 0x1FFF tries), write word address, STOP, START, write control|1, read 1 byte with NACK, STOP. Returns the byte in RL4.
- **0x02A3A8 `(R8 = ctrl | addr, R9 = data)`**, 3 callers: ACK-poll, write address, write data, STOP.
- **0x02A60E** (67 callers) reads twice, compares, and retries up to 6 times; on repeated mismatch it calls 0x024A1E with 0x1B (error handler, name unknown). **0x02A44C** (38 callers, switch on an id) and **0x02A82C** use 0x02A2A6 and 0x02A3A8 to read and write configuration bytes and update the flag bits 0xFD06.0, 0xFD06.1, 0xFD00.9, 0xFD00.7 from a byte in 0x8476.
- Which ids (0x54-0x5D etc.) map to which chip and address is not decoded.

### 1.9 0x70-0x76: port expanders

| Write routine | Slave | Data written | Callers |
|---|---|---|---|
| 0x020000 | 0x70 | `0x845C | 0x847E` | 38 |
| 0x02002A | 0x72 | `0x847B` (if 0xFD49 = 1 and 0xFD06.11 = 1 it first forces bits 4..3 of 0x847B to `01`) | 34 |
| 0x02006A | 0x74 | `0x8478` | 1 |
| 0x02008E | 0x76 | `0x8477` | 1 |

Each routine retries up to 5 times and stops at the first ACK. Read-back: 0x0200E4 (slave 0x70 into 0x847E, sets flag 0xFD04.10 on change), 0x020126 (0x72 into 0x847B, flag 0xFD04.10), 0x020168 (0x74 into 0x8478, flag 0xFD02.10), 0x0201AA (0x76 into 0x8477, flag 0xFD02.10). Each reads up to 5 times. So these are quasi-bidirectional 8-bit ports with RAM shadow bytes. The CC14 interrupt (0x02FE82) also sets flag 0xFD04.10, so the CC14 input is probably the expanders' interrupt line (guess). Bit 0 of 0x847E is cleared in the shutdown loops (section 4.4).

### 1.10 Diagnostic job 0x1B = raw bus A pass-through (facts)

Job 0x1B (0x025EA4) calls START/write/read/STOP directly with bytes from the request (byte N fetched with 0x02B864). Sub-code in request byte 1, by the compares at 0x025F34-0x025F3E:

| Sub-code | Behaviour |
|---|---|
| 5 | START, write req[5] \| 1, START, read one byte (NACK) into RAM 0xC766, STOP, reply |
| 6 | START, write req[5], write req[6], START, write req[5] \| 1, read one byte into 0xC766, STOP, reply |
| 7 | START, write req[5], write req[6], STOP, START, write req[5] \| 1, read req[7] bytes into 0xC766 (ACK all but the last), STOP; reply header `req[7] + 3` with 0xA0 |
| other | error reply with 0xB0 and code 3 |

The job has further branches after 0x02605E that were not read.

## 2. Software bus B (OSD chip)

### 2.1 Pins and protocol (facts)

| Signal | Pin | Evidence |
|---|---|---|
| Clock | P3.13 | idle high; each bit: `BCLR P3.13`, `BSET P3.13` |
| Data out | P3.9 | set before the clock pulse |
| Data in | P3.8 | read in 0x01E3D0 |
| Ready (input) | P3.15 | waited high before the first byte and before each byte (0x01E2F2, 0x01E326, 0x01E3D0) |
| Frame select | P3.7 | low = frame open (0x01E2F2), high = closed (0x01E3FE) |

P3.13, P3.9 and P3.8 are the SSC pins (SCLK, MTSR, MRST) of the C165, used as plain GPIO. DP3 is set to 0x2682 in the init at 0x01BE72 (outputs P3.1, P3.7, P3.9, P3.10 and P3.13).

The protocol is **not I2C**. Bits go out **LSB first**, the data line is updated and the clock pulsed low-high, and the byte routine finishes with the data line high (`BSET P3.9`). There is no acknowledge bit. A frame is delimited by P3.7.

| Address | Callers | Role |
|---|---|---|
| 0x01E2F2 | 7 | **frame begin**: `SRVWDT`, wait for P3.15 high, short delay, `BCLR P3.7`, delay |
| 0x01E326 `(R8 = byte)` | 20 | **send byte**, LSB first, 8 clock pulses (fully unrolled), wait for P3.15 high first |
| 0x01E3D0 `(R8:R9 = destination)` | 2 | **receive byte**: releases P3.9, waits for P3.15 high, 8 clocks reading P3.8, LSB first, stores at [R9:R8] |
| 0x01E3FE | 7 | **frame end**: delay, `BSET P3.7`, delay |
| 0x01E42A `(R8:R9 = buffer)` | 44 | **send message**: begin frame, send buffer bytes 1..buffer[0] (byte 0 is the count and is not sent), end frame. Returns 0. |
| 0x01E45C `(R8 = count, R9:R10 = buffer)` | 6 | **read transaction**: clears bit 7 of byte 1; frame 1 sends bytes 1..2; frame 2 sends byte 1 with **bit 7 set** (read flag) and then receives `count` bytes into buffer[1..count]. |

Device byte: the first byte is always **0x44** for writes. The read form is **0xC4** (0x44 | 0x80). 0x01E3D0 callers in 0x03DADE send the pair `0x44, 0x33` and then `0xC4`.

### 2.2 Message builders and register numbers

All messages are built in RAM **0xC88A** (operand 0x088A, page 3): byte 0 = count of bytes that follow, byte 1 = 0x44.

| Builder | Callers | Layout |
|---|---|---|
| 0x0278D6 `i2cB_write2` (R8 = reg, R9 = value) | 147 | `[3, 0x44, R8, R9]` |
| 0x027718 (R8 = value) | 21 | two messages `[3, 0x44, 0x24, 1]` and `[3, 0x44, 0x25, R8]`, then waits with 0x02779E |
| 0x02779E | 29 | reads command byte 0x24 (`[2, 0x44, 0x24]` then read 1 byte via 0x01E45C) and waits until bit 0 is clear: up to 5000 polls with a 100-count delay. After the timeout it calls 0x0250AC(0x1A) and 0x02A764 and then loops forever with `SRVWDT` (see 4.4). Bit 0 of the status reads like a "busy" flag (guess). |
| 0x03D9DA (R8 = char, R9 = flag) | 124 | `[6, 0x44, 0x30, A1, A2, A3, R8]`: write one character at the cell address held in 0x8484, 0x8457, 0x845A, then advance the column (0x845A and 0x8453 decrement). A second message with the address in 0x8451, 0x8453 is sent when R9 = 0. When the current row (0xBD45) equals 0x851F, two more messages are sent to the same cell with the first address byte 0 and the second byte `(0x8457 & 7) | 0x50`. |
| 0x03DB78 `i2cB_write_long` (R8:R9 = string, R10 = flag) | 221 | `[len+5, 0x44, 0x30, A1, A2, A3, chars...]` with `len = strlen(string)` (0x7FE4). Same follow-up messages as above. |
| 0x03D95E `osd_cell_addr` (R8 = row, R9 = col, R10 = position) | 501 | Does not send anything. It computes the three address bytes. See below. |
| 0x03DADE | 23 | Sets the cell address (`[5, 0x44, 0x30, A1, A2, A3]`), sends `0x44, 0x33`, then `0xC4` and **reads one character back** from the display memory. |
| 0x02857C (7 callers) and 0x028902 (2) | | **Display-list renderer**, streams a whole line with `0x01E326` directly (see 2.4). |

**Address bytes from 0x03D95E** (facts, from the arithmetic):

- `cell = 0x8960 + 0x28 * row` (0x28 = 40 columns per row).
- A1 (0x8484) = `cell >> 8`.
- A2 (0x8457) = `(cell & 0xFF) | ((R10 & 0x1C) >> 2)`.
- A3 (0x845A) = `((R10 & 3) << 6) | (R9 & 0x3F)`.
- A second set (0x8451, 0x8453) is made the same way with R10 + 1.

Display address meaning (guess): 0x8960 is a base of the character memory, 0x28 is the row pitch; the attribute plane sits at +0x18 in the high nibble (0x03E346 and nearby add 0x18 to the second address byte and use a `0x50` high nibble in 0x03D9DA).

**Command (second) byte values seen:**

| Byte | Use |
|---|---|
| 0x30 | write display memory at the following 3-byte address (0x03D9DA, 0x03DB78, 0x02857C, 0x028902, 0x03DADE) |
| 0x33 | prepare read (0x03DADE, followed by 0xC4) |
| 0x24 | status/handshake command (read in 0x02779E, written with value 1 in 0x027718) |
| 0x25 | argument write after 0x24 (0x027718) |
| 0x08-0x0D, 0x10-0x15, 0x22, 0x18-0x1A | configuration registers written with 0x0278D6 |

**Register numbers written with 0x0278D6** (R8 immediates at the 147 call sites; 17 call sites have a non-constant register and are excluded). Counts: 0x0C: 16, 0x14: 13, 0x08, 0x09, 0x0D, 0x10, 0x11, 0x12: 12 each, 0x0A: 11, 0x0B and 0x15: 10 each, 0x22: 8, 0x13: 4, 0x18, 0x19, 0x1A: 1 each. Most are in set-up sequences, for example 0x027FC0 writes this block once per call and twice in one function:

| Reg | Value |
|---|---|
| 0x08 | 0x00 |
| 0x09 | 0x50 |
| 0x0A | 0x00 |
| 0x0B | 0x00 |
| 0x0C | 0x03 |
| 0x0D | 0x60 |
| 0x10 | 0x00 |
| 0x11 | 0x50 (first block) / 0x90 (second block) |
| 0x12 | 0x00 |
| 0x14 | 0x00 |
| 0x15 | 0x20 |
| 0x22 | 0x88 |

then `0x027718(0x11)` and a wait. The functions 0x027FC0 (24 sites), 0x028C0E (24), 0x029C8C (17), 0x02A16C, 0x0299FA, 0x028DC2, 0x028AEE, 0x02885E (12 each), 0x02989C (10) and 0x0297B2 (8) each write such a block with different values. What the registers mean is not known. Regarding groups: 0x08-0x0D are six consecutive registers, 0x10-0x15 another six. (Guess: display-area, colour and clock settings of a teletext/OSD controller; the part is an SDA5273-2P, confirmed from the chip marking by the owner; the code alone does not show it.)

### 2.3 Other users of the bus B routines

- 0x01F106 is **not** here (see 4.5).
- The text drawing path is: caller computes a position with 0x03D95E (row, column) and then either 0x03D9DA (single char), 0x03DB78 (string), or the display-list renderer (2.4). Menus (0x03ABEC, 0x03B7B6, 0x03B8A6, 0x03BB56) call 0x03D95E, 0x03DB78 and 0x02C328.

### 2.4 Display-list renderer 0x02857C (facts from the code, partly guess)

`0x02857C(R8 = row, R9:R10 = far pointer to a display-list block)` (7 callers). Format:

- Block header: byte 0 not used here, bytes 1-2 = 16-bit total length (little endian).
- It loops over lines starting at offset 3. For each line it reads a 16-bit length, then a selector made from `(b & 0x0F) << 2 | (next & 0xC0) >> 6`, mapped by a compare chain (2, 4, 8, 0x10, 0x20 -> 1..5, 0x3F-style value -> 0), a position `0x8960 + 0x28*row + (selector << 3)`, and sends `0x44, 0x30, hi, lo | (b & 7), third byte`.
- The line body is **run-length coded**: a byte with bit 7 set is a run: count = byte & 0x7F (0x80 alone means 128), and the **next byte** is repeated count times. A byte with bit 7 clear gives a count n = byte & 0x7F followed by n literal bytes.
- Check against the sample in DISASSEMBLY.md: `8c ff 08 'RGB-Test' 8b ff 89 20` = 12 x 0xFF + 8 literals + 11 x 0xFF + 9 x 0x20 = 40 cells, one 40-column row.

0x028902 is a second renderer with the same structure (2 callers). Both call 0x01D9CC (I-Bus dispatcher) after the line so the bus keeps being served during a long draw.

## 3. Software bus C (P2.9-P2.12)

**It is a second software I2C bus**, same electrical protocol as bus A.

| Signal | Pin |
|---|---|
| SDA out | P2.10 |
| SDA in | P2.9 |
| SCL out | P2.12 |
| SCL in | P2.11 |

| Address | Callers | Role (facts) |
|---|---|---|
| 0x02B034 | 2 | **START**: SDA low, delay, SCL low. |
| 0x02B0BE | 7 | **STOP**: SDA low, SCL high (waits for SCL in via 0x02B3A6), SDA high; if SDA in is still low it calls the recovery routine 0x02B142. |
| 0x02B142 | 1 | **bus recovery**: waits for SDA in high; clocks P2.12 up to 0xFF times. |
| 0x02B3A6 / 0x02B3C4 | 1 / 4 | wait for SCL in (P2.11) high, up to 0xFFFF polls, return 0 or 4 (timeout). |
| 0x02B3E2 `(R8)` | 4 | **write byte** MSB first, then ACK check (P2.9 low = ACK). Returns 0 = ACK, 2 = SCL timeout, 5 = NACK. |
| 0x02B4B2 `(R8:R9 buffer, R10 = nack flag)` | 1 | **read byte**; returns 0 or 1 (timeout). |
| 0x02AED6 `(R8:R9 buffer, R10 = count, R11 = slave byte)` | 2 | transfer. START, write R11, STOP on NACK (returns 6). **Write form (bit 0 of R11 clear):** sends the bytes 0..R10 of the current request frame, each fetched with 0x02B864 (not from R8:R9). **Read form (bit 0 set):** reads into [R9:R8]; it starts with a counter of 0x28, and when the **second byte** has been received it replaces the counter with that byte (if it is 0 or above 0x27 it uses 2). The NACK is sent with the last byte. So the read form treats the stream as `[b0, length, length more bytes]`, the shape of an I-Bus frame. R10 is not used by the read form. |
| 0x02AFC0 `(R8:R9 data pointer, R10 = last index, R11 = slave byte)` | 3 | write transfer: START, R11, bytes 0..R10 from [R9:R8], STOP. Returns 6 on address NACK. |

**Slave bytes 0x92 (write) and 0x93 (read).**

- 0x01FBFA (1 caller): `0x02AED6(R8:R9 = 0xC762, R11 = 0x93)` reads a frame into the **I-Bus transmit buffer 0xC762**. It then stores `buffer[1] + 1` into 0x8480 and calls `ibus_tx_send` (0x01FD3E) at once, so the bytes read are sent on the I-Bus. After that it tests buffer[2] (0xBB or 0x68) and buffer[3] (0x4E); the follow-up path was not read.
- 0x01FBA2 (2 callers; runs only when flag 0xFD04.2 is set): `0x02AED6(R10 = request byte 1, R11 = 0x92)`: writes the received request frame to the slave (loop with up to 5 retries, error codes 2/3/5/6 counted).
- 0x0355C8 `ibus_cmd_47` (0 direct callers): `0x02AFC0(R8:R9 = 0x3806:6, R10 = 4, R11 = 0x92)` writes 5 bytes from flash **0x1B806** (page 6, offset 0x3806): `ED 04 3B 47 02`. This looks like an I-Bus frame (SRC 0xED, length 4, DST 0x3B, 0x47, 0x02) with the checksum left out.

Reading (guess): the bus C slave at 0x92/0x93 is a second device that exchanges I-Bus-formatted frames with the C165 (a bridge or companion controller). The address byte alone does not identify a chip. I do not have evidence for an A/D converter.

## 4. Timers and GPIO

### 4.1 Interrupt slot to peripheral (facts)

Handler slots at 0x010000 + 4*n are called from wrappers in 0x0017xx-0x0023xx. For slots 9-12 the wrappers at 0x00008C, 0x000090, 0x000094, 0x000098 are the C166 vectors **T3 (0x8C), T4 (0x90), T5 (0x94), T6 (0x98)**. So:

| Slot | Vector | Handler | Peripheral |
|---|---|---|---|
| 9 | 0x8C | 0x02FCEA | T3 |
| 10 | 0x90 | **0x02FD70** | **T4** |
| 11 | 0x94 | **0x02FD8E** | **T5** |
| 12 | 0x98 | **0x02FDAC** | **T6** |
| 8 | 0x88 | 0x02FCE6 | T2 (clears T2IC.6 only) |
| 16 | | 0x02FE20 | ASC0 receive |
| 6 | 0x78 | 0x02FE82 | CC14 (wrapper 0x001AD4, slot offset 0x18) |

(Earlier notes called 0x02FDAC a T4 handler. It is the T6 handler and it restarts T4.)

### 4.2 Init (0x01BE72, read from the code)

| Timer | Setting |
|---|---|
| T6 | `CAPREL = 0x05A0` (reload value), T6SR set (reload from CAPREL), counts down, T6OE clear (T6OUT pin output not enabled), prescaler setting 5, started. Interrupt level `T6IC = 0x33`, enabled. |
| T5 | counts down, prescaler setting 7, **stopped**, `T5IC = 0x31`, interrupt disabled. |
| T4 | counts down, prescaler setting 2, started. `T4IC = 0x2C`, interrupt enabled. |
| T3 | counts down, started, `T3IC = 0x32`, interrupt disabled at start (enabled later). |
| T2 | stopped, `T2IC = 0x30`, interrupt disabled. |
| CC14 | `CC14IC = 8` (level 2, enabled). |

### 4.3 T6 handler 0x02FDAC and T4 handler 0x02FD70 (P3.1)

P3.1 is driven by software (T6OE = 0). Flag 0xFD00.14 selects the mode (set by 0x026938).

**T6 tick, flag 0xFD00.14 = 1:** reload T4 from 0x8434, clear and enable the T4 interrupt, start T4. P3.1 = low if 0x8434 = 0, else high. Counter 0x8469 is incremented; every 16th tick it is cleared and **each non-zero entry of the software timer table** 0xFC62 + 2*i (i < 0xFC8F) is decremented.

**T4 interrupt (0x02FD70), flag = 1:** stop T4 and set P3.1 = high if `0xA9 <= 0x8434`, else low.

**Flag = 0:** the T6 tick decrements the software timer table on every tick, and the T4 interrupt decrements 0x8432.

Reading: it is a software pulse on P3.1 per T6 period whose length depends on 0x8434 (range 0..0xA9, clamped by 0x026962). (guess: a PWM-like output such as a backlight, brightness or contrast level.) Setters: 0x026962 stores the clamped level; 0x026938(R8 != 0) sets the flag, stops T6 prescaler bits and sets 0x8434 = 0x54; 0x026938(0) clears it and restarts T6 and T4. They are called from diag jobs 0x1C and 0x30 and from 0x026738. What P3.1 is wired to is not known.

### 4.4 T5 handler 0x02FD8E and the shutdown loops

Handler: decrement the byte 0xBD4A. If it was not zero: reload T5 = 0xFFFF, clear the request flag, start T5 again (a long countdown made of repeated 16-bit periods). If it was zero: disable T5's interrupt and call **0x020232**, which never returns. 0x020232 clears bit 0 of 0x847E, writes it to the port expander 0x70 (0x020000) and repeats. It has **no `SRVWDT`**, so the watchdog would reset the CPU (guess: this is a timed power-off or reset path). A similar loop at 0x027848 (reached from the busy-wait timeout in 0x02779E) does the same **with `SRVWDT`**, so it halts the application with the port bit cleared (guess: a hard fault state).

### 4.5 Software timers (not an OSD helper)

- **0x01F106 `(R8:R9 = function pointer, R10 = timeout, R11, R12 = parameters)`**, 22 callers (example 0x023A0A path: R8:R9 = 0x2:0x48E0, R10 = 0x64). It stores the pointer in the RAM table at 0xC6CC (4 bytes per entry), the timeout in 0xFC62 + 2*i, a copy of R10 in 0xC708 + 2*i, R12 in 0xFC80 + i and R11 in 0xFCA3 + i. Count is in 0xFC8F (max 0xE). If the same pointer is already in the list it returns 5, if the list is full it returns 6, otherwise 0.
- **0x01F1C6 `(R8:R9 = pointer)`** (28 callers) removes a matching entry and compacts the table. **0x01EF98** does the same for the second table at 0xC726.
- The T6 tick (4.3) decrements the timeouts. The code that runs expired entries was not located.

### 4.6 SSC and CC3

No SSC register is written. The only mentions are `BCLR SSCCON.5` at 0x030690 and `BCLR CC3IC.11` at 0x030D6E, both inside functions with 0 callers in a table-like region at 0x030600-0x030DFF (decoding of data as code, guess). SSC is unused; the SSC pins are bus B.

### 4.7 CC14 (0x02FE82)

Handler: clear the interrupt request, set flag 0xFD04.10. The same flag is set by the expander read routines (1.9) when a polled byte changed. (guess: external interrupt line of the I/O expanders.)

### 4.8 Delay routine 0x01BF96

`0x01BF96(R8 = n)` (16 callers): waits n units of 0x480 T4 counts, reading T4, servicing the watchdog. T4 is the free-running time base for this delay.

## 5. State and menu tables (0x012600-0x0154FF, 0x01C000-0x01C100)

### 5.1 Pointer formats

| Kind | Layout | Resolution |
|---|---|---|
| Data pointer | `off16, page16` | `page * 0x4000 + (off & 0x3FFF)`. Pages 4-7 reach flash 0x10000-0x1FFFF; page 3 is RAM 0xC000-0xFFFF. |
| Code pointer | `off16, seg16` | `seg * 0x10000 + off` (JMPS/CALLS form), segments 2 and 3 here. |

### 5.2 Five-language label records (facts)

The language order is **German, English, French, Italian, Spanish** (checked on the records below). The current language index is in RAM 0x8498 (used by the walker 0x022AA2) and 0x851C (used by the menu code 0x03ABEC).

Two stride-22 table kinds:

**Record, 22 bytes** (stride confirmed by `MULU #0x16` in 0x022B04 and 0x03AD5A):

| Offset | Size | Field |
|---|---|---|
| 0 | 1 | key / id byte (compared with the selection variables 0x869E and 0x869F in 0x03ABEC) |
| 1 | 1 | second tag byte (position or flags; meaning not known) |
| 2 | 20 | five data pointers (`off16, page16`), one per language |

Walkers:

- **0x022AA2** (3 callers, address `0x11F86 + 0x16 * item + 4 * lang`, so records start at 0x11F84): fetches the language pointer and sends it to the screen routines 0x01FF30 and 0x017FE4 (strlen).
- **0x03ABEC** (3 callers): loops over items i, loads `0x1C28E + 0x16 * i` (key byte), compares with 0x869E/0x869F, and draws the label pointer at `0x1C290 + 0x16 * i + 4 * (0x851C)` with 0x03DB78 after positioning with 0x03D95E. Cursor navigation uses byte tables at 0x1C5A1 (index `4 * 0x869E + 0x869F`), and 0x03B7B6 uses 3-byte records at 0x1C5BA/0x1C5BB.

**Hand-decoded sample from flash 0x012600** (2 bytes of the previous record, then records):

```
12600: 04 0A | a2 2a 04 00 | 98 2a 04 00 | 6b 2b 04 00 | 62 2b 04 00 | 62 2b 04 00
  tag (0x04, 0x0A)  ->  0x12AA2 "TV Norm"  0x12A98 "TV-Format"  0x12B6B "Norme TV"  0x12B62 "Norma TV"  0x12B62 "Norma TV"
12616: 04 0D | f9 2b 04 00 | f2 2b 04 00 | eb 2b 04 00 | f2 2a 04 00 | ea 2a 04 00
  tag (0x04, 0x0D)  ->  "zurueck"  "return"  "retour"  "ritorno"  "retorno"        (DE, EN, FR, IT, ES)
1262C: 04 10 | ...
```

(the 0x0C byte in the German text is the firmware's own umlaut code.) The second tag byte steps 0x0A, 0x0D, 0x10: in steps of 3, which looks like a column position (guess).

**Sample at 0x011F84:** tag `00 00`, five pointers all to the string " 4:3" (0x12496); next record tag `1E 01` with "16:9"; then "Zoom". Same layout.

**Sample at 0x01C28E:** `17 00 | 14 0d 07 00 | 0d 0d 07 00 | 06 0d 07 00 | ff 0c 07 00 | f8 0c 07 00`: key 0x17, pointers to 0x1CD14, 0x1CD0D, 0x1CD06, 0x1CCFF, 0x1CCF8 (short labels: "Wahl", "Keys", "Clavie...", "Tastie...", "Disco"). Next keys 0x18 ("TOP-8" in all languages) and 0x19.

### 5.3 Table at 0x014000-0x0154FF (24-byte records, facts)

`5 data pointers (20 bytes) + 4-byte trailer = 24 bytes`. Trailer = `u16 id, u16 flags`:

```
14000: e0 20 05 00 (x4) | d2 20 05 00 | 01 13 00 00      -> five pointers into 0x160E0/0x160D2, id 0x1301, flags 0
14018: be 20 05 00 be 20 05 00 c8 20 05 00 be 20 05 00 b4 20 05 00 | 07 10 00 00
14030: a4 20 05 00 a4 20 05 00 ac 20 05 00 a4 20 05 00 a4 20 05 00 | 13 10 00 00
14060: ea 28 05 00 ea 28 05 00 ed 28 05 00 ea 28 05 00 ea 28 05 00 | 12 01 00 01
```

The pointed-to strings (0x160E0, 0x160D2 ...) are blank-padded strings of 0x08 bytes (13 x 0x08, then 0x00), then the text: for example the record at 0x14000 points at padding that precedes the text "Television" (0x160EE). 0x08 and 0x09 are probably blank/attribute cell codes (guess). 0x14048-0x1405F is a zero record. The records at 0x14060 and 0x14078 point at two-byte strings starting with 0x80 (run-length codes of the display-list format, 2.4). The code that walks this table was not found (no `EXTP #5` at table offsets below 0x1500, no 24-byte stride). The related table at page 5 offsets 0x3980/0x3998/0x3C18 (0x17980 and up) is read by 0x032C40-0x0337A2.

### 5.4 Table 0x012600-0x0139FF

Mixed content, partly the label records of 5.2 (0x12600 onward). Other contents (facts):

- 0x1263E-0x12683 and 0x12690 region: byte arrays such as `01 01 01 01 01 02 02 02 02 02 02 03 03 03 ...` (non-decreasing indexes) and zero fill.
- 0x126E0: a record with a code pointer: `00 02 01 00 01 00 | 56 2f 02 00 | aa 25 04 00 | fa 26 04 00 | e2 09 03 00 | fa 2a 04 00 | 8e 2b 04 00 8e 2b 04 00 99 2b 04 00 99 2b 04 00 8e 2b 04 00 | 04 04 00 00`. Decoded by hand: header words `0x0200, 0x0001, 0x0001` (guess: ids/flags), code pointer 0x22F56 (also listed in tables.txt as `126E6 -> 022F56`), data pointers 0x125AA and 0x126FA, code pointer 0x309E2 (segment 3), data pointer 0x12AFA, then five language pointers (0x12B8E, 0x12B8E, 0x12B99, 0x12B99, 0x12B8E) and a tag `04 04`. The structure repeats elsewhere (`tables.txt` lists code pointers at 0x12728, 0x128FC, 0x1293E, 0x12A44, 0x13xxx), so this is likely a screen or state record with a handler, links to neighbouring records and its title in five languages (guess). The reading code was not found.
- 0x011520-0x0115xx (just below the region): lists of 4-byte pointers to records in this area (country list followed by pointer lists), e.g. `46 1d 04 00, d6 1e 04 00, e4 26 04 00 ...`. Not decoded further.

### 5.5 Table 0x01C000-0x01C100

| Range | Content (facts) |
|---|---|
| 0x1C000-0x1C04F | 20 data pointers (page 7) in four groups of five, 40-column text lines in the five languages. Group 1: 0x1CB3C ("ANRUF VON" = "call from"), then four pointers to 0x1CB1C. Group 2: 0x1CAFC, 0x1CADC x4. Group 3: 0x1CABC, 0x1CA9C x2, 0x1CA7C x2. Group 4: 0x1CA5C, 0x1CA3C x2, 0x1CA1C x2 ("... TELEFONO ..."). Telephone/caller display texts. (No tag bytes, stride 20.) |
| 0x1C050-0x1C075 | A header of mixed pointers: code 0x306A3, id 0x0015, code 0x2CBF0, 0x3AE1E, 0x2CBF0, data 0x1C0DC, code 0x311E2, data 0x13762, 0x1C640, **0x1C076**. Meaning not decoded. |
| 0x1C076-0x1C09F | **Event dispatch records of 6 bytes**: `u16 key, off16, seg16`: `21C8 -> 0x3CFC2`, `23C8 -> 0x3D0A0`, `2CC8 -> 0x3C98C`, `A5C8 -> 0x3D3A4`, `A6C8 -> 0x3D7A0`, `3B50 -> 0x3D8F8`, then `0000 -> 0x2CBF0` (end or default entry; 0x2CBF0 is also the first code pointer in the header). The `C8` byte is the same in five keys. (guess: key = state/event code, pointer = handler in segment 3.) The code that walks it was not found. |
| 0x1C0A0-0x1C0DF | 6-byte position records read by 0x03BB56 (3 callers): item i uses byte `0x1C0A0 + 6i` as R9 and byte `0x1C0A3 + 6i` as R10 in a call to 0x03D95E. Bytes at +3: 05, 08, 0B, 0E, 11 (step 3), at +0: 00. The other four bytes (+1, +2, +4, +5, e.g. `00 00 07 05`) are not used by that routine. Sample: record 1 = `00 00 00 08 09 05`: R9 = 0, R10 = 8. The loop draws item text from `0x1358 + 0x14A * x + 0x21 * i` (page 3, i.e. RAM 0xD358.. text buffers) with 0x03DB78. |
| 0x1C0E0-0x1C0FF | byte tables, not decoded (`00 01 01 02 02 04 18 14 ...`). |

## 6. Open points

1. Chip identities at 0x8A/0x8B, 0x98, 0xC0-0xC6, 0x92/0x93 and the bus B device are guesses from addresses only.
2. The meaning of TDA-style register values and of the OSD registers 0x08-0x15 and 0x22 is not known.
3. The code that selects records from 0x014000, 0x01C050-0x01C0A0 and 0x012600 (outside the label records) was not found. The label records are reached through 0x022AA2 and 0x03ABEC.
4. The code that runs expired software timer entries (4.5) was not located.
5. Tuner band tables (0x10874, 0x1090A, 10-byte records) are not decoded.
