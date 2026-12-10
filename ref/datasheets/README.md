# Datasheets

| File | Part | Module | Status |
|---|---|---|---|
| `35-PHILIPS-TDA8376.pdf` | Philips TDA8376 video processor | 86911221 SW11 | on the board |
| `SDA5273.pdf`, `MEGATEXT_display_register_control_routines.pdf` | Siemens SDA5273 MEGATEXT teletext/OSD | 86911221 SW11 | on the board |
| `TEA6420.pdf` | Philips TEA6420 audio matrix | 86911221 SW11 | on the board |
| `SDA6000_M2_users_manual_v2.1.pdf` (+ `.txt`) | Infineon SDA 6000 "M2", teletext decoder with embedded C166 controller, display generator and graphic accelerator (user's manual v2.1, June 2000) | 86945298 SW12 | the CPU: identified by its ESFR map and the ID registers (IDMANUF 0x1828, IDCHIP 0x0002), see `86945298/analysis/DISASSEMBLY.md` section 3 |
| `Am29F800B.pdf` (+ `.txt`) | AMD Am29F800B, 8 Mbit flash, top/bottom boot (Rev E, 2000) | 86945298 SW12 | probable: the boot flash driver uses this command set and loops over 19 sectors (= Am29F800BB bottom boot, device id 0x2258); not checked on the board |

The C166 instruction set manuals are in `../` (`c166ism.pdf`, `c16x-ism.pdf`), the MEGATEXT manual set in `../megatext/`.

Sources: SDA 6000 from https://www.keil.com/dd/docs/datashts/infineon/sda6000.pdf, Am29F800B from a public copy of AMD publication 21504 Rev E.
