# BMW TV Tuner Module: Reverse-Engineering Notes

Board marking: **37137.010**. Tuner can marked **527/500 086199**.
Goal: find a serial or service port, then read and write the firmware.

> **Confidence key:** ✅ read directly from the chip markings · 🟡 likely, needs checking with a meter · ❓ unknown

---

## 1. What the board is

The board is an analog TV receiver module from a BMW (late 1990s to early 2000s). It has an RF tuner, a TV signal processor, a teletext/OSD chip and audio switching, all controlled by an Infineon C165 microcontroller. The firmware is stored in an external AMD flash chip.

### Signal path (🟡)

```
Tuner can ──IF──► TDA8376H ──► analog RGB / CVBS out
                     ▲  (RGB + fast-blank inputs)
                     │
              SDA 5273 Megatext (teletext + OSD) ◄── DRAM
Audio:  sources ──► TEA6420 (5×4 audio matrix) ──► outputs

Control: C165 ──I²C──► TDA8376, TEA6420, PCF8574AT ×n, SDA5273-2P, EEPROM(?)
         C165 ──ASC0 UART──► ELMOS 10020B (car bus transceiver?) ──► connector
         C165 ──ext. bus──► AM29F200BB flash + LC3564 SRAM(s)
```

---

## 2. Chip inventory

| Chip | Function | Notes | Conf. |
|---|---|---|---|
| **Infineon SAF-C165-LM** (MQFP-100) | 16-bit C166-family MCU, **ROMless**, 20 MHz, 5 V, −40…+85 °C | Main CPU. It has no internal flash, so all code runs from the AM29F200. | ✅ |
| **AMD AM29F200BB-90EI** (TSOP-48) | 2 Mbit (256 KB) 5 V NOR flash, bottom boot block, 90 ns | **Holds the firmware.** Reset vector is at address 0. | ✅ |
| **Sanyo LC3564BM-70** (SOP-28) | 8K × 8 SRAM, 70 ns | CPU working RAM. A second one is probably fitted (16-bit bus). | ✅ / 🟡 |
| Crystal **18.432 MHz** | CPU clock | Divides evenly into standard baud rates, which suggests the UART is used. | ✅ |
| **ELMOS 10020B** (SO-14) | Probably the BMW **I-bus/K-bus transceiver** | Sits next to C165 pins 20/21, with filter parts out to the connector. | 🟡 |
| **"7702BI"** (SO-8) | Probably a **TI TL7702B** supply-voltage supervisor / reset generator | Should drive RSTIN. Gives easy access to 5 V, GND and a manual reset. | 🟡 |
| **Philips TDA8376H** (QFP-64) | I²C analog TV processor (TDA837x family): IF, video, PAL/NTSC colour decoding, sync, analog RGB out | RGB outputs are **analog**, CRT-drive levels. It also has RGB and fast-blank inputs. | ✅ |
| **TDA4665T** (SO-16) | PAL/NTSC chroma baseband delay line | Next to the TDA8376 | 🟡 |
| Crystals ×2 near the TDA8376 | Probably 4.433619 MHz (PAL) and 3.579545 MHz (NTSC) | Colour subcarrier references | 🟡 |
| **Infineon SDA 5273-2P "MEGATEXT"** | Teletext decoder with OSD | Very likely draws teletext and TV status text over RGB. The main car menus probably come from the nav computer or Onboard Monitor. | 🟡 |
| "…C4400CJ60 KOREA" | Probably 1M × 4 DRAM | Page memory for the SDA5273 | 🟡 |
| **ST TEA6420** | I²C audio switch matrix, 5 stereo inputs to 4 outputs | I²C address believed to be 0x98 (7-bit 0x4C); check the datasheet | ✅ / 🟡 |
| **Philips PCF8574AT** (SO-16, ×2 or more) | I²C 8-bit I/O expander, addresses 0x38–0x3F | Easiest place to tap the I²C bus | ✅ |
| **HEF4017BT** | CMOS decade counter | Glue logic | ✅ |
| **HEF4013BT** | CMOS dual D flip-flop | Glue logic | ✅ |
| **HEF4052BT** | CMOS dual 4-channel analog mux | Seen on the top side; probably signal switching | 🟡 |
| **ON MC34084DW** (SO-16W) | Quad JFET-input op-amp | Analog / audio buffering | ✅ |
| ST SO-8 "290…" | Probably an **LM2903** dual comparator, possibly a 24Cxx EEPROM | Needs a sharp close-up | ❓ |
| 16-pin ribbon connector ("54/16") | Car-side connection | Pinout unknown. Check it for 5 V, GND, the bus line and I²C. | ❓ |

Passives: 106E = 10 µF 25 V tantalum, 226 16K = 22 µF 16 V tantalum, µ10J63 = 0.1 µF 63 V film capacitor, blue 3R3J / 100J = probably 3.3 µH / 10 µH chip inductors (EMI filtering).

---

## 3. Key pins

### C165 (MQFP-100)

Orientation from the silkscreen: **pin 1 is at the bottom-right corner, next to the crystal.** Pins are numbered anticlockwise: 1–30 up the right side, 31–50 along the top from right to left, 51–80 down the left side, 81–100 along the bottom from left to right.

| Signal | MQFP pin | Function | Source |
|---|---|---|---|
| **P3.10 / TxD0** | **20** | UART out, to the adapter's RX | Search results quoting the datasheet table. **Check this.** |
| **P3.11 / RxD0** | **21** | UART in, from the adapter's TX | Same |
| **RSTIN** | **81** | Active-low reset (bottom-left corner) | Same |
| **P0L.4 / AD4** | **47** | Bootstrap-loader entry pin. Top edge, 4th leg from the top-left corner (pin 50). | Search results quoting the datasheet: P0L.0–7 = pins 43–50 (MQFP). **Check this.** Easier to pull low at flash DQ4 (below). |

TQFP pin numbers are **different** (TxD0 = 18, RxD0 = 19). This board uses the MQFP chip.

### Boot jumper (found on the board) ✅
- **C165 pin 47 (P0L.4) → 8.2 kΩ resistor (marked "822") → pad outside the CPU shield, next to a ground pad.** This is very likely the factory bootstrap-loader jumper.
- Measured: **8.2 kΩ from pin 47 to ground** (see section 4 for the open/shorted check).
- To enter the bootstrap loader: short the pad to the ground next to it **before** reset is released, send `0x00`, and wait for the ID byte. Remove the short before the next normal boot.

### AM29F200BB (TSOP-48)
- **DQ4 = probably pin 38** (pin 37 = VCC). DQ4 is wired to P0L.4/AD4. **Confirm with the AM29F200 datasheet and a continuity test.**

### TL7702B (if that's what it is): standard pinout, check before use
- Pin 8 = VCC (5 V), pin 4 = GND
- Pin 2 = RESIN (manual reset input, active low)
- One of the outputs on pins 5 and 6 drives C165 RSTIN. Beep it out.

### PCF8574AT (SO-16)
- **Pin 14 = SCL, pin 15 = SDA**, pin 16 = VDD, pin 8 = VSS, pins 1–3 = A0–A2 address straps

---

## 4. Plan for reading and writing the firmware

### Option A: C165 bootstrap loader over the serial port (no desoldering)
1. **Find the UART:** beep C165 pins 20/21 to the ELMOS 10020B and to any test pads.
2. **Isolate the transceiver:** if pins 20/21 go to the ELMOS, lift or cut its RX-side connection so it doesn't fight your adapter.
3. **Adapter:** 5 V TTL USB-UART. **Never connect raw RS-232 (±12 V).**
4. **Enter the bootstrap loader:** pull **P0L.4 low** (4.7–8.2 kΩ to GND, at flash DQ4) while releasing reset.
   - 🟡 Documented for the sibling C161PI. This is the standard C16x method, but confirm it in the **C165 User's Manual**.
5. **Handshake:** send `0x00` and the chip should reply with an ID byte (🟡 C165 is believed to be `0xB5`, C167 is `0xA5`). Then send a 32-byte loader into internal RAM, which loads a flash driver.
6. **Tools:** Infineon **MemTool** (C16x with external-flash drivers), or open-source Bosch ME7 bootstrap-loader tools (C167 + AM29F400/800) adapted for this chip.

#### UARTs on the C165
- The C165 has **one UART: ASC0** (TxD0 = pin 20, RxD0 = pin 21). It is also the **only port the bootstrap loader runs on**.
- It also has an **SSC** (SPI-like synchronous port), which is not a UART and can't be used for the bootstrap loader.
- There is no hardware I²C. The I²C bus is probably done in software on general-purpose I/O pins.
- 🟡 From memory of the C16x family; check the datasheet's peripheral list.

So ASC0 is shared between the car bus (through the ELMOS chip) and the bootstrap loader. Disconnecting the module from the car's I-bus removes the traffic, but **the ELMOS chip still drives RxD0 (pin 21)**. Two ways to deal with that:

#### Connection method 1: through the I-bus wire (probably no cutting), try this first
The transceiver only converts voltage levels, so the bootstrap loader's serial bytes pass through it unchanged. Bosch ME7 ECUs are flashed in bootstrap-loader mode over the K-line in the same way.
- Use a USB-to-K-line or USB-to-I-bus interface (K+DCAN cable, or an L9637- or TH3122-based adapter). Connect it to the module's I-bus pin on the connector, plus GND.
- The bus is **single-wire and half-duplex**: every byte you send echoes back, so the tool must ignore its own echo.
- Power the module from **12 V**, and pull the bus up to 12 V through about 1 kΩ, as in the car. 🟡 The transceiver may also generate the board's 5 V; not confirmed.
- Framing: the bootstrap loader uses 8N1 and normal I-bus traffic uses 8E1. That doesn't matter, because the transceiver ignores framing.

#### Connection method 2: direct 5 V UART at the C165
- **TxD0 (pin 20):** connect the adapter's RX. The ELMOS input is just a second listener here, so there's no conflict.
- **RxD0 (pin 21):** **conflict.** With the bus idle or disconnected, the ELMOS holds its receive output high, so the adapter and the ELMOS fight whenever the adapter pulls the line low. Fix it in one of these ways:
  - Lift the ELMOS pin that drives pin 21, or cut that trace. This is the cleanest fix, and it can be undone.
  - If the ELMOS output turns out to be open-drain (needs the ELMOS datasheet), the adapter can drive the line directly.
  - Put a 1 kΩ series resistor on the ELMOS side so the adapter wins.

**Plan:** try method 1 first. If the module doesn't answer (bus wake-up needed, or echo problems), switch to method 2 with the ELMOS RX pin lifted. Both methods still need P0L.4 pulled low (resistor at flash DQ4) and a reset pulse.

### Option B: read the flash directly
- Desolder the AM29F200BB and read it with a TL866 or T48 (XGecu) programmer and a TSOP-48 adapter. This always works, but there's some risk of damaging pads.
- An in-circuit clip with the C165 held in reset is possible but finicky (floating chip selects may need pull-ups).

### Option C: BMW dealer tooling
- If INPA / NCS / WinKFP supports this module's part number, the firmware may be flashable over the car's diagnostic bus.

> ⚠️ **Back up the whole 256 KB flash before writing anything.** The C165 has no internal ROM, so a bad flash leaves the board unable to boot until it's recovered through the bootstrap loader or a programmer.

---

## 5. Test-pad candidates

- **A row of 5 square pads** on the **bottom side, inside the CPU shield area**, with traces fanning towards it. This is the strongest candidate for a factory programming or service port (GND / 5 V / TxD / RxD / reset or boot).
- **Pointed solder bumps** across the bottom side look like bed-of-nails test points from factory testing.
- The round gold rings on the top side are **vias**, not test pads.

**Continuity checklist** (check each of the 5 pads against these):

| Net | Reference point | Result |
|---|---|---|
| GND | TL7702B pin 4 | ☐ |
| 5 V | TL7702B pin 8 | ☐ |
| TxD0 | C165 pin 20 | ☐ |
| RxD0 | C165 pin 21 | ☐ |
| RSTIN | C165 pin 81 / TL7702B output | ☐ |
| P0L.4 | Flash DQ4 | ☐ |

---

## 6. I²C bus (low-risk first step)

- Tap SDA/SCL at a PCF8574AT (pins 15/14) or the TEA6420.
- Capture traffic at power-up and while switching inputs, using a logic analyzer with sigrok / PulseView. This shows how the firmware configures the TDA8376, TEA6420, SDA5273 and the I/O expanders.
- If the C165 is held in reset, these chips can be driven directly from an Arduino, Raspberry Pi or Bus Pirate at **5 V** logic.

---

## 7. Video output notes

- TDA8376 RGB outputs are **analog**, DC-coupled and at CRT-drive levels, not 0.7 Vpp into 75 Ω. They need buffering and level shifting.
- The RGB lines carry no sync. The H/V drive outputs are for deflection circuits, not TTL sync. Take sync from CVBS with an LM1881.
- Timing is 15.6 kHz interlaced (576i / 480i). **Composite (CVBS) is the easiest way to get a picture out.**

---

## 8. Open questions / to do

- [ ] Confirm the C165 pin-1 orientation (silkscreen "1"/"100" at the corner next to the crystal).
- [ ] Check pins 20/21/81 against the C165 datasheet's MQFP table (pages 9–12).
- [x] P0L.4 = pin 47: 8.2 kΩ resistor from it to a pad next to ground (boot jumper).
- [ ] Measure pin 47 to GND with the pad **open** (should be high, not 8.2 kΩ) and **shorted** (about 8.2 kΩ).
- [ ] Confirm the bootstrap-loader entry method and ID byte in the C165 User's Manual.
- [ ] Confirm that the ELMOS 10020B is the bus transceiver, and get its pinout (which pin drives RxD0? push-pull or open-drain output? does it generate 5 V?).
- [ ] Find the I-bus, 12 V and GND pins on the module connector.
- [ ] Confirm the "7702BI" is a TL7702B.
- [ ] Beep out the 5-pad row on the back.
- [ ] Map the 16-pin ribbon connector.
- [ ] Identify the ST SO-8 "290…" chip (comparator or EEPROM?).
- [ ] Record the BMW part number and the 7-digit hardware number from the module label.

---

## 9. Datasheet links

- C165 datasheet: [Keil mirror](https://www.keil.com/dd/docs/datashts/infineon/c165_ds.pdf) · [Infineon](https://www.infineon.com/assets/row/public/documents/10/57/infineon-c165-ds-en.pdf) · [Mouser](https://www.mouser.com/ds/2/196/c165_ds_v20_2000_12_7-90793.pdf)
- C165 (Siemens-era): [hawaii.edu mirror](http://docs.eao.hawaii.edu/JCMT/i/012_HARPB/localOscillator/Manufacturers/Phytec/DataSh/Siemens/C16x/C165v.pdf)
- C165-L product brief: [Infineon](https://www.infineon.com/assets/row/public/documents/10/45/c165l-pb.pdf)
- C161PI datasheet (bootstrap-loader note): [Infineon](https://www.infineon.com/assets/row/public/documents/10/49/infineon-c161pi-ds-en.pdf)
- Still needed: **C165 User's Manual** (bootstrap-loader chapter), AM29F200B, TL7702B, TDA8376, TEA6420, SDA 5273 datasheets.

---

## 10. ELMOS transceiver: the E910.05 datasheet (2026-12-08)

The user's `~/Downloads/Elmos 910-05.pdf` (E910.05 K-bus transceiver, SO-14) is believed similar to the 10020B.
If the pinout matches, beep it out against C165 pins 20/21 to confirm:

| Pin | Name | Notes |
|---|---|---|
| 1 | RxMI | MI-bus receive out (unused for I-bus) |
| 2 | MIR | MI-bus receive in |
| 3 | GND | |
| 4 | VCC | 5 V from the board (the chip has **no regulator** and no sleep/wake) |
| 5 | TRM | bus transmit, open collector |
| 6 | REC | bus receive |
| 7 | VBAT | 12 V |
| 8 | PU | 1 = 12 V bus pull-up on; internal pull-down |
| 9 | MI | MI-bus mode; internal pull-down (0 = K/I-bus) |
| 10 | SEN/STA | transmitter status, bidirectional: **1 = transmitter disabled**; the uC can force it |
| 11 | TxD | from the uC (C165 pin 20?); internal pull-up |
| 12 | BCEN | 0 = bit-compare on; internal pull-down |
| 13 | RxD | to the uC (C165 pin 21?); **push-pull**, "permanently available" |
| 14 | NRxD | inverted RxD |

What it means:
- The receive path is always on, so the C165 hears the bus in BSL mode too (if it's powered).
- The transmitter is off only if SEN/STA is high, or after a fault: TxD differing from the bus for >40 us
  (bit compare), or TxD low >6 ms. It re-enables after ~1.4 ms of TxD and bus both high.
- So the transceiver doesn't explain the wake-up: something else on the board powers it up on bus activity
  (a regulator with an enable/inhibit, woken from the bus and held by the firmware?). In BSL mode no firmware
  holds it, which would explain the silence.
- RxD is push-pull: for a direct UART on pin 21 (method 2) the ELMOS RxD pin (13) must be lifted.

## 11. Bench log, 2026-12-08 (morning)

- I-Bus ping works with the pad open: the module starts ~700 ms after our first byte ("first since reset"), then
  answers pings directly. It stays dormant after 12 V until it hears the bus.
- The C165 appears to come out of reset at the first bus byte, not at power-on: the pad must be held through it.
- Pad held through the first byte: firmware silent, no BSL ID at 2400/4800/9600/19200. Some shorted-pad runs still
  booted the firmware: suspect pad contact. `0x00` echoes intact, so the byte is fine on the wire.
- The 5/4-pad row on the back: **ruled out**, no connection to the serial lines (user, 2026-12-08).
- Next: shield off; beep C165 pins 20/21/47/81 and the bus chip's control pins; listen on pin 20 during a probe.
- C165 pins 20/21 reach nothing outside the can except through the I-Bus transceiver (user, 2026-12-08). So the
  factory's way in, if any, was the bus itself.
- SEN/STA (bus chip pin 10) goes only to a C165 pin (user, 2026-12-08).

### Theory: the transceiver's bit compare eats the BSL's reply

From the E910.05 datasheet: with SEN/STA open and BCEN low, bit compare is on. If TxD and the bus (REC) differ for
more than t_bc (35-70 us), the transmitter is disabled, and it re-enables only after TxD and REC have both been high
for t_sperr (0.92-1.8 ms).

Our 0x00 holds the bus low ~940 us while the C165's TxD0 stays high: that's a mismatch, so the transmitter shuts
off. The BSL answers with its ID straight after our stop bit (~100 us later), well inside the 0.9-1.8 ms
lock-out, so the ID never reaches the bus. Normal firmware waits for an idle bus before sending (and may force
SEN/STA low), which is why the ping works. [PROBE](https://github.com/emdzej/probe)'s MS43 path has no bit compare on its K-line, so it never hit this.

Fix to try, only in BSL mode: force the transmitter on by pulling SEN/STA low ("forced transmit status"): 2.2 kOhm
from the SEN/STA net to GND (the chip's own drive is ~250 uA, so the pin sits at ~0.6 V, below V_IL 1.25 V).
Alternative: BCEN (pin 12) high disables bit compare, if it's reachable. Remove after the read.

## 12. Flash read: DONE (2026-12-08)

- `b5` (C165 BSL ID) seen on pin 20, never on the bus: the transceiver's bit compare blocks replies sent within
  ~1-2 ms of a received byte. The BSL hears the bus fine.
- Split link works: send on the I-Bus adapter (/dev/cu.usbserial-0001), receive with a TTL adapter's RX on C165
  pin 20 (/dev/cu.usbserial-A703XTEP), 9600 8N1, normal MiniMon (LOAD.HEX + MINIMON.HEX, local v2.30 install).
  Script: bsl/splitread.mjs (`look`, then `dump --attached` after releasing the pad).
- Reset bus config is enough to read: SYSCON 0e00, BUSCON0 0680, the rest 0. Flash at 0x040000 (256 KB, aliased
  every 0x40000); 0x000000 is the boot ROM in BSL mode.
- Two reads from separate power-ups, identical: dump-1.bin = dump-2.bin, 262144 bytes,
  sha256 55c0b0c8da18527979f88ae0cf8f2ba5e416c5c4c12a878dbeb47ff3182cfb67. Starts FA 00 00 02 (JMPS 0x0200).
- Contents: Loewe firmware; TV standards, country list, teletext, plus OBC-style overlay texts (aux heating,
  speed, range). No plain version string.
- Pad contact was unreliable when held by hand: some shorted-pad runs booted the firmware. Solder a jumper next time.
- For writing (not done, needs the user's go): the MiniMon install has an AM29F200B driver (A29F200B.hex).

## Second module 86945298 HW02 SW12 (diag index 05), bench 2026-12-10, reads only

- Ident: `ED 0F 3F A0 86 94 52 98 02 02 05 13 27 04 09 12` (week 27/2004, supplier 09, SW 12).
- Job 06 modes 2 and 5 reply `ED (n+3) 3F n data...`: the status byte is the count n, not 0xA0. Mode 3 (EEPROM) replies `A0`.
- Max count 0x1B (27); 0x1C and above give status B0.
- Mode 2 address is a full 24-bit physical address (no `& 0x7FFFF`).
- Flash: 1 MB at 0x000000-0x0FFFFF (segments 0x00-0x0F distinct, 0x10 and up read FF). 0x80xxxx shows the flash shifted by 0x20000 (0x80 = segment 2 ... 0x8D = 0x0F). 0x8F and 0xC0 show other data. No mirror at 0x40000.
- Segment 0 at 0xE000-0xFFFF reads RAM/IRAM/SFRs, not flash; no alias found for those flash bytes.
- ADDRSEL1-4 = 0, BUSCON0 = 0x15B7, SYSCON = 0x844C.
- The EEPROM layout differs from SW11: ids 0-0xF = `1f 00 0c 1b 00 00 86 20 9a 19 00 ff 18 00 00 51`, id 0x110 onward = FF x11 then `26 26 17 1e 25`. The SW11 coding (id 3 mode byte, check at 0x118) does not apply.
- Probes were sent with small job 06 scripts (reads only).
- EEPROM (mode 3): start ids 0x000-0x1F9 accepted, 0x1FA and up reply B0 (checked up to 0x1000). The check is on the start id only: bytes from id 0x1FA on in a longer read are stale reply-buffer bytes from the previous reply. Readable EEPROM = 0x1FA bytes; 0x100-0x1F9 is distinct from 0x000-0x0FF.
- Mode 2 reads keep the segment and wrap the 16-bit offset: a request crossing a 64 KB boundary returns bytes from the start of the same segment. Readers must stop each request at the boundary. Dump and first analysis: `86945298/`.
