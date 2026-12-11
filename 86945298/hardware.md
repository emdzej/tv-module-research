# 86945298 HW02: board

Lear PCB 037253 e10. From the owner's photos (2026-12-11). Markings partly under coating.

| Part | Marking | Role | Firmware side |
|---|---|---|---|
| CPU / display generator | Micronas **SDA 6000 A23** (P-MQFP-128) | C166 core, OSD / graphic accelerator, ASC0, I2C | everything; `ref/datasheets/SDA6000_M2_users_manual_v2.1.pdf` |
| Video processor | Micronas **VDP 3134Y B2** (PLCC-68) | multistandard decoder + back end | I2C **0x8E** = front end (FP interface: subaddress 0x35 in `vdec_fp_write` 0x0955B0; FP 0x20 standard, 0x21 input), I2C **0x8A** = back end (init table 0x036F52) **(guess, from the VDP 313xY family addressing)** |
| I/O chip | Atmel **T8UG2022CBX "KONGO2 LEAR"** (TQFP-64, own crystal) | Lear custom chip | I2C 0xE0 / 0xE2, RTOS task `kongo` 0x094EF2 (`analysis/handlers/io_chip.md`). No public datasheet. Has its own clock, so probably a microcontroller with its own program: the stock camera trigger wire most likely ends here |
| SDRAM | ISSI **IS42S16400A-7T** (TSOP-II 54) | 64 Mbit = 8 MB | CPU 0x800000+ (application copy, frame buffers) |
| Flash | next to the SDRAM, standard flash package (owner), marking not read yet | program memory | assumed Am29F800BB from the 19-sector boot loop; to be checked against the marking |
| Bus transceiver (guess) | ELMOS **10020B** (SO-16) near the connector | probably I-Bus | ASC0 (P3.10 / P3.11, pins 88 / 89) to be confirmed by continuity |

## Bootstrap-loader pins (SDA 6000, P-MQFP-128)

| Pin | Signal |
|---|---|
| 22 | P4.0 / A16: low at the end of reset = BSL. Also flash address line: pull through ~4.7 k, never hard to GND, release after the 0xD5 answer |
| 73 | RSTIN |
| 88 / 89 | TxD0 / RxD0 (ASC0 = I-Bus): the BSL then runs over the I-Bus wire (8N1, autobaud, own echo to be skipped) if the transceiver is on these pins |
| 46 | CSROM (flash chip select) |

## Condition

Flux / corrosion deposits around the SDRAM, the SDA 6000 and several passives (one part right of the SDA 6000 shows rust-coloured residue). Clean with IPA before probing.

## The ELMOS 10020B and the bootstrap loader

The SW11 module has the same transceiver, and its bit-compare function switched the transmitter off whenever the
host's `0x00` held the bus low while the CPU's TxD was high, so the C165 boot loader's answer never reached the bus
(emdzej.pl bench note "reading the flash through the C165 boot loader"). Expect the same here. Fixes that worked or
are expected to: a split link (send on the I-Bus, listen on SDA 6000 pin 88 TxD0 with a TTL adapter), or SEN/STA
pulled low for the session. Use a non-echo (plain) second-stage loader on the split link.
