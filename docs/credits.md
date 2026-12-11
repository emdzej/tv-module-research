# Sources and credits

## Reference documents

The chip documentation used for the analysis is kept in the repository's
[`ref/`](https://github.com/emdzej/tv-module-wiki/tree/main/ref) folder and remains the property of its publishers:

| Document | Used for |
|---|---|
| Infineon C166 and C16x instruction set manuals | the disassembly of both modules |
| Philips TDA8376 datasheet | the SW 11 video processor's registers |
| Philips TEA6420 datasheet | the SW 11 audio matrix |
| Siemens SDA 5273 datasheet and the MEGATEXT manual set | the SW 11 teletext / OSD chip |
| Infineon SDA 6000 "M2" user's manual v2.1 | the SW 12 CPU, its memory mapping, bootstrap loader and display generator |
| AMD Am29F800B datasheet | the SW 12 flash command set (probable part) |

## Write-ups

The bench side of the project, in the first person:

- [Reading the flash through the C165 boot loader](https://emdzej.pl/bench-notes/bmw-tv-tuner-c165-boot-loader)
- [Reading the flash over the I-Bus, no boot pad](https://emdzej.pl/bench-notes/bmw-tv-tuner-ibus-flash-read)
- [The second revision: SDA 6000, 1 MB of flash and no way in over the I-Bus](https://emdzej.pl/bench-notes/bmw-tv-tuner-sda6000)

## Related

- [PROBE](https://bimmerz.app/tools/probe/): diagnosis, coding and flashing in the browser; its serial layer drove
  the bootstrap-loader reads.
- [XBUSX](https://bimmerz.app/tools/xbusx/): the I-Bus messages the modules exchange with the rest of the car.

Not affiliated with BMW, Loewe or Lear.
