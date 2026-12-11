# Hardware

Board 37137.010, tuner can 527/500 086199. Confidence column: **marking** = read from the chip marking, **likely** =
fits everything seen but not checked with a meter, **unknown** = not identified.

## Chip inventory

| Chip | Function | Notes | Conf. |
|---|---|---|---|
| Infineon SAF-C165-LM (MQFP-100) | 16-bit C166-family MCU, ROMless, 20 MHz, 5 V, -40 to +85 °C | No internal flash: all code runs from the AM29F200 | marking |
| AMD AM29F200BB-90EI (TSOP-48) | 2 Mbit (256 KB) 5 V NOR flash, bottom boot block, 90 ns | Holds the firmware; reset vector at address 0 | marking |
| Sanyo LC3564BM-70 (SOP-28) | 8K x 8 SRAM, 70 ns | CPU working RAM. A second one is probably fitted (16-bit bus) | marking / likely |
| Crystal 18.432 MHz | CPU clock | Divides evenly into the standard baud rates | marking |
| ELMOS 10020B (SO-14) | I-Bus / K-Bus transceiver | Sits next to C165 pins 20/21 with filter parts to the connector; C165 pins 20/21 reach nothing else outside the shield | likely |
| "7702BI" (SO-8) | probably a TI TL7702B supply supervisor / reset generator | Should drive RSTIN; easy access to 5 V, GND and a manual reset | likely |
| Philips TDA8376H (QFP-64) | I2C TV processor (TDA837x): IF, video, PAL/NTSC decoding, sync, analog RGB out | RGB outputs are analog, CRT-drive levels; also has RGB and fast-blank inputs | marking |
| TDA4665T (SO-16) | PAL/NTSC chroma baseband delay line | Next to the TDA8376 | likely |
| Two crystals near the TDA8376 | colour subcarrier references | The firmware's TDA8376 set-up selects 3.6 MHz on pin 33 and 4.4 MHz on pin 34 | likely |
| Siemens SDA 5273-2P MEGATEXT (P-LCC-68) | teletext decoder with OSD | Draws teletext and the module's own menus over RGB; part number confirmed by the owner | marking |
| "...C4400CJ60 KOREA" | probably 1M x 4 DRAM | Page memory for the SDA 5273 | likely |
| ST TEA6420 | I2C audio matrix, 5 stereo inputs to 4 outputs | Address 0x98 (7-bit 0x4C), confirmed by the firmware and the datasheet | marking |
| Philips PCF8574AT (SO-16, two or more) | I2C 8-bit I/O expander, 7-bit addresses 0x38-0x3F | The firmware uses 8-bit addresses 0x70, 0x72 (and 0x74, 0x76 from diagnostics only) | marking |
| HEF4017BT | CMOS decade counter | glue logic | marking |
| HEF4013BT | CMOS dual D flip-flop | glue logic | marking |
| HEF4052BT | CMOS dual 4-channel analog mux | top side; probably video/signal switching driven by expander 0x72 (guess) | likely |
| ON MC34084DW (SO-16W) | quad JFET-input op-amp | analog / audio buffering | marking |
| ST SO-8 "290..." | probably an LM2903 dual comparator, possibly a 24Cxx EEPROM | needs a sharp close-up | unknown |
| 16-pin ribbon connector ("54/16") | car-side connection | pinout not mapped | unknown |

Passives: 106E = 10 µF 25 V tantalum, 226 16K = 22 µF 16 V tantalum, µ10J63 = 0.1 µF 63 V film, blue 3R3J / 100J =
probably 3.3 µH / 10 µH chip inductors (EMI filtering).

The firmware also talks to a tuner PLL at I2C 0xC4 or 0xC6 (probed at start-up), an optional second PLL at 0xC0, a
1 KB EEPROM at 0xA0-0xA6 and an unidentified bus C slave at 0x92/0x93. See [Video, audio and I/O](/sw11/video-audio).

## Signal path

```
Tuner can --IF--> TDA8376H --> analog RGB / CVBS out
                     ^  (RGB + fast-blank inputs)
                     |
              SDA 5273 MEGATEXT (teletext + OSD) <-- DRAM
Audio:  sources --> TEA6420 (5 x 4 audio matrix) --> outputs

Control: C165 --I2C (software, bus A)--> TDA8376, TEA6420, PCF8574A x n, tuner PLL, EEPROM
         C165 --M3L (software, bus B)--> SDA 5273-2P
         C165 --ASC0 UART--> ELMOS 10020B --> connector (I-Bus)
         C165 --external bus--> AM29F200BB flash + LC3564 SRAM(s)
```

## C165 pins

Orientation from the silkscreen: **pin 1 is at the bottom-right corner, next to the crystal.** Pins are numbered
anticlockwise: 1-30 up the right side, 31-50 along the top from right to left, 51-80 down the left side, 81-100
along the bottom from left to right. The TQFP variant numbers differently (TxD0 = 18, RxD0 = 19); this board has the
MQFP part.

| Signal | MQFP pin | Function |
|---|---|---|
| P3.10 / TxD0 | 20 | ASC0 transmit. Carries the bootstrap loader's replies; used as the receive tap for the flash read |
| P3.11 / RxD0 | 21 | ASC0 receive, driven by the transceiver's RxD (push-pull) |
| RSTIN | 81 | active-low reset (bottom-left corner) |
| P0L.4 / AD4 | 47 | bootstrap-loader entry pin (P0L.0-7 = pins 43-50); top edge, 4th leg from the top-left corner (pin 50) |

The pin numbers come from the C165 datasheet's MQFP table; the bench confirmed TxD0 = pin 20 (the loader's ID byte
`b5` was seen there).

Port pins the firmware uses (from the code, see [Video, audio and I/O](/sw11/video-audio)):

| Pins | Use |
|---|---|
| P2.8, P6.5, P6.6, P6.7 | bus A, software I2C (SCL out, SDA in, SDA out, SCL in) |
| P3.7, P3.8, P3.9, P3.13, P3.15 | bus B to the SDA 5273 (frame select, data in, data out, clock, ready). P3.8/P3.9/P3.13 are the SSC pins, used as GPIO; the SSC is unused |
| P2.9-P2.12, P2.13 | bus C, software I2C, plus a poll-gate input on P2.13 |
| P3.1 | software pulse output driven by T4/T6 (purpose unknown) |
| P3.10, P3.11 | ASC0, the I-Bus |

There is no ADC use and no other port is accessed by name.

## Boot pad (bootstrap-loader entry)

- **C165 pin 47 (P0L.4) goes through an 8.2 kΩ resistor (marked "822") to a pad outside the CPU shield, next to a
  ground pad.** This is the factory bootstrap-loader jumper.
- Measured: 8.2 kΩ from pin 47 to ground with the pad shorted.
- To enter the loader: short the pad to the neighbouring ground before the C165 leaves reset, send `0x00`, and wait
  for the ID byte. The C165 answers `b5` (bench-confirmed). Remove the short before the next normal boot.
- The C165 appears to come out of reset at the first byte on the bus, not at power-on (see the wake behaviour below),
  so the pad must be held through that byte.
- Pad contact was unreliable when held by hand: some shorted-pad runs still booted the firmware. Solder a jumper.

The flash's DQ4 is wired to P0L.4/AD4; on the AM29F200BB it is probably pin 38 (pin 37 = VCC). That is an
alternative place to pull P0L.4 low (not checked with a meter).

## Other parts with known pinouts

**TL7702B** (if that is what "7702BI" is; standard pinout, check before use): pin 8 = VCC (5 V), pin 4 = GND, pin 2 =
RESIN (manual reset, active low); one of the outputs on pins 5 and 6 drives C165 RSTIN.

**PCF8574AT** (SO-16): pin 14 = SCL, pin 15 = SDA, pin 16 = VDD, pin 8 = VSS, pins 1-3 = A0-A2 address straps. This is
the easiest place to tap bus A with a logic analyser.

## The ELMOS 10020B transceiver

No 10020B datasheet was available. The ELMOS **E910.05** K-Bus transceiver (SO-14) is believed to be similar. Its
pinout, as a starting point for beeping the board out:

| Pin | Name | Notes |
|---|---|---|
| 1 | RxMI | MI-bus receive out (unused for the I-Bus) |
| 2 | MIR | MI-bus receive in |
| 3 | GND | |
| 4 | VCC | 5 V from the board; the chip has no regulator and no sleep/wake |
| 5 | TRM | bus transmit, open collector |
| 6 | REC | bus receive |
| 7 | VBAT | 12 V |
| 8 | PU | 1 = 12 V bus pull-up on; internal pull-down |
| 9 | MI | MI-bus mode; internal pull-down (0 = K/I-Bus) |
| 10 | SEN/STA | transmitter status, bidirectional: 1 = transmitter disabled; the MCU can force it |
| 11 | TxD | from the MCU (C165 pin 20); internal pull-up |
| 12 | BCEN | 0 = bit compare on; internal pull-down |
| 13 | RxD | to the MCU (C165 pin 21); push-pull, always active |
| 14 | NRxD | inverted RxD |

On the bench, SEN/STA (pin 10) goes only to a C165 pin.

What follows from this pinout:

- The receive path is always on, so the C165 hears the bus in bootstrap-loader mode too.
- The transmitter switches off only when SEN/STA is high, or after a fault: TxD differing from the bus for more than
  about 40 µs (bit compare), or TxD low for more than 6 ms. It switches back on after about 1.4 ms of TxD and the bus
  both high.
- RxD is push-pull: a 5 V UART adapter cannot drive C165 pin 21 directly while the transceiver is fitted; its RxD pin
  (13) would have to be lifted.

### Bit compare blocks the loader replies

This was the obstacle to reading the flash over the I-Bus wire alone, and it is confirmed on the bench: the loader's
ID byte `b5` appears on C165 pin 20 but never on the bus.

From the E910.05 datasheet: with SEN/STA open and BCEN low, bit compare is on. If TxD and the bus (REC) differ for
longer than t_bc (35-70 µs), the transmitter is disabled, and it re-enables only after TxD and REC have both been
high for t_sperr (0.92-1.8 ms).

The host's `0x00` holds the bus low for about 940 µs while the C165's TxD0 stays high. That is a mismatch, so the
transmitter shuts off. The bootstrap loader answers about 100 µs after the stop bit, well inside the lock-out, so
its reply never reaches the bus. The normal firmware waits for an idle bus before sending (and may force SEN/STA),
which is why normal I-Bus traffic works.

Ways round it:

- **Split link (used):** send on the I-Bus adapter, receive with a 5 V TTL adapter's RX on C165 pin 20. See
  [Reading the flash](/sw11/reading).
- **Force the transmitter on** in loader mode only: pull SEN/STA low ("forced transmit status") with about 2.2 kΩ to
  GND (the chip's own drive is about 250 µA, so the pin sits near 0.6 V, below V_IL 1.25 V). Not tried.
- **Disable bit compare:** BCEN (pin 12) high, if it is reachable. Not tried.

Remove any such change after the read.

### Wake behaviour

- With 12 V applied the module stays dormant until it hears the bus. Its first frame comes about 700 ms after the
  host's first byte, and it then answers pings normally.
- The transceiver has no regulator or wake logic, so something else on the board powers the module up on bus
  activity (guess: a regulator with an enable input, woken by the bus and then held by the firmware through
  PCF8574A 0x70 bit 0, which the firmware clears in its power-off loops). In loader mode no firmware holds it on.
- In practice: send one wake byte, wait about 1.5 s, then start the loader handshake.

## Test pads and connectors

- A row of five square pads on the bottom side inside the CPU shield area was the first candidate for a service
  port. **Ruled out**: no connection to the serial lines.
- Pointed solder bumps across the bottom side look like bed-of-nails test points.
- The round gold rings on the top side are vias, not test pads.
- The 16-pin ribbon connector is not mapped. The reverse-camera trigger is a connector pin shorted to ground (owner's
  confirmation); it reaches PCF8574A 0x70 bit 7, but the pin number is not recorded.

## Video output

- TDA8376 RGB outputs are analog, DC-coupled and at CRT-drive levels, not 0.7 Vpp into 75 Ω; they need buffering and
  level shifting.
- The RGB lines carry no sync. The H/V drive outputs are for deflection circuits, not TTL sync; take sync from CVBS
  (for example with an LM1881).
- Timing is 15.6 kHz interlaced (576i / 480i). Composite (CVBS) is the easiest way to get a picture out.

## Open hardware questions

- Confirm the C165 pin-1 orientation and pins 20/21/81 against the datasheet's MQFP table.
- Measure pin 47 to GND with the pad open (should be high) and shorted (about 8.2 kΩ).
- Confirm the ELMOS 10020B pinout against the E910.05 one.
- Confirm that "7702BI" is a TL7702B.
- Map the 16-pin connector: 12 V, GND, I-Bus, the camera trigger pin, the AV inputs.
- Identify the ST SO-8 "290..." chip.
- Trace which signal each TEA6420 input carries and where outputs 1 and 2 go.
- Identify the bus C slave at 0x92/0x93 (near P2.9-P2.13).

## Datasheets

- C165: [Keil mirror](https://www.keil.com/dd/docs/datashts/infineon/c165_ds.pdf),
  [Infineon](https://www.infineon.com/assets/row/public/documents/10/57/infineon-c165-ds-en.pdf)
- C165-L product brief: [Infineon](https://www.infineon.com/assets/row/public/documents/10/45/c165l-pb.pdf)
- C161PI (bootstrap-loader note for the C16x family): [Infineon](https://www.infineon.com/assets/row/public/documents/10/49/infineon-c161pi-ds-en.pdf)
- TDA8376, TEA6420, SDA 5273 and the Siemens MEGATEXT manual set are in the repository under
  [`ref/`](https://github.com/emdzej/tv-module-wiki/tree/main/ref). Still missing: the C165 User's Manual, the
  AM29F200B and TL7702B datasheets, and a 10020B datasheet.
